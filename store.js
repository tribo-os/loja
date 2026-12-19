const $ = s => document.querySelector(s);
let timer;
const params = new URLSearchParams(location.search);
const scope = params.get('secao');
if (scope === 'drivers') {
  $('h1').textContent='Drivers do FreeBSD';
  $('main').setAttribute('aria-label','Drivers disponíveis');
  $('#apply').textContent='Instalar drivers selecionados';
}
let theme = localStorage.getItem('saciTheme');
function applyTheme(value) {
  document.documentElement.dataset.theme=value;
  $('#theme').textContent=value==='dark'?'Tema claro':'Tema escuro';
}
window.addEventListener('message',event=>{
  if(event.source===parent&&event.origin===location.origin&&event.data?.type==='paje:tema'&&['light','dark'].includes(event.data.theme)){
    theme=event.data.theme;applyTheme(theme);
  }
});
if(parent!==window)parent.postMessage({type:'paje:theme-request'},location.origin);
applyTheme(theme || 'dark');
if (!theme) fetch('/desktop/preferences.json').then(r=>r.ok?r.json():{}).then(p=>{
  if (!theme) applyTheme(p.theme==='light'?'light':'dark');
}).catch(()=>{});
$('#theme').onclick=()=>{
  theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
  if(parent!==window)parent.postMessage({type:'paje:theme-change',theme},location.origin);
  else{localStorage.setItem('saciTheme',theme);applyTheme(theme)}
};
let lastCompPhase='';
function activity(state) {
  $('#activity').hidden=!state.fase;
  if (!state.fase) return;
  const running=state.fase==='instalando';
  const finished=state.fase==='pronto';
  const title=finished?'✓ Instalação concluída com sucesso!':state.fase==='erro'?'✕ Instalação finalizada com erro':state.titulo || 'Preparando componentes…';
  const phaseEl=$('#phase');
  phaseEl.textContent=state.total && running ? 'Etapa '+state.etapa+' de '+state.total+' · '+title : title;
  phaseEl.style.cssText=running
    ? 'display:block;padding:10px 14px;border-radius:10px;background:rgba(59,130,246,.14);border:1px solid rgba(59,130,246,.4);margin-bottom:10px;'
    : finished
      ? 'display:block;padding:10px 14px;border-radius:10px;background:rgba(34,197,94,.14);border:1px solid rgba(34,197,94,.45);color:#4ade80;margin-bottom:10px;'
      : 'display:block;padding:10px 14px;border-radius:10px;background:rgba(239,68,68,.14);border:1px solid rgba(239,68,68,.45);color:#f87171;margin-bottom:10px;';
  const bar=$('progress');
  bar.hidden=!running;
  if(state.total) {bar.max=state.total;bar.value=finished?state.total:Math.max(0,state.etapa-1);}
  else bar.removeAttribute('value');
  const log=$('#log');
  const follow=log.scrollHeight-log.scrollTop-log.clientHeight<24;
  if(log.textContent!==state.log) {
    log.textContent=state.log || 'Aguardando a primeira mensagem…';
    if(follow) log.scrollTop=log.scrollHeight;
  }
  const det=$('#activity details');
  if(det && !running && lastCompPhase==='instalando'){
    det.open=false;
    if(parent!==window) parent.postMessage({type:'tribo:toast', kind:finished?'success':'danger', title, desc:'Log técnico recolhido abaixo.'}, location.origin);
  }
  lastCompPhase=state.fase;
}
async function api(path, data) {
  const response = await fetch('/api/loja'+path, data === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result = await response.json();
  if (!response.ok) throw Error(result.detail || response.statusText);
  return result;
}
async function render() {
  const {catalogo,estado,pacotes_instalados}=await api('');
  activity(estado);
  const previous=new Set([...document.querySelectorAll(':checked')].map(e=>e.value));
  const preselect=params.get('selecionar');
  if(preselect){
    previous.add(preselect);
    params.delete('selecionar');
    const query=params.toString();
    history.replaceState(null,'',location.pathname+(query?'?'+query:''));
  }
  const running=estado.fase==='instalando';
  const items=catalogo.componentes.filter(item=>{
    if(scope==='drivers') return item.categoria==='drivers';
    return scope!=='componentes' || item.categoria!=='drivers';
  });
  $('main').replaceChildren(...items.map(item=>{
    const card=document.createElement('label'); card.className='card';
    const box=document.createElement('input'); box.type='checkbox'; box.value=item.id;
    box.checked=previous.has(item.id) || (running && estado.componentes.includes(item.id)); box.disabled=running;
    card.append(box);
    for(const [tag,text] of [['strong',item.nome],['p',item.descricao],['small',item.pacotes.map(p=>pacotes_instalados.includes(p) ? p+' (instalado)' : p).join(', ')]]) {
      const el=document.createElement(tag); el.textContent=text; card.append(el);
    }
    if(item.id.startsWith('nativo-') && item.pacotes.every(p=>pacotes_instalados.includes(p))) {
      const open=document.createElement('button'); open.type='button'; open.textContent='Abrir';
      open.onclick=event=>{event.preventDefault();parent.postMessage({type:'saci:abrir-nativo',id:item.id.slice(7)},location.origin);};
      card.append(open);
    }
    return card;
  }));
  if(scope==='drivers' && !items.length) $('main').textContent='Nenhum pacote de driver compatível foi encontrado.';
  for(const id of ['#apply','#exit','#sync','#password']) $(id).disabled=running;
  $('#status').textContent=estado.mensagem || ({instalando:'Instalando componentes…',pronto:'Componentes instalados.'}[estado.fase] || '');
  clearTimeout(timer);
  if(running) timer=setTimeout(poll,1500);
}
async function poll() {
  try {await render();}
  catch {$('#status').textContent='Conexão interrompida. Reconectando…';timer=setTimeout(poll,2500);}
}
async function act(fn) {try {await fn();} catch(e){$('#status').textContent=e.message;}}
$('#sync').onclick=()=>act(async()=>{await api('/atualizar',{});await render();$('#status').textContent='Catálogo atualizado.';});
$('#apply').onclick=()=>act(async()=>{
  const componentes=[...document.querySelectorAll(':checked')].map(e=>e.value);
  if(!componentes.length) throw Error('Selecione ao menos um componente.');
  await api('/instalar',{componentes,senha:$('#password').value});$('#password').value='';await render();
});
$('#exit').onclick=()=>act(async()=>{await api('/adiar',{});window.top.location.href='/desktop/';});
if (window.top !== window.self) $('#exit').hidden=true;
poll();
if(location.port==='8765'){
  for(const id of ['#apply','#password','#sync']) $(id).hidden=true;
  $('.field').hidden=true;
}
