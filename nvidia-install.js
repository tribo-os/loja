import {appOrigin} from '/paje-ui/js/core/TriboOrigin.js';

const origin = appOrigin();
const form = document.getElementById('install-form');
const accept = document.getElementById('accept');
const password = document.getElementById('password');
const button = document.getElementById('install');
const status = document.getElementById('status');
const allowed = ['nvidia', 'linux', 'port:nvidia-settings'];
let selection = [];
let ready = false;
let running = false;

function send(state) {
  parent.postMessage({type: 'tribo:nvidia-install', state}, origin);
}

function controls() {
  button.disabled = running || !ready || !accept.checked || !password.value;
  accept.disabled = password.disabled = running || !ready;
}

async function store(path = '', data) {
  const config = {cache: 'no-store', signal: AbortSignal.timeout(12000)};
  if (data !== undefined) Object.assign(config, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data),
  });
  const response = await fetch('/api/loja' + path, config);
  const result = await response.json();
  if (!response.ok) throw new Error(result.detail || 'A Loja recusou a operação.');
  return result;
}

window.addEventListener('message', async event => {
  const message = event.data;
  if (event.source !== parent || event.origin !== origin || message?.type !== 'tribo:nvidia-selection'
      || running || ready || selection.length || !Array.isArray(message.components)
      || !message.components.includes('nvidia') || !message.components.every(item => allowed.includes(item))) return;
  selection = [...new Set(message.components)];
  if (message.theme === 'light') document.documentElement.dataset.theme = 'light';
  status.textContent = 'Consultando os componentes da Loja…';
  try {
    const {catalogo, estado, pacotes_instalados} = await store();
    const nativeDriver = catalogo.componentes.find(item => item.id === 'nvidia');
    if (!nativeDriver || !nativeDriver.pacotes.includes('nvidia-driver')) {
      throw new Error('A Loja não oferece o driver NVIDIA para o perfil de vídeo deste computador.');
    }
    if (pacotes_instalados.some(name => /^nvidia-driver-(?:\d+|devel)$/.test(name))) {
      throw new Error('Há outro ramo NVIDIA instalado. Revise a migração antes de instalar o ramo principal.');
    }
    if (selection.includes('linux') && !catalogo.componentes.some(item => item.id === 'linux')) {
      throw new Error('A preparação do ambiente Linux não está disponível nesta Loja.');
    }
    if (selection.includes('port:nvidia-settings')) await store('/ports/nvidia-settings');
    if (estado.fase === 'instalando') throw new Error('A Loja já está instalando outro componente.');
    ready = true;
    status.textContent = 'O repositório do FreeBSD determina a versão do pacote que será baixada.';
  } catch (error) {
    status.textContent = error.message || 'Falha ao consultar a Loja.';
  }
  controls();
});

function sameSelection(values) {
  return Array.isArray(values) && values.length === selection.length &&
    selection.every(value => values.includes(value));
}

async function watch() {
  try {
    const {estado} = await store();
    if (!sameSelection(estado.componentes)) {
      status.textContent = 'A Loja está informando outra operação. Confira o progresso na Loja.';
      setTimeout(watch, 2000);
      return;
    }
    if (['pronto', 'erro', 'interrompido'].includes(estado.fase)) {
      running = false;
      ready = false;
      controls();
      send(estado.fase);
      return;
    }
    status.textContent = estado.titulo || 'Instalando os pacotes selecionados…';
  } catch {
    status.textContent = 'Aguardando o estado da operação da Loja…';
  }
  setTimeout(watch, 2000);
}

form.addEventListener('input', controls);
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  running = true;
  send('busy');
  controls();
  const secret = password.value;
  password.value = '';
  status.textContent = 'Solicitando a instalação à Loja…';
  try {
    await store('/instalar', {componentes: selection, senha: secret});
    await watch();
  } catch (error) {
    running = false;
    accept.checked = false;
    controls();
    send('idle');
    status.textContent = error.message || 'Falha ao iniciar a instalação.';
  }
});

controls();
send('ready');
