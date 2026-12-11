const base = '/app/paje/icons/system/apps/';
const assets = new Map([
  ['workspace.files', base+'files.svg'],
  ['storage.manager', base+'discos.svg'],
  ['audio.library','/loja/icones/beethoven.svg'],
  ['system.diagnostics','/loja/icones/suporte.svg'],
  ['image.editor','/loja/icones/iara.png'],
]);
export function appIcon(app) {
  const services=(app.git_instalado || app.git)?.servicos || [];
  return assets.get(services.find(key=>assets.has(key))) || null;
}
