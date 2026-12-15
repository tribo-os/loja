"""Post-install component selection on the installed FreeBSD guest."""
import hmac
import json
import os
from pathlib import Path
import platform
import pwd
import re
import subprocess
import tempfile
import threading
from urllib.request import urlopen

from ports_catalog import connect as port_connect, entry as port_entry
from contextlib import closing
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, SecretStr

router = APIRouter(prefix='/api/loja')
ROOT = Path('/var/db/saci-loja')
BASE = Path(__file__).with_name('catalogo.json')
SOURCE = Path(__file__).with_name('catalog-source.json')
PORTS = 'https://git.FreeBSD.org/ports.git'
busy = threading.Lock()


def write_json(name, data):
    ROOT.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w', dir=ROOT, delete=False) as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(f.name, ROOT/name)


def check_local(request):
    if platform.system() != 'FreeBSD' or not Path('/etc/saci-desktop').is_file():
        raise HTTPException(409, 'Disponível após iniciar pelo disco instalado.')
    if getattr(request.state, 'tribo_admin', '') and request.url.scheme == 'https':
        if request.method != 'GET' and request.headers.get('origin') != 'https://' + request.url.netloc:
            raise HTTPException(403, 'Origem inválida.')
        if os.geteuid() != 0 and request.method != 'GET' and request.url.path != '/api/loja/atualizar':
            raise HTTPException(403, 'A instalação requer o serviço administrativo do Tribo.')
        return
    if not request.client or request.client.host != '127.0.0.1' or request.headers.get('host') != '127.0.0.1:8000':
        raise HTTPException(403)
    if request.method == 'POST' and request.headers.get('origin') != 'http://127.0.0.1:8000':
        raise HTTPException(403)


# Pacotes e executáveis definidos pela distribuição, fora do catálogo remoto.
GRAPHICAL = {
    'firefox': ('Firefox', 'Navegador de internet.', 'firefox', '/usr/local/lib/firefox/firefox'),
}


def graphical_items():
    return [dict(id='nativo-'+key, nome=name, descricao=description,
                 categoria='Aplicativos gráficos', pacotes=['xpra', 'py312-websockets', package])
            for key,(name,description,package,_) in GRAPHICAL.items()]


@router.get('/nativos')
def graphical_apps(request: Request):
    check_local(request)
    from importlib.util import find_spec
    runtime_ready = all(os.access(p,os.X_OK) for p in ('/usr/local/bin/xpra','/usr/local/bin/Xvfb')) and find_spec('websockets') is not None
    rows = [dict(id=key, nome=name, descricao=description, pacote=package,
                 instalado=runtime_ready and os.access(binary,os.X_OK))
            for key,(name,description,package,binary) in GRAPHICAL.items()]
    if runtime_ready and Path('/var/db/saci-port-apps').is_file():
        with closing(port_connect()) as db:
            for package in Path('/var/db/saci-port-apps').read_text().splitlines():
                if package == 'firefox':continue
                row=db.execute('SELECT name,desktop,summary FROM app WHERE id=?',(package,)).fetchone()
                if row and (Path('/usr/local/share/applications')/row['desktop']).is_file():
                    rows.append(dict(id='port-'+package,nome=row['name'],descricao=row['summary'],
                                     pacote=package,instalado=True))
    return rows


def read_catalog():
    cached = ROOT/'catalogo.json'
    data = json.loads((cached if cached.exists() else BASE).read_text())
    data['componentes'] = [c for c in data['componentes'] if not c['id'].startswith('nativo-')]
    return data


@router.get('')
def state(request: Request):
    check_local(request)
    status = ROOT/'estado.json'
    result = json.loads(status.read_text()) if status.exists() else {}
    if result.get('fase') == 'instalando' and not busy.locked():
        result.update(fase='interrompido', mensagem='A instalação foi interrompida. Confira a seleção e tente novamente.')
    try:
        with (ROOT/'instalacao.log').open('rb') as log:
            log.seek(max(0, log.seek(0, 2) - 16384))
            result['log'] = log.read().decode(errors='replace')
    except FileNotFoundError:
        result['log'] = ''
    # pkg can hold its registry lock during an installation. Keep polling responsive.
    if result.get('fase') == 'instalando':
        return {'catalogo': read_catalog(), 'estado': result, 'pacotes_instalados': [],
                'concluido': (ROOT/'concluido').exists()}
    pkg = subprocess.run(['/usr/local/sbin/pkg','query','-a','%n'], capture_output=True, text=True)
    installed = pkg.stdout.splitlines() if pkg.returncode == 0 else []
    return {'catalogo': read_catalog(), 'estado': result, 'pacotes_instalados': installed, 'concluido': (ROOT/'concluido').exists()}


@router.post('/atualizar')
def refresh(request: Request):
    check_local(request)
    supported = {e['id']:e['pacotes'] for e in json.loads(BASE.read_text())['componentes']}
    try:
        repo = json.loads(SOURCE.read_text())['repository']
        if not re.fullmatch(r'[A-Za-z0-9-]+/[A-Za-z0-9_.-]+', repo) or repo.split('/')[1] in ('.','..'):
            raise ValueError('Repositório inválido')
        with urlopen(f'https://raw.githubusercontent.com/{repo}/main/catalogo.json', timeout=12) as resp:
            data = json.loads(resp.read(131073))
        if data['versao'] != 1 or not isinstance(data['componentes'], list):
            raise ValueError()
        entries = []
        seen = set()
        for item in data['componentes']:
            ident = item['id']
            if ident not in supported: continue
            if ident in seen or item['pacotes'] != supported[ident]: raise ValueError()
            if not all(isinstance(item[k], str) and 0 < len(item[k]) <= 512 for k in ('nome','categoria','descricao')): raise ValueError()
            seen.add(ident)
            entries.append({k:item[k] for k in ('id','nome','categoria','descricao','pacotes')})
        write_json('catalogo.json', {'versao':1,'componentes':entries})
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(502,'Falha ao atualizar o catálogo. A cópia local continua disponível.') from exc
    return {'ok':True}


class Selection(BaseModel):
    componentes: list[str]
    senha: SecretStr
    operacao: str = "instalar"


def install(selection, packages, operation="instalar"):
    env = dict(os.environ, ASSUME_ALWAYS_YES='yes', GIT_TERMINAL_PROMPT='0')
    progress = {'componentes': selection, 'operacao': operation, 'etapa': 0,
                'total': 2 + int('ports' in selection) + int('linux' in selection)}
    try:
        with (ROOT/'instalacao.log').open('a') as log:
            def stage(title):
                progress['etapa'] += 1
                progress['titulo'] = title
                print(title, file=log, flush=True)
                write_json('estado.json', dict(progress, fase='instalando'))

            def run(*args):
                print('$ '+' '.join(args), file=log, flush=True)
                subprocess.run(args, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                               check=True, timeout=3600, env=env)
            pkg = '/usr/sbin/pkg'
            if operation == 'remover':
                package = packages[0]
                if subprocess.check_output([pkg,'query','%rn',package],text=True).strip():
                    raise ValueError('Outro pacote depende deste aplicativo.')
                stage('Removendo '+package)
                run(pkg,'delete','-y',package)
            else:
                stage('Atualizando o índice de pacotes')
                run(pkg,'update','-f')
                stage(('Atualizando ' if operation == 'atualizar' else 'Instalando ')+', '.join(packages))
                run(pkg,'install','-y',*packages)
            if 'ports' in selection:
                stage('Sincronizando a coleção de Ports')
                git = '/usr/local/bin/git'
                tree = Path('/usr/ports')
                if not tree.exists() or not any(tree.iterdir()):
                    with tempfile.TemporaryDirectory(dir='/usr') as staging:
                        checkout = str(Path(staging)/'ports')
                        refs = subprocess.check_output([git,'ls-remote','--heads',PORTS,'refs/heads/20??Q[1-4]'],
                                                       text=True, timeout=90, env=env)
                        branches = [line.split('refs/heads/')[-1] for line in refs.splitlines()]
                        if not branches: raise ValueError('Não foi possível identificar o ramo trimestral dos Ports.')
                        run(git,'clone','--progress','--depth','1','--branch',max(branches),PORTS,checkout)
                        os.replace(checkout,tree)
                else:
                    origin = subprocess.check_output([git,'-C',str(tree),'remote','get-url','origin'],text=True).strip()
                    if origin.rstrip('/') != PORTS: raise ValueError('A árvore /usr/ports já existe e usa outra origem.')
                    run(git,'-C',str(tree),'pull','--ff-only')
            if 'linux' in selection:
                stage('Ativando a compatibilidade Linux')
                run('/usr/sbin/sysrc','linux_enable=YES')
                run('/usr/sbin/service','linux','start')
            print('Instalação concluída.', file=log, flush=True)
        added=[key[5:] for key in selection if key.startswith('port:')]
        if added:
            target=Path('/var/db/saci-port-apps')
            previous=set(target.read_text().splitlines()) if target.exists() else set()
            with tempfile.NamedTemporaryFile(mode='w', dir=ROOT, delete=False) as f:
                f.write('\n'.join(sorted(previous.difference(added) if operation=='remover' else previous.union(added)))+'\n')
            os.chmod(f.name,0o644)
            os.replace(f.name,target)
        write_json('concluido', True)
        write_json('estado.json', dict(progress, fase='pronto'))
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        message = str(exc)
        if isinstance(exc, subprocess.CalledProcessError):
            with (ROOT/'instalacao.log').open('rb') as log:
                log.seek(max(0, log.seek(0,2)-1024))
                message += '\n'+log.read().decode(errors='replace').strip()
        write_json('estado.json', dict(progress, fase='erro', mensagem=message))
    finally:
        busy.release()


@router.post('/gerenciar', status_code=202)
@router.post('/instalar', status_code=202)
def start(request: Request, value: Selection):
    check_local(request)
    if (request.url.path.endswith('/gerenciar')) != (value.operacao != 'instalar'):
        raise HTTPException(422,'Operação incompatível com a rota.')
    items = {e['id']:e['pacotes'] for e in read_catalog()['componentes']}
    for key in value.componentes:
        if key.startswith('port:'):
            package=key[5:]
            if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.+-]{0,180}',package) or not port_entry(package):
                raise HTTPException(422,'Pacote fora do catálogo da distribuição.')
            items[key]=['xpra','py312-websockets',package]
    if not value.componentes or not set(value.componentes) <= items.keys():
        raise HTTPException(422,'Seleção inválida.')
    if value.operacao not in ('instalar','atualizar','remover'):
        raise HTTPException(422,'Operação inválida.')
    if value.operacao != 'instalar':
        key = value.componentes[0]
        registered = Path('/var/db/saci-port-apps')
        if (len(value.componentes)!=1 or not key.startswith('port:') or key[5:] in GRAPHICAL
                or not registered.exists() or key[5:] not in registered.read_text().splitlines()):
            raise HTTPException(409,'Escolha um aplicativo instalado pela Loja.')
        items[key] = [key[5:]]
    owner = json.loads(Path('/etc/saci-setup.json').read_text())['account']['username']
    import crypt  # Provided by the Python 3.12 runtime on the FreeBSD image.
    password_hash = pwd.getpwnam(owner).pw_passwd
    if not password_hash.startswith('$') or not hmac.compare_digest(crypt.crypt(value.senha.get_secret_value(),password_hash) or '',password_hash):
        raise HTTPException(403,'Confira a senha da conta criada durante a instalação.')
    if not busy.acquire(blocking=False): raise HTTPException(409,'Instalação em andamento.')
    try:
        packages = list(dict.fromkeys(p for key in value.componentes for p in items[key]))
        ROOT.mkdir(mode=0o700, parents=True, exist_ok=True)
        (ROOT/'instalacao.log').write_text('Preparando a instalação…\n')
        write_json('estado.json', {'fase':'instalando','componentes':value.componentes})
        threading.Thread(target=install,args=(value.componentes,packages,value.operacao),daemon=True).start()
    except Exception:
        busy.release()
        raise
    return {'iniciado':True}


@router.post('/adiar')
def skip(request: Request):
    check_local(request)
    if busy.locked(): raise HTTPException(409,'Instalação em andamento.')
    write_json('concluido', True)
    return {'ok':True}
