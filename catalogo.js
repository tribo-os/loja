import {openKioskUpdate} from './quiosque.js';
import {appIcon} from './icones.js';
import {appOrigin} from '/paje-ui/js/core/TriboOrigin.js';
const $ = selector => document.querySelector(selector);
const media = appOrigin();
let tab='catalogo', apps=[], shared=false, busy=false, syncing=false;
function notify(kind, title, desc=''){
  const box=$('#storeToaster');
  if(!box) return;
  const t=document.createElement('div');
  t.className='tribo-toast '+(kind||'info');
  t.innerHTML=`<div class="tribo-toast-body"><strong></strong><small></small></div><button type="button" class="tribo-toast-close" aria-label="Fechar">×</button><div class="tribo-toast-bar"></div>`;
  t.querySelector('strong').textContent=title;
  t.querySelector('small').textContent=desc;
  t.querySelector('.tribo-toast-close').onclick=()=>t.remove();
  box.append(t);
  setTimeout(()=>{if(t.isConnected)t.remove();},4200);
}
function theme(){document.documentElement.dataset.theme=parent.document.documentElement.dataset.theme || 'dark';}
theme();
new MutationObserver(theme).observe(parent.document.documentElement,{attributes:true,attributeFilter:['data-theme']});
let pendingLoad=Promise.resolve();
function load(path='',method='GET'){
  const change=pendingLoad.then(()=>loadApps(path,method));
  pendingLoad=change.catch(()=>{});
  return change;
}
async function requestApps(path,method){
  const response=await fetch('/api/loja/apps'+path,{method,cache:'no-store'});
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data)throw Error(typeof data?.detail==='string'?data.detail:'Falha ao acessar a loja (HTTP '+response.status+').');
  return data;
}
async function loadApps(path,method){
  const data=await requestApps(path,method);
  const listed=data.apps.filter(a=>a.id!=='curupira');
  const native = await fetch('/api/loja/nativos').catch(()=>null);
  if (native?.ok) for (const item of await native.json()) listed.push({
    id:'nativo-'+item.id, nome:item.nome, modo:item.instalado?'Instalado':null, externo:item
  });
  apps=listed;
  shared=data.compartilhado;
}
let products = {}, selected = null, category = 'Todos';
let page = 1;
const pageSize = 6;
const section = $('#detail');
const driverPackages = $('#driver-packages');
const STORE_ID = 'tribo-os--1d896a7847da4ce6a3f21f912ba36992';
const DESKTOP_ID = 'tribo-os--7a3c9e12b4f05d81a2c6e8f0914b3d22';
const tabTitles = {catalogo:'Explorar', disponiveis:'Não instalados', instalados:'Instalados', drivers:'Drivers'};
let showDriverPackages = false;
function el(tag, text, cls) {
  const node=document.createElement(tag);
  if(text) node.textContent=text;
  if(cls) node.className=cls;
  return node;
}
function btn(label, handler, cls) {
  const b=el('button',label,cls); b.onclick=handler; return b;
}
function formats(app){
  const types=(app.git||app.git_instalado)?.mimeTypes;
  return Array.isArray(types)?types.filter(x=>typeof x==='string'):[];
}
const handlers={Áudio:'audio/',Vídeo:'video/',Imagens:'image/',Documentos:'application/', 'Modelos 3D':'model/'};
function supports(app,label){
  return Object.hasOwn(handlers,label)&&formats(app).some(m=>m.startsWith(handlers[label])||(label==='Documentos'&&m.startsWith('text/')));
}
function product(app) {
  if(app.externo) return {nome:app.nome,tipo:'Aplicativo gráfico FreeBSD',categoria:'Aplicativos gráficos',
    descricao:app.externo.descricao,recursos:[],requisitos:'Sessão Xpra local'};
  const git=app.git || app.git_instalado;
  if(git) return {...git,tipo:"Aplicativo web",recursos:[],requisitos:"A Loja verifica as dependências Python antes de ativar a versão."};
  return products[app.id] || {nome:app.nome,categoria:'Outros',tipo:'Aplicativo web',descricao:'Descrição ainda não publicada.',recursos:[],requisitos:'Requisitos ainda não informados.'};
}
function isDriver(app) {
  return product(app).categoria === 'Driver';
}
function icon(app) {
  const src=appIcon(app,tab==='catalogo'||tab==='disponiveis');
  if(src){const img=new Image();img.alt='';img.className='icon';img.src=src;return img;}
  const fallback=el('span',product(app).nome[0],'mark');
  if(app.externo?.id==='firefox'){const img=new Image();img.className='icon';img.alt='';img.src='/app/paje/icons/system/apps/firefox.png';img.onerror=()=>img.replaceWith(fallback);return img}
  if(location.protocol==='https:' || app.externo || app.id==='jurupari' || (app.git && !app.modo)) return fallback;
  const img=new Image(); img.alt=''; img.className='icon';
  img.src=media+(app.disponivel?'/live':'')+'/app/'+app.id+'/image/logo/logo.png';
  img.onerror=()=>img.replaceWith(fallback); return img;
}
function screen(app){
  const img=new Image(); img.src='previas/'+app.id+'.webp'; img.alt='Interface do '+product(app).nome; return img;
}
function show(id) {
  selected=id; draw(); $('main').scrollTop=0;
  (selected ? $('#detail h1') : $('#apps h1')).focus();
}
function drawDetails(app){
  const p=product(app), head=el('header'), identity=el('div'), name=el('h1',p.nome);
  name.tabIndex=-1;
  const back=btn('‹  '+tabTitles[tab],()=>show(null),'back');
  identity.append(el('small',p.categoria),name,el('p',p.tipo)); head.append(icon(app),identity);
  const actions=el('div',null,'actions');
  if(app.externo){
    const open=()=>parent.postMessage({type:'saci:abrir-nativo',id:app.externo.id},location.origin);
    const install=()=>{
      document.querySelector('[data-tab=componentes]').click();
      $('#components').src='componentes.html?secao=componentes&selecionar='+encodeURIComponent(app.id);
    };
    actions.append(btn(app.modo?'Abrir':'Instalar',app.modo?open:install));
    if(app.modo && app.externo.id.startsWith('port-')){
      for(const [label,operation] of [['Atualizar','atualizar'],['Remover','remover']]){
        actions.append(btn(label,()=>{
          document.querySelector('[data-tab=ports]').click();
          $('#ports').src='ports.html?'+new URLSearchParams({app:app.externo.pacote,operation});
        }));
      }
    }
    section.replaceChildren(back,head,actions,el('p',p.descricao,'intro'),el('h2','Pacotes do FreeBSD'),
      el('p',app.externo.pacote+' · Xpra · WebSocket local'));
    return;
  }
  const action=(text,key)=>{const b=btn(text,()=>act(app,key));b.disabled=busy;actions.append(b);};
  const isDesktop=app.id===DESKTOP_ID;
  const canOpen=app.id!==STORE_ID && !isDesktop;
  if (isDesktop && app.git_instalado && location.protocol!=='https:' && parent!==self) {
    action('Recarregar desktop','recarregar-desktop');
    const kiosk = btn('Atualizar quiosque', openKioskUpdate);
    kiosk.disabled = busy || syncing;
    actions.append(kiosk);
  }
  if(canOpen && location.protocol==='https:' && app.modo==='instalado' && app.git_instalado)
    action('Abrir','abrir-remoto');
  if(canOpen && location.protocol!=='https:' && app.modo && (app.disponivel || app.modo==='instalado'))action(app.modo==='desenvolvimento'?'Abrir da pasta':'Abrir','abrir');
  if(app.git && app.git.sha256!==app.git_instalado?.sha256) {
    action(app.git_instalado?'Atualizar':app.modo==='instalado'?'Reparar instalação':'Instalar','git');
  }
  
  if(location.protocol!=='https:' && app.disponivel && !app.protegido && app.modo!=='desenvolvimento')action('Vincular pasta','vincular');
  if(app.modo==='desenvolvimento' && app.copia_instalada)action('Usar cópia instalada','usar-copia');
  if(app.modo && !app.base && !app.protegido && app.id!==STORE_ID && !isDesktop)action('Remover','remover');
  section.replaceChildren(back,head,actions,el('p',p.descricao,'intro'));
  if(app.protegido || app.id===STORE_ID) section.append(el('p','Aplicativo protegido pelo Tribo OS.'));
  if(app.erro_execucao){
    const failure=app.erro_execucao;
    section.append(el('h2','Falha durante o uso'),el('p',failure.motivo),
      el('p','Última ocorrência: '+new Date(failure.quando).toLocaleString()+' · Versão '+(failure.versao || 'local')));
  }
  if(app.erro_instalacao){
    const failure=app.erro_instalacao;
    section.append(el('h2','Falha na instalação · '+failure.versao),el('p',failure.motivo));
    if(app.git_instalado)section.append(el('p','Versão em uso: '+app.git_instalado.versao));
  }
  if(p.publicador){
    const profile=el('section');
    const publisher=btn('Publicado por '+p.publicador,()=>{
      profile.replaceChildren(el('h2',p.publicador));
      for(const other of apps.filter(a=>product(a).publicador===p.publicador && isDriver(a)===isDriver(app)))profile.append(btn(other.nome,()=>show(other.id)));
    });
    section.append(publisher,profile);
  }
  if(p.captura)section.append(screen(app));
  if(p.recursos.length){
    const list=el('ul');p.recursos.forEach(r=>list.append(el('li',r)));
    section.append(el('h2','Recursos'),list);
  }
  section.append(el('h2','Requisitos e integração'),el('p',p.requisitos),el('h2','Informações do aplicativo'));
  const facts=el('dl');
  const entries=[['Origem',app.git_instalado?'Catálogo Git · cópia instalada':app.git?'Catálogo Git':app.disponivel?'Pasta compartilhada · app/'+app.id:'Cópia local'],['Instalação',app.modo || 'Disponível para instalar'],['Versão instalada',app.git_instalado?.versao || 'Sem versão declarada'],['Versão no catálogo',app.git?.versao || 'Sem versão declarada'],['Licença do aplicativo',p.licenca || 'Sem declaração individual no catálogo']];
  for(const [label,item] of [['Versão disponível',app.git],['Versão em uso',app.git_instalado]]){
    if(item?.commit) entries.push([label+' · GitHub',item.repositorio+' @ '+item.commit.slice(0,12)]);
  }
  if(formats(app).length)entries.push(['Abre arquivos',formats(app).join(', ')]);
  if(p.uuid)entries.push(['UUID',p.uuid],['Serviços',p.servicos.join(', ')],['Dependências',p.dependencias.join(', ')||'Tribo OS'],['Permissões declaradas',p.permissoes.join(', ')||'Nenhuma']);
  if(products[app.id]) entries.push(['Licença do projeto','BSD-2-Clause para o código do repositório Tribo OS. Os termos das marcas e artes estão pendentes de definição.']);
  for(const [label,value] of entries) facts.append(el('dt',label),el('dd',value));
  const bytes = el('dd','Calculando…');
  facts.append(el('dt','Tamanho dos arquivos'),bytes);
  section.append(facts);
  if(app.modo){
    const state=el('dd','Consultando…');
    facts.append(el('dt','Módulo da API'),state);
    fetch('/api/loja/apps/'+app.id+'/modulo').then(async r=>{
      if(!r.ok)throw Error();
      const data=await r.json();
      state.textContent=[data.estado,data.erro].filter(Boolean).join(' · ');
    }).catch(()=>{state.textContent='Indisponível';});
  }
  if(!app.modo && !app.disponivel){bytes.textContent='Disponível no GitHub';return;}
  fetch('/api/loja/apps/'+app.id+'/tamanho').then(async r=>{
    if(!r.ok) throw Error();
    const {bytes:size,local}=await r.json();
    const units=['B','KiB','MiB','GiB','TiB'];
    const i=Math.min(units.length-1,Math.floor(Math.log2(Math.max(1,size))/10));
    bytes.textContent=(size/1024**i).toLocaleString('pt-BR',{maximumFractionDigits:1})+' '+units[i]+(local?' · cópia instalada':' · pasta compartilhada');
  }).catch(()=>{bytes.textContent='Indisponível';});
}
function draw(){
  syncUpdateControls();
  const ports=tab==='ports';
  const drivers=tab==='drivers';
  const nativeDrivers=drivers && showDriverPackages;
  driverPackages.hidden=!drivers || !!selected;
  driverPackages.textContent=nativeDrivers?'Voltar aos drivers da Loja':'Drivers do FreeBSD';
  $('#ports').hidden=!ports;
  if(ports){$('#components').hidden=true;$('#apps').hidden=true;section.hidden=true;if(!$('#ports').src)$('#ports').src='ports.html';return;}
  const components=tab==='componentes' || nativeDrivers;
  const componentFrame=$('#components');
  componentFrame.hidden=!components;$('#apps').hidden=components || !!selected;section.hidden=components || !selected;
  if(components){
    const scope=nativeDrivers?'drivers':'componentes';
    if(componentFrame.dataset.section!==scope){
      componentFrame.dataset.section=scope;
      componentFrame.title=nativeDrivers?'Drivers do FreeBSD':'Componentes do sistema';
      componentFrame.src='componentes.html?secao='+scope;
    }
    return;
  }
  if(selected){const app=apps.find(a=>a.id===selected);if(app){drawDetails(app);return;}selected=null;return draw();}
  const heading=$('#apps h1');heading.tabIndex=-1;heading.textContent=tabTitles[tab];
  const query=$('.store-search input').value.trim().toLocaleLowerCase();
  const items=apps.filter(app=>{
    if(drivers) return isDriver(app);
    return !isDriver(app) && (tab==='catalogo' || (tab==='disponiveis' ? !app.modo : Boolean(app.modo)));
  });
  const input=$('.store-search input');
  const searchLabel=drivers?'Buscar drivers':'Buscar aplicativos';
  input.setAttribute('aria-label',searchLabel);
  input.placeholder=searchLabel;
  const featured=items.find(a=>a.id==='uirapuru');
  const feature=$('#feature');feature.replaceChildren();feature.hidden=!(featured && tab==='catalogo' && !query && category==='Todos');
  if(!feature.hidden){
    const copy=el('div'),p=product(featured);
    copy.append(el('small',p.tipo),el('h2',p.nome),el('p',p.descricao),btn('Conhecer aplicativo',()=>show(featured.id)));
    feature.append(copy,screen(featured));
  }
  const filters=$('#filters');filters.replaceChildren();filters.hidden=drivers;
  for(const c of ['Todos',...new Set([...items.map(a=>product(a).categoria),...Object.keys(handlers).filter(k=>items.some(a=>supports(a,k)))])]){
    const b=btn(c,()=>{category=c;page=1;draw();});b.setAttribute('aria-pressed',String(c===category));filters.append(b);
  }
  const grid=$('#grid');grid.replaceChildren();
  const matches=items.filter(app=>{
    const p=product(app);
    return (category==='Todos'||p.categoria===category||supports(app,category)) &&
      ([p.nome,p.tipo,p.categoria,p.descricao,...formats(app)].join(' ').toLocaleLowerCase().includes(query) ||
       (query.includes('/') && formats(app).includes(query.split('/')[0]+'/*')));
  });
  const pages=Math.max(1,Math.ceil(matches.length/pageSize));
  page=Math.min(page,pages);
  const pager=$('#pager');
  pager.replaceChildren();
  if(pages>1){
    const go=n=>{page=n;draw();$('#filters').scrollIntoView({block:'start'});};
    const prev=btn('Anterior',()=>go(page-1)), next=btn('Próxima',()=>go(page+1));
    prev.disabled=page===1;next.disabled=page===pages;
    pager.append(prev,el('span',page+' de '+pages+' · '+matches.length+(drivers?' drivers':' aplicativos')),next);
  }
  for(const app of matches.slice((page-1)*pageSize,page*pageSize)){
    const p=product(app);
    const card=btn('',()=>show(app.id),'product');
    const copy=el('div');copy.append(el('small',p.tipo),el('h2',p.nome));
    card.append(icon(app),copy,el('p',p.descricao),el('span',app.erro_instalacao?'Falha na instalação':app.erro_execucao?'Falha durante o uso':app.modo || 'Ver detalhes','link'));grid.append(card);
  }
  if(!grid.children.length) grid.textContent=drivers?(query?'Nenhum driver encontrado.':'Nenhum instalador de driver disponível na Loja.'):query?'Nenhum aplicativo encontrado.':tab==='instalados'?'Os aplicativos instalados aparecerão aqui.':tab==='disponiveis'?'Todos os aplicativos desta categoria já estão instalados.':shared?'Nenhum aplicativo nesta categoria.':'Sincronize o catálogo da Tribo para ver os aplicativos.';
}
async function act(app,action){
  if(busy||syncing)return;
  if(action==='recarregar-desktop'){
    parent.postMessage({type:'tribo:reload-desktop'},location.origin);
    return;
  }
  if(action==='abrir-remoto'){
    busy=true;draw();
    notify('info', app.nome, 'Abrindo aplicativo…');
    try{
      const response=await fetch('/api/loja/apps/'+encodeURIComponent(app.id)+'/abrir',{method:'POST'});
      const data=await response.json();
      if(!response.ok||!data.opened)throw Error(data.detail||'Não foi possível abrir o aplicativo.');
      notify('success', app.nome, 'Aplicativo aberto.');
    }catch(error){notify('danger', 'Falha ao abrir', error.message);}
    finally{busy=false;draw();}
    return;
  }
  if(action==='abrir'){
    if(parent!==self) parent.postMessage({type:'saci:abrir-web',id:app.id},location.origin);
    else window.open(media+(app.modo==='desenvolvimento'?'/live':'')+'/app/'+app.id+'/index.html','_blank','noopener');
    return;
  }
  busy=true;draw();notify('info', app.nome, 'Aplicando alteração…');
  try{await load('/'+app.id+'/'+action,'POST');
  parent.postMessage({type:'tribo:catalog-changed',id:app.id,action},location.origin);
  if(app.id===STORE_ID && action==='git'){location.reload();return;}
  const doneMsg={git:app.git_instalado?'Aplicativo atualizado.':'Instalado pelo catálogo Git.',instalar:'Instalado com sucesso.','usar-copia':'Cópia instalada selecionada.',vincular:'Pasta vinculada para desenvolvimento.',remover:'Aplicativo removido.'}[action];
  notify('success', app.nome, doneMsg || 'Concluído.');}
  catch(e){notify('danger', 'Erro na operação', e.message);await load().catch(()=>{});}finally{busy=false;draw();}
}
const syncButton = $('#sync-git');
const syncLabel = syncButton.querySelector('span');
const updateButton = $('#update-all');
const updates = $('#updates');
const updatesTitle = $('#updates-title');
const updatesStatus = $('#updates-status');
const updatesProgress = $('#updates-progress');
const updatesList = $('#updates-list');
const updatesStart = $('#updates-start');
const updatesClose = $('#updates-close');
let batchRunning = false;
let storeUpdated = false;

function pendingUpdates(){
  const outdated = apps.filter(app=>app.modo==='instalado' && app.git?.sha256
    && app.git_instalado?.sha256 && app.git.sha256!==app.git_instalado.sha256);
  return [...outdated.filter(app=>app.id!==STORE_ID), ...outdated.filter(app=>app.id===STORE_ID)];
}

function syncUpdateControls(){
  const count = pendingUpdates().length;
  updateButton.hidden = !count;
  updateButton.disabled = busy || syncing;
  updateButton.textContent = `Atualizar tudo (${count})`;
  syncButton.disabled = busy || syncing;
}

updateButton.onclick = () => {
  if (busy || syncing) return;
  const queue = pendingUpdates();
  if (!queue.length) return;

  storeUpdated = false;
  updatesTitle.textContent = queue.length === 1 ? '1 atualização disponível' : `${queue.length} atualizações disponíveis`;
  updatesStatus.textContent = '';
  updatesProgress.hidden = true;
  updatesProgress.value = 0;
  updatesProgress.max = queue.length;
  updatesStart.hidden = false;
  updatesStart.disabled = false;
  updatesClose.textContent = 'Cancelar';
  const rows = queue.map(app=>{
    const row = el('li',null,'update-row');
    const info = el('div',null,'update-package');
    info.append(el('strong',app.nome),
      el('small',`${app.git_instalado.versao} → ${app.git.versao}`));
    const status = el('span','Pendente','update-state');
    row.append(info,status);
    return {app,row,status};
  });
  updatesList.replaceChildren(...rows.map(item=>item.row));
  updatesStart.onclick = () => runUpdates(rows);
  updates.showModal();
};

updates.addEventListener('cancel',event=>{
  if (batchRunning) event.preventDefault();
  else if (storeUpdated) {
    event.preventDefault();
    location.reload();
  }
});
updatesClose.onclick = () => {
  if (storeUpdated) location.reload();
  else updates.close();
};

async function runUpdates(rows){
  if (busy || syncing) return;
  batchRunning = busy = true;
  updatesStart.disabled = updatesClose.disabled = true;
  updatesTitle.textContent = 'Atualizando aplicativos';
  updatesProgress.hidden = false;
  let successes = 0;
  try {
    for (const [index,item] of rows.entries()) {
      const {app,row,status} = item;
      updatesStatus.textContent = `${index+1} de ${rows.length} · ${app.nome}`;
      status.textContent = 'Atualizando…';
      row.scrollIntoView({block:'nearest'});
      try {
        const result = await requestApps('/'+encodeURIComponent(app.id)+'/git','POST');
        const installed = result.apps?.find(entry=>entry.id===app.id)?.git_instalado;
        if (!installed || installed.sha256!==app.git.sha256) {
          throw Error('A revisão exibida mudou. Sincronize o catálogo para ver a versão instalada.');
        }
        status.textContent = 'Atualizado';
        row.dataset.state = 'success';
        successes++;
        if (app.id===STORE_ID) storeUpdated = true;
        if (parent!==self) parent.postMessage({type:'tribo:catalog-changed',id:app.id,action:'git'},location.origin);
      } catch (error) {
        status.textContent = 'Falhou';
        row.dataset.state = 'error';
        row.append(el('small',error.message,'update-error'));
      }
      updatesProgress.value = index+1;
    }

    updatesTitle.textContent = 'Atualização concluída';
    const failures = rows.length-successes;
    updatesStatus.textContent = `${successes} de ${rows.length} concluídas${failures ? ` · ${failures} com falha` : ''}.`;
    await load().catch(error=>notify('danger','Falha ao carregar o catálogo',error.message));
  } finally {
    batchRunning = busy = false;
    updatesStart.hidden = true;
    updatesClose.disabled = false;
    updatesClose.textContent = storeUpdated ? 'Reabrir Loja' : 'Fechar';
    draw();
    updatesClose.focus();
  }
}

syncButton.onclick = async () => {
  if (syncButton.disabled || busy || syncing) return;
  syncing = true;
  syncUpdateControls();
  syncButton.setAttribute('aria-busy', 'true');
  syncLabel.textContent = 'Sincronizando…';
  try {
    await load('/sincronizar', 'POST');
    draw();
    notify('success', 'Catálogo sincronizado', 'Lista de aplicativos atualizada.');
  } catch (error) {
    notify('danger', 'Falha ao sincronizar', error.message);
  } finally {
    syncing = false;
    syncLabel.textContent = 'Sincronizar catálogo';
    syncButton.removeAttribute('aria-busy');
    syncUpdateControls();
  }
};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{if(tab==='componentes' || tab==='ports')load().then(draw).catch(e=>{notify('danger','Loja',e.message);});if((tab==='drivers')!==(b.dataset.tab==='drivers'))$('.store-search input').value='';tab=b.dataset.tab;showDriverPackages=false;page=1;selected=null;category='Todos';document.querySelector('[aria-current]').removeAttribute('aria-current');b.setAttribute('aria-current','page');draw();});
driverPackages.onclick=()=>{showDriverPackages=!showDriverPackages;draw();};
const storeSearch=$('.store-search input');
const requestedMime=new URLSearchParams(location.search).get('mime');
if(requestedMime)storeSearch.value=requestedMime.slice(0,129);
storeSearch.oninput=()=>{page=1;draw();};
try{const response=await fetch('produtos.json');if(!response.ok)throw Error('Não foi possível ler as fichas dos aplicativos.');products=await response.json();await load();draw();if(!apps.some(a=>a.git))$('#sync-git').click();}catch(e){notify('danger','Erro ao carregar loja',e.message);}

window.addEventListener('message', event=>{
  if(event.origin===location.origin && [$('#ports')?.contentWindow,$('#components')?.contentWindow].includes(event.source)){
    if(event.data?.type==='saci:abrir-nativo') parent.postMessage(event.data,location.origin);
    if(event.data?.type==='tribo:toast') notify(event.data.kind, event.data.title, event.data.desc);
  }
});
