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
async function details(id){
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
    $('action').disabled=false;$('action').textContent=ready?'Abrir':'Instalar';
    $('action').onclick=()=>{if(ready)parent.postMessage({type:'saci:abrir-nativo',id:appId(id)},location.origin);
      else{$('install').hidden=false;$('password').focus();}};
    $('title').focus();scrollTo(0,0);
    const status=await get('/api/loja');
    if(seq===sequence && status.previa){$('action').disabled=true;$('action').textContent='Instalação disponível no FreeBSD';}
    if(seq===sequence && status.estado?.fase==='instalando' && status.estado.componentes?.includes('port:'+id))watch(id);
  }catch(e){if(seq===sequence)$('message').textContent=e.message;}
}
async function watch(id){
  if(selected?.id!==id)return;
  try{
    const data=await get('/api/loja');if(selected?.id!==id)return;
    const state=data.estado;$('progress').hidden=false;$('action').disabled=state.fase==='instalando';
    $('stage').textContent=state.titulo || state.mensagem || 'Instalação';$('log').textContent=data.log || '';
    const bar=$('progress').querySelector('progress');if(state.total){bar.max=state.total;bar.value=state.etapa || 0;}
    if(state.fase==='instalando')pollTimer=setTimeout(()=>watch(id),1500);
    else if(state.fase==='pronto'){await details(id);$('message').textContent='Aplicativo instalado.';}
    else $('message').textContent=state.mensagem || 'Confira o log da instalação.';
  }catch(e){$('message').textContent=e.message;pollTimer=setTimeout(()=>watch(id),3000);}
}
$('install').onsubmit=async e=>{
  e.preventDefault();if(!selected)return;const id=selected.id;const button=e.currentTarget.querySelector('button');button.disabled=true;
  try{await get('/api/loja/instalar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({componentes:['port:'+id],senha:$('password').value})});
    $('install').hidden=true;await watch(id);
  }catch(e){$('message').textContent=e.message;}finally{$('password').value='';button.disabled=false;}
};
$('query').oninput=()=>{page=1;clearTimeout(timer);timer=setTimeout(browse,150);};
$('category').onchange=()=>{page=1;browse();};
$('back').onclick=browse;
browse();
