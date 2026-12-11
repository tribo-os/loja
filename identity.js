(()=> {
  const names={'pt-BR':'Loja','en-US':'App Store','es-ES':'Tienda'};
  function apply(locale){const name=names[locale]||names['pt-BR'];document.title=name;document.documentElement.lang=locale||'pt-BR';for(const node of document.querySelectorAll('[data-store-name]'))node.textContent=name;}
  function current(){try{return parent.document.documentElement.lang||localStorage.getItem('saciLocale')||'pt-BR'}catch{return localStorage.getItem('saciLocale')||'pt-BR'}}
  apply(current());
  window.addEventListener('message',event=>{if(event.source===parent&&event.origin===location.origin&&(event.data?.type==='paje:locale'||event.data?.type==='paje:tema'))apply(event.data.locale||event.data.lang||current());});
  if(parent!==window){try{new MutationObserver(()=>apply(current())).observe(parent.document.documentElement,{attributes:true,attributeFilter:['lang']})}catch{}}
})();
