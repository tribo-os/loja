const base = '/app/paje/icons/system/apps/';
const assets = new Map([
  ['development.code','/loja/icones/code.svg'],
  ['text.editor','/loja/icones/texto.svg'],
  ['workspace.files', base+'files.svg'],
  ['storage.manager', base+'discos.svg'],
  ['system.diagnostics','/loja/icones/suporte.svg'],
  ['image.editor','/loja/icones/iara.png'],
]);
export function appIcon(app, catalog = false) {
  const installed = app.git_instalado;
  const release = (catalog && app.git) || installed || app.git;
  const legacy = ['tribo-os/beethoven','tribo-os/editor-de-texto'].includes(release?.repositorio);
  if ((legacy || release?.icone === 'icon.svg') && /^[a-f0-9]{40}$/.test(release.commit)
      && /^[a-z0-9_-]+\/[a-z0-9_.-]+$/i.test(release.repositorio)) {
    if (installed?.commit !== release.commit)
      return 'https://raw.githubusercontent.com/'+release.repositorio+'/'+release.commit+(legacy ? '/icon.png' : '/icon.svg');
    const origin = location.protocol === 'https:'
      ? 'https://'+location.hostname+':8446'
      : 'http://127.0.0.1:'+(location.port === '8765' ? '8766' : '8001');
    return origin+'/app/'+encodeURIComponent(app.id)+'/icon.svg?v='+release.commit;
  }
  const services=(app.git_instalado || app.git)?.servicos || [];
  return assets.get(services.find(key=>assets.has(key))) || null;
}
