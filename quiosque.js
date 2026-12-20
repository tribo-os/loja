const endpoint = '/api/paje/app-services/tribo-captura-quiosque';
const dialog = document.querySelector('#kiosk-update');
const form = document.querySelector('#kiosk-form');
const password = document.querySelector('#kiosk-password');
const passwordLabel = document.querySelector('#kiosk-password-label');
const status = document.querySelector('#kiosk-status');
const log = document.querySelector('#kiosk-log');
const logText = document.querySelector('#kiosk-log-text');
const close = document.querySelector('#kiosk-close');
const apply = document.querySelector('#kiosk-apply');
let busy = false;

async function request(path = '', options = {}) {
  const response = await fetch(endpoint + path, {cache: 'no-store', ...options,
    signal: AbortSignal.timeout(8000)});
  const info = await response.json().catch(() => null);
  if (response.status === 404) {
    throw Error('Atualize o Tribo Desktop pela Loja e abra esta opção novamente. Se persistir, a instalação não oferece o serviço administrativo do quiosque.');
  }
  if (!response.ok || !info) {
    throw Error(typeof info?.detail === 'string' ? info.detail : 'Serviço do quiosque indisponível (HTTP ' + response.status + ').');
  }
  return info;
}

function lock(running) {
  busy = running;
  close.disabled = running;
  apply.disabled = running;
  password.disabled = running;
}

function showLog(info) {
  logText.textContent = Array.isArray(info.log) ? info.log.join('\n') : '';
  log.hidden = !logText.textContent;
}

async function finish(info) {
  // Only the authenticated installation job reports completion.
  const deadline = Date.now() + 10 * 60 * 1000;
  while (info.busy) {
    status.textContent = 'Instalando o módulo do Firefox…';
    showLog(info);
    if (Date.now() >= deadline) throw Error('O serviço ainda está instalando. Reabra esta opção para acompanhar.');
    await new Promise(resolve => setTimeout(resolve, 500));
    info = await request();
  }
  showLog(info);
  if (info.state !== 'done' || !info.installed) {
    throw Error(info.error || 'O serviço encerrou sem confirmar a instalação do módulo.');
  }
  status.textContent = 'Módulo instalado. Saia da sessão gráfica e entre novamente para ativar Aplicativo do Tribo no Gravador.';
  passwordLabel.hidden = true;
  apply.hidden = true;
}

export async function openKioskUpdate() {
  if (location.origin !== 'http://127.0.0.1:8000' || dialog.open) return;
  password.value = '';
  passwordLabel.hidden = false;
  apply.hidden = false;
  log.hidden = true;
  log.open = false;
  status.textContent = 'Verificando o serviço administrativo…';
  lock(true);
  dialog.showModal();
  let available = false;
  try {
    const info = await request();
    available = true;
    if (info.busy || info.state === 'done') await finish(info);
    else {
      showLog(info);
      status.textContent = info.state === 'error' ? info.error : '';
    }
  } catch (error) {
    status.textContent = error.message;
  } finally {
    lock(false);
    if (!available) {
      passwordLabel.hidden = true;
      apply.hidden = true;
    } else if (!apply.hidden) {
      password.focus();
    }
  }
}

close.onclick = () => dialog.close();
dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
dialog.addEventListener('close', () => { password.value = ''; });
form.onsubmit = async event => {
  event.preventDefault();
  if (busy) return;
  const input = password.value;
  password.value = '';
  lock(true);
  status.textContent = 'Autorizando a atualização…';
  try {
    // Attach to an existing job instead of starting a second installation.
    const current = await request();
    const info = current.busy ? current : await request('/install', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({password: input})
    });
    await finish(info);
  } catch (error) {
    status.textContent = error.message;
  } finally {
    lock(false);
    if (!apply.hidden) password.focus();
  }
};
