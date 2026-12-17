const $=id=>document.getElementById(id);
const area=parent.document.documentElement;
function theme(){document.documentElement.dataset.theme=area.dataset.theme || 'dark';}
theme();if(parent!==window)new MutationObserver(theme).observe(area,{attributes:true,attributeFilter:['data-theme']});
let page=1, sequence=0, selected=null, timer, pollTimer;
async function get(url, options){
  const r=await fetch(url,options);
  const data=await r.json();
  if(!r.ok) throw Error(typeof data.detail==='string'?data.detail:'Não foi possível consultar a loja.');
  return data;
}
function node(tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;}
function icon(row){
  if(row.has_icon){
    const img=new Image();img.className='port-icon';img.loading='lazy';img.alt='';
    img.src='/api/loja/ports/'+encodeURIComponent(row.id)+'/icon';return img;
  }
  const symbols={graphics:'photo-gallery',multimedia:'video-player',audio:'music-player',games:'gamepad',
    devel:'code',editors:'code',www:'network',net:'network-monitor',sysutils:'cpu',math:'calculator',
    science:'calculator',lang:'terminal',shells:'terminal'};
  const img=new Image();img.className='port-icon';img.loading='lazy';img.alt='Ícone da categoria '+row.category;
  img.src='/paje-branding/output/icons/64/'+(symbols[row.category] || 'files')+'.png';return img;
}
async function browse(){
  const seq=++sequence;
  selected=null;clearTimeout(pollTimer);$('product').hidden=true;$('browse').hidden=false;$('message').textContent='';
  try{
    const data=await get('/api/loja/ports?'+new URLSearchParams({q:$('query').value,category:$('category').value,page}));
    if(seq!==sequence)return;
    page=data.page;
    $('highlights').replaceChildren(...data.featured.map(row=>{
      const b=node('button','','highlight'),img=new Image(),text=node('span','');
      img.src='/api/loja/ports/'+encodeURIComponent(row.id)+'/preview';img.alt='';
      text.append(node('small',row.category),node('strong',row.name));
      b.append(img,text);b.onclick=()=>details(row.id);return b;
    }));
    if($('category').options.length===1)for(const cat of data.categories)$('category').add(new Option(cat,cat));
    $('count').textContent=data.total.toLocaleString('pt-BR')+' aplicativos';
    $('items').replaceChildren(...data.items.map(row=>{
      const b=node('button','','port-card'),info=node('span','');
      info.append(node('small',row.category),node('strong',row.name));b.append(icon(row),info,node('p',row.summary));
      b.onclick=()=>details(row.id);return b;
    }));
    if(!data.total)$('items').textContent='Nenhum aplicativo encontrado.';
    $('pages').replaceChildren();
    if(data.pages>1){
      for(const [label,delta] of [['Anterior',-1],['Próxima',1]]){
        const b=node('button',label,'back');b.disabled=page+delta<1||page+delta>data.pages;
        b.onclick=()=>{page+=delta;browse();scrollTo(0,0);};
        if(delta===1)$('pages').append(node('span',page+' de '+data.pages));
        $('pages').append(b);
      }
    }
  }catch(e){if(seq===sequence)$('message').textContent=e.message;}
}
const appId=id=>id==='firefox'?'firefox':'port-'+id;
function bytes(n){return Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(n/1048576)+' MiB';}
function confirmAction(operation){
  const form=$('install');
  form.dataset.operation=operation;
  form.querySelector('button').textContent=({instalar:'Instalar',atualizar:'Atualizar',remover:'Remover'})[operation]+' '+selected.name;
  form.hidden=false;
  $('password').focus();
}
async function details(id,operation){
  clearTimeout(pollTimer);
  const seq=++sequence;
  try{
    const [r,apps]=await Promise.all([get('/api/loja/ports/'+encodeURIComponent(id)),get('/api/loja/nativos')]);
    if(seq!==sequence)return;
    selected=r;$('browse').hidden=true;$('product').hidden=false;$('install').hidden=true;$('progress').hidden=true;
    $('badge').replaceChildren(icon(r));$('kind').textContent=r.category;$('title').textContent=r.name;
    $('summary').textContent=r.summary;$('description').textContent=r.description;$('facts').replaceChildren();
    for(const [k,v] of [['Origem',r.origin],['Versão no catálogo',r.version],['Licença',r.license],['Download do pacote',bytes(r.download)],['Tamanho instalado',bytes(r.installed_size)],['Site do projeto',r.website],['Origem da prévia',r.screen?'AppStream · Debian':r.has_preview?'Captura local do Pajé':'Identidade visual'],['Repositório','FreeBSD 15 · amd64 · quarterly']]){
      if(v)$('facts').append(node('dt',k),node('dd',v));
    }
    $('figure').hidden=false;$('cover').replaceChildren(icon(r),node('strong',r.name));
    $('shot').hidden=!r.has_preview;$('cover').hidden=!!r.has_preview;
    if(r.has_preview){
      $('shot').onerror=()=>{$('shot').hidden=true;$('cover').hidden=false;$('caption').textContent='Identidade do aplicativo';};$('shot').alt='Interface de '+r.name;
      $('caption').textContent=r.caption || 'Interface do aplicativo';$('shot').src='/api/loja/ports/'+encodeURIComponent(r.id)+'/preview';
    }else {$('shot').removeAttribute('src');$('caption').textContent='Identidade do aplicativo · '+r.category;}
    const ready=apps.some(a=>a.id===appId(id)&&a.instalado);
    for(const [key,op] of [['update','atualizar'],['remove','remover']]){
      $(key).hidden=!ready || id==='firefox';$(key).onclick=()=>confirmAction(op);
    }
    $('action').disabled=false;$('action').textContent=ready?'Abrir':'Instalar';
    $('action').onclick=()=>{if(ready)parent.postMessage({type:'saci:abrir-nativo',id:appId(id)},location.origin);
      else confirmAction('instalar');};
    if(ready && id!=='firefox' && ['atualizar','remover'].includes(operation))confirmAction(operation);else $('title').focus();scrollTo(0,0);
    const status=await get('/api/loja');
    if(seq===sequence && status.previa){$('action').disabled=true;$('action').textContent='Instalação disponível no FreeBSD';}
    if(seq===sequence && status.estado?.componentes?.includes('port:'+id)){
      showOperation(status.estado);
      if(status.estado.fase==='instalando')pollTimer=setTimeout(()=>watch(id,seq),1500);
    }
  }catch(e){if(seq===sequence)$('message').textContent=e.message;}
}
let lastPhase='';
function showOperation(state){
  const running=state.fase==='instalando';
  const labels={instalar:'Instalação',atualizar:'Atualização',remover:'Remoção'};
  const phase={pronto:'concluída com sucesso',erro:'finalizada com erro',interrompido:'interrompida'};
  const operation=labels[state.operacao] || 'Operação';
  $('progress').hidden=false;
  for(const key of ['action','update','remove'])$(key).disabled=running;
  const stageEl=$('stage');
  const text=running ? (state.titulo || operation+' em andamento…') : (state.fase==='pronto'?'✓ ':'✕ ')+operation+' '+(phase[state.fase] || state.fase);
  stageEl.textContent=text;
  stageEl.style.cssText=running
    ? 'display:block;padding:10px 14px;border-radius:10px;background:rgba(59,130,246,.14);border:1px solid rgba(59,130,246,.4);margin-bottom:10px;'
    : state.fase==='pronto'
      ? 'display:block;padding:10px 14px;border-radius:10px;background:rgba(34,197,94,.14);border:1px solid rgba(34,197,94,.45);color:#4ade80;margin-bottom:10px;'
      : 'display:block;padding:10px 14px;border-radius:10px;background:rgba(239,68,68,.14);border:1px solid rgba(239,68,68,.45);color:#f87171;margin-bottom:10px;';
  $('log').textContent=[state.log,state.mensagem].filter(Boolean).join('\n');
  const det=$('progress').querySelector('details');
  if(det && !running && lastPhase==='instalando'){
    det.open=false;
    parent.postMessage({
      type:'tribo:toast',
      kind:state.fase==='pronto'?'success':'danger',
      title:text,
      desc:selected?.name || ''
    }, location.origin);
  }
  lastPhase=state.fase;
  const bar=$('progress').querySelector('progress');
  bar.hidden=!running;
  if(state.total){bar.max=state.total;bar.value=state.etapa || 0;}
  else bar.removeAttribute('value');
}
async function watch(id,seq=sequence){
  if(seq!==sequence || selected?.id!==id)return;
  try{
    const data=await get('/api/loja');
    if(seq!==sequence || selected?.id!==id)return;
    if(!data.estado?.componentes?.includes('port:'+id)){await details(id);return;}
    showOperation(data.estado);
    if(data.estado.fase==='instalando')pollTimer=setTimeout(()=>watch(id,seq),1500);
    else await details(id);
  }catch(e){
    if(seq!==sequence || selected?.id!==id)return;
    $('message').textContent=e.message;
    pollTimer=setTimeout(()=>watch(id,seq),3000);
  }
}
$('install').onsubmit=async e=>{
  e.preventDefault();if(!selected)return;const id=selected.id;const button=e.currentTarget.querySelector('button');button.disabled=true;
  try{await get($('install').dataset.operation==='instalar'?'/api/loja/instalar':'/api/loja/gerenciar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({componentes:['port:'+id],operacao:$('install').dataset.operation,senha:$('password').value})});
    $('install').hidden=true;await watch(id);
  }catch(e){$('message').textContent=e.message;}finally{$('password').value='';button.disabled=false;}
};
$('query').oninput=()=>{page=1;clearTimeout(timer);timer=setTimeout(browse,150);};
$('category').onchange=()=>{page=1;browse();};
$('back').onclick=browse;
const params=new URLSearchParams(location.search);
if(params.has('app'))details(params.get('app'),params.get('operation'));else browse();
