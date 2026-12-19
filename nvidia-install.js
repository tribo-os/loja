import {appOrigin} from '/paje-ui/js/core/TriboOrigin.js';

const origin = appOrigin();
const form = document.getElementById('install-form');
const accept = document.getElementById('accept');
const password = document.getElementById('password');
const button = document.getElementById('install');
const status = document.getElementById('status');
const progress = document.getElementById('progress');
const progressStatus = document.getElementById('progress-status');
const progressBar = document.getElementById('progress-bar');
const logHost = document.getElementById('log-editor');
const fallback = document.getElementById('log-fallback');
const allowed = ['nvidia', 'port:nvidia-settings'];
const terminalStates = ['pronto', 'erro', 'interrompido'];
let selection = [];
let ready = false;
let running = false;
let editor;
let loadingEditor = false;
let logText = '';
let previousState = '';

function send(state, details = {}) {
  parent.postMessage({type: 'tribo:nvidia-install', state, ...details}, origin);
}

function updateLog(value) {
  if (value === logText) return;
  logText = value;
  if (editor) {
    const position = editor.getScrollTop();
    const following = position + editor.getLayoutInfo().height >= editor.getScrollHeight() - 24;
    editor.setValue(logText);
    if (following) editor.revealLine(editor.getModel().getLineCount());
    else editor.setScrollTop(position);
  } else {
    const following = fallback.scrollTop + fallback.clientHeight >= fallback.scrollHeight - 24;
    fallback.textContent = logText;
    if (following) fallback.scrollTop = fallback.scrollHeight;
  }
}

function showProgress(message) {
  form.hidden = true;
  progress.hidden = false;
  progressStatus.textContent = message;
  document.getElementById('progress-title').focus();
  send('busy');
  send('progress');
  const loader = window.require;
  if (typeof loader?.config !== 'function' || editor || loadingEditor) return;
  loadingEditor = true;
  loader.config({paths: {vs: '/terminal/vendor/vs'}});
  loader(['vs/editor/editor.main'], () => {
    logHost.hidden = false;
    editor = window.monaco.editor.create(logHost, {
      value: logText, language: 'plaintext',
      theme: document.documentElement.dataset.theme === 'light' ? 'vs' : 'vs-dark',
      readOnly: true, domReadOnly: true, minimap: {enabled: false},
      automaticLayout: true, wordWrap: 'on', scrollBeyondLastLine: false,
      ariaLabel: 'Log da instalação',
    });
    fallback.hidden = true;
    editor.revealLine(editor.getModel().getLineCount());
  }, () => { loadingEditor = false; });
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
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(typeof result.detail === 'string' ? result.detail : 'A Loja recusou a operação.');
    error.status = response.status;
    throw error;
  }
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
    previousState = JSON.stringify(estado);
    const nativeDriver = catalogo.componentes.find(item => item.id === 'nvidia');
    if (!nativeDriver || !nativeDriver.pacotes.includes('nvidia-driver')) {
      throw new Error('A Loja não oferece o driver NVIDIA para o perfil de vídeo deste computador.');
    }
    if (pacotes_instalados.some(name => /^nvidia-driver-(?:\d+|devel)$/.test(name))) {
      throw new Error('Há outro ramo NVIDIA instalado. Revise a migração antes de instalar o ramo principal.');
    }
    if (selection.includes('port:nvidia-settings')) await store('/ports/nvidia-settings');
    if (estado.fase === 'instalando') {
      if (!sameOperation(estado)) throw new Error('A Loja já está instalando outro componente.');
      running = true;
      showProgress('Acompanhando a instalação em andamento…');
      void watch(true);
      return;
    }
    ready = true;
    status.textContent = 'O repositório do FreeBSD determina a versão do pacote que será baixada.';
  } catch (error) {
    status.textContent = error.message || 'Falha ao consultar a Loja.';
  }
  controls();
});

function sameOperation({componentes: values, operacao}) {
  return Array.isArray(values) && values.length === selection.length &&
    selection.every(value => values.includes(value)) && (!operacao || operacao === 'instalar');
}

async function watch(confirmed) {
  try {
    const {estado} = await store();
    if (sameOperation(estado) && (confirmed || JSON.stringify(estado) !== previousState)) {
      confirmed = true;
      updateLog([estado.log, estado.mensagem && !estado.log?.includes(estado.mensagem) && estado.mensagem]
        .filter(Boolean).join('\n'));
      if (terminalStates.includes(estado.fase)) {
        running = false;
        ready = false;
        controls();
        send(estado.fase, {log: logText});
        return;
      }
      progressStatus.textContent = estado.titulo || 'Instalando os pacotes selecionados…';
      if (estado.total > 0 && Number.isInteger(estado.etapa)) {
        progressBar.max = estado.total;
        progressBar.value = estado.etapa;
      }
    } else {
      progressStatus.textContent = 'Aguardando confirmação da instalação pela Loja…';
    }
  } catch {
    progressStatus.textContent = 'Conexão com a Loja interrompida. Recuperando o progresso…';
  }
  setTimeout(() => watch(confirmed), 1200);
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
  showProgress('Verificando a senha e solicitando a instalação…');
  try {
    await store('/instalar', {componentes: selection, senha: secret});
    progressStatus.textContent = 'Senha aceita. Preparando a instalação…';
    void watch(true);
  } catch (error) {
    if (!error.status || error.status >= 500) {
      progressStatus.textContent = 'Aguardando confirmação da instalação pela Loja…';
      void watch(false);
      return;
    }
    running = false;
    if (error.status === 409) ready = false;
    controls();
    form.hidden = false;
    progress.hidden = true;
    send('idle');
    status.textContent = error.message || 'Falha ao iniciar a instalação.';
    if (ready) password.focus();
  }
});

controls();
send('ready', {progress: true});
