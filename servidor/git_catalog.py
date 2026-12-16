"""Versioned web packages from the configured catalog, cached independently of pkg."""
import tribo_registry as registry
import subprocess
import hashlib
import logging
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import tempfile
from urllib.request import urlopen
from zipfile import ZipFile

from fastapi import HTTPException

SOURCE = Path(__file__).with_name('catalog-source.json')
WORKTREE = None  # Only the development preview sets this.
ID = re.compile(r'[a-z][a-z0-9-]{0,47}')
MAX_DOWNLOAD = 256 * 1024 * 1024


def repository():
    name = json.loads(SOURCE.read_text())['repository']
    if not re.fullmatch(r'[\w.-]+/[\w.-]+', name) or '..' in name:
        raise ValueError('Repositório inválido.')
    return name


def registry_revision():
    if WORKTREE is not None:
        return None
    url = f'https://api.github.com/repos/{repository()}/git/ref/heads/main'
    with open_url(Request(url, headers={'Accept':'application/vnd.github+json','Cache-Control':'no-cache'})) as response:
        commit = json.loads(read_index(response))['object']['sha']
    if not re.fullmatch(r'[a-f0-9]{40}', commit):
        raise ValueError('Revisão do registro inválida.')
    return commit


def open_url(url):
    for attempt in range(3):
        try:
            return urlopen(url, timeout=20)
        except HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt==2:
                raise
            error.close()
        except (TimeoutError, URLError):
            if attempt==2:
                raise
        time.sleep(0.5 * 2**attempt)


def open_source(path, revision=None):
    if WORKTREE is not None:
        return (WORKTREE/path).open('rb')
    return github_file(repository(), revision or 'main', path)


def entries(root):
    path = root/'.catalogo-git.json'
    return json.loads(path.read_text()) if path.is_file() else {}


def read_index(stream):
    with stream:
        raw = stream.read(2**20 + 1)
    if len(raw) > 2**20:
        raise ValueError('Índice grande demais.')
    return raw


def github_file(repo, ref, path):
    if not re.fullmatch(r'[A-Za-z0-9-]+/[A-Za-z0-9_][A-Za-z0-9_.-]*', repo) or '..' in repo:
        raise ValueError('Repositório inválido.')
    try:
        return open_url(f'https://raw.githubusercontent.com/{repo}/{ref}/{path}')
    except (OSError, TimeoutError):
        # The contents API also serves a freshly pushed commit while raw CDN caches converge.
        api = f'https://api.github.com/repos/{repo}/contents/{path}?ref={ref}'
        return open_url(Request(api, headers={'Accept':'application/vnd.github.raw+json'}))


def publisher_apps(revision):
    config = json.loads(SOURCE.read_text())
    if not config.get('publicadores'):
        return
    registry = json.loads(read_index(open_source('publicadores.json', revision)))
    if registry.get('versao') != 1 or not isinstance(registry.get('publicadores'), list):
        raise ValueError('Cadastro de publicadores inválido.')
    owners = set()
    for record in registry['publicadores']:
        owner = record['github'].lower()
        repo = record['catalogo']
        if not re.fullmatch('[a-z0-9]+(?:-[a-z0-9]+)*', owner) or owner in owners or repo.split('/')[0].lower() != owner:
            raise ValueError('Identidade de publicador inválida.')
        if owner == config['repository'].split('/')[0] and config.get('key_sha256'):
            if hashlib.sha256(record['chave_publica'].encode()).hexdigest()!=config['key_sha256']:
                raise ValueError('Chave oficial divergente')
        owners.add(owner)
        release = record.get('commit','main')
        if release!='main' and not re.fullmatch('[0-9a-f]{40}',release):
            raise ValueError('Commit de catálogo inválido')
        manifest = read_index(github_file(repo, release, 'aplicativos.json'))
        signature = read_index(github_file(repo, release, 'aplicativos.sig'))
        with tempfile.TemporaryDirectory() as tmp:
            key = Path(tmp)/'key.pem'
            sig = Path(tmp)/'catalog.sig'
            key.write_text(record['chave_publica'])
            sig.write_bytes(signature)
            result = subprocess.run(['openssl','dgst','-sha256','-verify',str(key),'-signature',str(sig)],
                                    input=manifest, capture_output=True, timeout=15)
            if result.returncode:
                raise ValueError('Assinatura do catálogo inválida.')
        catalog = json.loads(manifest)
        if catalog.get('versao') != 1 or not isinstance(catalog.get('apps'), list):
            raise ValueError('Catálogo do publicador inválido.')
        for app in catalog['apps']:
            repo = app['repositorio']
            if (not app['id'].startswith(owner+'--') or repo.split('/')[0].lower() != owner
                    or not re.fullmatch(r'[A-Za-z0-9-]+/[A-Za-z0-9_][A-Za-z0-9_.-]*',repo) or '..' in repo
                    or not re.fullmatch(r'[0-9a-f]{40}',app['commit'])):
                raise ValueError('Origem da versão incompatível com o publicador.')
            yield app, dict(publicador=owner, repositorio=repo, commit=app['commit'])


def refresh(root):
    try:
        revision = registry_revision()
        with open_source('aplicativos.json', revision) as stream:
            raw = stream.read(2**20+1)
        if len(raw)>2**20:
            raise ValueError('Índice grande demais.')
        data = json.loads(raw)
        if data['versao']!=1 or not isinstance(data['apps'],list):
            raise ValueError('Formato de catálogo incompatível.')
        if json.loads(SOURCE.read_text()).get('signed_only') and data['apps']:
            raise ValueError('O registro central não distribui pacotes sem assinatura.')
        indexed = {}
        for app, origin in [*((item, {}) for item in data['apps']), *publisher_apps(revision)]:
            ident = app['id']
            if not ID.fullmatch(ident) or ident in ('loja','paje') or ident in indexed:
                raise ValueError('Identificador inválido ou repetido.')
            fields = ('nome','categoria','descricao','versao','licenca','sha256')
            if any(not isinstance(app.get(k),str) or not app[k].strip() for k in fields):
                raise ValueError('Ficha incompleta.')
            if not re.fullmatch('[a-f0-9]{64}',app['sha256']):
                raise ValueError('SHA-256 inválido.')
            item = {k:app[k] for k in fields} | origin
            if origin:
                item.update({k:app[k] for k in ('id','uuid','tipo','servicos','dependencias','permissoes','entrada','modulo')})
                if app.get('icone') == 'icon.svg':
                    item['icone']='icon.svg'
                if 'mimeTypes' in app:
                    item['mimeTypes']=app['mimeTypes']
                registry.validate(item)
                ident = registry.mount_name(item)
            if ident in indexed:
                raise ValueError('Identidade duplicada')
            indexed[ident] = item
        root.mkdir(parents=True,exist_ok=True)
        with tempfile.NamedTemporaryFile('w',dir=root,delete=False) as out:
            json.dump(indexed,out,ensure_ascii=False)
        os.replace(out.name,root/'.catalogo-git.json')
    except (AttributeError,KeyError,TypeError,ValueError,OSError,subprocess.SubprocessError) as exc:
        logging.getLogger(__name__).warning('Falha ao sincronizar catálogo: %s', exc)
        raise HTTPException(502,'Não foi possível sincronizar o índice Git. O catálogo anterior continua disponível.') from exc


def unpack(ident, entry, dest):
    try:
        with tempfile.TemporaryFile(dir=dest.parent) as package:
            digest = hashlib.sha256()
            package_id = entry.get('id',ident)
            path = f"pacotes/{package_id}-{entry['sha256']}.zip"
            with (github_file(entry['repositorio'], entry['commit'], path) if 'publicador' in entry else open_source(path)) as src:
                while chunk:=src.read(1024*1024):
                    if package.tell()+len(chunk)>MAX_DOWNLOAD:
                        raise ValueError('Pacote excede o limite de 256 MiB.')
                    package.write(chunk)
                    digest.update(chunk)
            if digest.hexdigest()!=entry['sha256']:
                raise ValueError('O SHA-256 do pacote difere do catálogo.')
            with ZipFile(package) as archive:
                files = archive.infolist()
                size = sum(item.file_size for item in files)
                if size>1024**3 or size>shutil.disk_usage(dest).free:
                    raise ValueError('Espaço insuficiente ou pacote maior que 1 GiB descompactado.')
                for item in files:
                    path=PurePosixPath(item.filename)
                    if path.is_absolute() or not path.parts or any(p.startswith('.') for p in path.parts) or stat.S_ISLNK(item.external_attr>>16):
                        raise ValueError('Caminho inválido no pacote.')
                    target=dest/path
                    if item.is_dir():
                        target.mkdir(parents=True,exist_ok=True)
                        continue
                    target.parent.mkdir(parents=True,exist_ok=True)
                    with archive.open(item) as inp,target.open('xb') as out:
                        shutil.copyfileobj(inp,out)
        if not (dest/'index.html').is_file() or not (dest/'LICENSE').is_file():
            raise ValueError('Pacote sem index.html ou LICENSE.')
        if 'publicador' in entry:
            manifest=json.loads((dest/'tribo.json').read_text())
            if any(manifest[k]!=entry[k] for k in ('id','uuid','versao','tipo','entrada','modulo','servicos','dependencias','permissoes')):
                raise ValueError('Manifesto divergente do catálogo assinado.')
            if registry.mount_name(entry)!=ident:
                raise ValueError('Destino incompatível')
        (dest/'.origem-git.json').write_text(json.dumps(entry))
    except Exception as exc:
        raise HTTPException(502,f'Falha ao instalar pacote Git: {exc}') from exc
