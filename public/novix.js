'use strict';
const $=id=>document.getElementById(id);
async function requestWithDeadline(url, options, timeoutMs = 15000) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, {...options,signal:controller.signal});
  } catch (error) {
    if (timedOut) throw new DOMException('Request timed out.', 'TimeoutError');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
const template=document.querySelector('.browser-tab');
template.remove();
const addButton=document.querySelector('.new-tab-btn');
const tabs=[];
let active,serial=0;
const STUDIES_ITEMS=[];
let catalogRequest, studiesSearchTimer;
const studiesPageSize=48;
let matchingStudies=[], shownStudies=0;
const defaultLinks={YouTube:'https://www.youtube.com/',Discord:'https://discord.com/',Instagram:'https://www.instagram.com/',Reddit:'https://www.reddit.com/',GitHub:'https://github.com/'};
// Remove legacy Novix-only records; do not clear unrelated origin keys.
function clearLegacy(){
  for(const name of ['localStorage','sessionStorage'])try{
    const store=window[name];for(const key of ['bookmarks','history','preferences','tabs'])store.removeItem('novix.'+key);
  }catch{}
}
clearLegacy();
const prefs={search:'DuckDuckGo',links:{}};
function action(text,handler){const btn=document.createElement('button');btn.textContent=text;btn.onclick=handler;return btn;}
let panelTrigger;
function dialog(title,...items){
  // A modal should never leave the toolbar dropdown visible behind it.
  hideMenu();
  const modal=$('modal');
  if(!modal.open)panelTrigger=document.activeElement;
  $('modalTitle').textContent=title;
  $('modalBody').replaceChildren(...items);
  $('panelActions').replaceChildren(action('Done',closeModal));
  if(!modal.open)modal.showModal();
  modal.querySelector('.panel-close').focus();
}
function closeModal(){
  if(!$('modal').open)return;
  $('modal').close();
  if(panelTrigger?.isConnected)panelTrigger.focus();
}
function httpUrl(text){try{const u=new URL(text);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u:null;}catch{return null;}}
function localized(url){
  if(!url)return;
  if(url.hostname==='www.google.com'&&url.pathname==='/search'&&!url.searchParams.has('hl')){
    url.searchParams.set('hl','en');
  }
  return url.href;
}
function address(text){
  text=text.trim();if(!text)return null;
  if(/^https?:/i.test(text)){const url=httpUrl(text);if(!url)return null;url.protocol='https:';return localized(url);}
  if(/^\/\//.test(text))return localized(httpUrl('https:'+text));
  if (/^[^\s/:?#]+\.[^\s/:?#]+:443(?:[/#?]|$)/i.test(text)) return localized(httpUrl('https://'+text));
  if(/^\w[\w+.-]*:/.test(text))return null;
  if(!/\s/.test(text)&&/^[^\s/]+\.[^\s/]+/.test(text))return localized(httpUrl('https://'+text));
  return localized(new URL((prefs.search==='Google'?'https://www.google.com/search?q=':'https://duckduckgo.com/?q=')+encodeURIComponent(text)));
}
function current(t){return t.stack[t.at];}
function label(v){return v==='Home'?'Novix':v==='Studies'?'Games':STUDIES_ITEMS.find(g=>'game:'+g.id===v)?.title||httpUrl(v)?.hostname||v;}
function renderTabs(){
  addButton.parentElement.classList.toggle("many",tabs.length>1);
  for(const t of tabs){
    t.button.setAttribute('aria-selected',String(t===active));
    t.button.querySelector('.tab-title').textContent=t.title||label(current(t));
    t.page.hidden=t!==active||!t.page.childElementCount;
  }
  const v=current(active);
  $('homeHub').hidden=v!=='Home';
  if(v==='Studies'){
    if(!STUDIES_ITEMS.length)void loadCatalog().catch(()=>{});
    else if(!$('studiesGrid').childElementCount)renderStudiesGrid();
  }
  $('studiesView').classList.toggle('active',v==='Studies');$('aiView').classList.toggle('active',v==='AI');
  $('topUrlInput').value=httpUrl(v)?v:'';$('searchInput').value='';
  document.querySelector('[title="Back"]').disabled=active.at===0;
  document.querySelector('[title="Forward"]').disabled=active.at===active.stack.length-1;
  setDrawerActive($(v==='Studies'||v.startsWith('game:')?'navGamesBtn':v==='AI'?'navAiBtn':httpUrl(v)?'navSearchBtn':'navHomeBtn'));
}
function newTab(restored){
  const t={id:++serial,stack:['Home'],at:0,version:0,visits:[],bookmarks:[],button:template.cloneNode(true),page:document.createElement('section')};
  if(restored){t.stack=restored.stack;t.at=restored.at;t.pending=true;}
  t.button.removeAttribute('onclick');t.button.tabIndex=0;t.button.setAttribute('role','tab');
  t.button.onclick=()=>{active=t;closeSidebar();if(t.pending)mount(t);else renderTabs();};
  t.button.onkeydown=e=>{if(e.target===t.button&&['Enter',' '].includes(e.key)){e.preventDefault();t.button.click();}};
  const close=t.button.querySelector('.tab-close');close.removeAttribute('onclick');close.tabIndex=0;close.setAttribute('role','button');close.setAttribute('aria-label','Close tab');
  close.onclick=e=>{e.stopPropagation();dispose(t);t.stack.length=0;t.visits.length=0;t.bookmarks.length=0;const i=tabs.indexOf(t);tabs.splice(i,1);t.button.remove();t.page.remove();if(t===active)active=tabs[Math.max(0,i-1)];if(!tabs.length)newTab();else renderTabs();};
  close.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();close.click();}};
  tabs.push(t);addButton.before(t.button);$('documents').append(t.page);active=t;renderTabs();
}
const browsingSession=crypto.randomUUID();
let leaving=false;
let shellRefresh;
function refreshShellSession(){
  // A browser shares one shell cookie across tabs. Coalesce overlapping
  // refreshes so recovery cannot issue competing owner cookies.
  shellRefresh??=requestWithDeadline('/',{cache:'no-store'}).then(response=>response.ok)
    .finally(()=>{shellRefresh=undefined;});
  return shellRefresh;
}
function routeHeartbeat(route){
  return requestWithDeadline('/heartbeat',{
    method:'POST',cache:'no-store',headers:{'X-Novix-Shell':'1','X-Route':route.cap}
  },5000);
}
const heartbeat=setInterval(()=>{
  if(leaving)return;
  for(const t of tabs){const route=t.route;if(!route||t.beating)continue;
    t.beating=true;
    routeHeartbeat(route)
      .then(r=>{if(r.status===410&&t.route===route){dispose(t);notice(t,'Session expired. Reload this tab to start fresh.');renderTabs();}})
      .catch(()=>{}).finally(()=>{t.beating=false;});
  }
},15000);
function release(cap){if(cap)fetch('/release',{method:'POST',keepalive:true,headers:{'X-Novix-Shell':'1','X-Route':cap}}).catch(()=>{});}
function dispose(t){t.version++;clearTimeout(t.timer);release(t.route?.cap);t.route=null;t.frame=null;t.page.replaceChildren();t.page.classList.remove('playing');t.title='';}
function visit(value,replace=false){
  if(!value)return dialog('Address unavailable','Enter an HTTP or HTTPS address.');
  if(replace && active.notice?.isConnected && !active.notice.hidden && current(active)===value)return;
  if(replace){
    active.redirects??=[];
    // A consent form legitimately redirects back to the original URL.
    if(active.redirects.length>=10){
      dispose(active);notice(active,'This website keeps redirecting. Go back or enter a new address.');renderTabs();return;
    }
    active.redirects.push(current(active));
  }else active.redirects=[];
  if(replace)active.stack[active.at]=value;
  else if(current(active)!==value){active.stack.splice(active.at+1);active.stack.push(value);active.at++;}
  closeModal();closeSidebar();
  const t=active;
  if(t.route?.committed&&t.notice?.hidden&&httpUrl(value)?.origin===t.route.upstream){
    navigateWithinRoute(t,value);return;
  }
  mount(t);
}
function move(step){
  const t=active,n=t.at+step;if(n<0||n>=t.stack.length)return;
  t.at=n;t.redirects=[];const value=current(t);
  if(t.route?.committed&&t.notice?.hidden&&httpUrl(value)?.origin===t.route.upstream){
    navigateWithinRoute(t,value);return;
  }
  mount(t);
}
async function reloadTab(){
  const t=active,route=t.route,version=t.version,url=current(t);
  t.redirects=[];
  if(route?.committed&&t.notice?.hidden&&httpUrl(url)?.origin===route.upstream){
    try{
      const live=await routeHeartbeat(route);
      if(t.version!==version||t.route!==route||current(t)!==url)return;
      if(live.ok){navigateWithinRoute(t,url);return;}
    }catch{}
  }
  if(t.version===version&&current(t)===url)mount(t);
}
function pageCover(t,message) {
  const cover=t.notice;
  cover.hidden=false;
  cover.className='notice page-cover';
  const brand=document.createElement('strong');
  brand.className='cover-brand';
  brand.textContent='NOVIX';
  const host=document.createElement('span');
  const destination=httpUrl(current(t));
  const provider={'www.xbox.com':'Xbox Cloud Gaming','play.geforcenow.com':'GeForce NOW',
    'chatgpt.com':'ChatGPT','gemini.google.com':'Gemini','claude.ai':'Claude','chat.deepseek.com':'DeepSeek'}[destination?.hostname];
  const service=provider||destination?.hostname||label(current(t));
  host.textContent=message?service:(provider?'Connecting to ':'Loading ')+service;
  cover.replaceChildren(brand,host);
  if(message){
    const detail=document.createElement('p');
    detail.textContent=message;
    const controls=document.createElement('div');
    controls.append(action('Retry',()=>mount(t)),action('Go Back',()=>move(-1)));
    cover.append(detail,controls);
  }else{
    const progress=document.createElement('span');
    progress.className='cover-progress';
    progress.setAttribute('role','progressbar');
    progress.setAttribute('aria-label','Loading '+service);
    cover.append(progress);
  }
}
function reveal(t){
  if(t.notice.hidden)return;
  t.notice.hidden=true;
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
    t.frame.animate?.([{opacity:.3},{opacity:1}],{duration:160});
}
function navigateWithinRoute(t,url){
  pageCover(t);
  clearTimeout(t.timer);
  t.timer=setTimeout(()=>{pageCover(t,'This page took too long to respond.');},35000);
  t.frame.contentWindow.postMessage({action:'navigate',id:String(t.id),url},t.route.origin);
  renderTabs();
}
function frame(t,src,title){const f=document.createElement('iframe');f.title=title;f.setAttribute('sandbox','allow-forms allow-scripts allow-same-origin allow-pointer-lock');f.allow='fullscreen; gamepad; autoplay';f.allowFullscreen=true;f.referrerPolicy='no-referrer';f.src=src;t.page.append(f);t.frame=f;return f;}
function notice(t,message){const node=document.createElement('div');node.className='notice';node.textContent=message;node.setAttribute('role','status');t.page.append(node);return node;}
async function mount(t){
  const v=current(t),prior=httpUrl(v)?t.route:null;
  if(prior)t.route=null; // Keep the previous jar until the next route is admitted.
  t.pending=false;dispose(t);const version=t.version;
  if(v.startsWith('game:')){
    try{await loadCatalog();}catch{
      if(t.version===version){t.notice=notice(t,'');pageCover(t,'Game catalog unavailable.');renderTabs();}
      return;
    }
    if(t.version!==version)return;
    const game=STUDIES_ITEMS.find(g=>'game:'+g.id===v);
    if(game){
      t.page.classList.add('playing');
      const bar=document.createElement('header');bar.className='gamebar';
      const title=document.createElement('strong');title.textContent=game.title;
      const back=action('Back to Games',()=>{if(t.at>0&&t.stack[t.at-1]==='Studies')move(-1);else visit('Studies',true);});
      const full=action('Fullscreen',async()=>{
        try{const enter=f.requestFullscreen||f.webkitRequestFullscreen;if(!enter)throw Error();await enter.call(f);}catch{dialog('Fullscreen unavailable','This browser supports windowed play here.');}
      });
      bar.append(back,title,full);t.page.append(bar);
      t.notice=notice(t,'');
      pageCover(t);
      renderTabs();
      let source=game.playerUrl;
      if(!source){
        try{
          const response=await fetch('/preview-config.json');
          if(!response.ok)throw Error();
          source=new URL(game.url,(await response.json()).gameOrigin).href;
        }catch{
          if(t.version===version){pageCover(t,'Could not connect to the game.');renderTabs();}
          return;
        }
      }
      if(t.version!==version)return;
      const f=frame(t,source,game.title);
      t.timer=setTimeout(()=>{if(t.version===version) pageCover(t,'The game is taking longer than expected.');},25000);
      f.addEventListener('load',()=>{
        if(t.version!==version) return;
        clearTimeout(t.timer);
        reveal(t);
        if(t===active&&document.hasFocus())f.focus();
      },{once:true});
    }else{
      notice(t,'This game is no longer in the library.').append(action('Back to Games',()=>visit('Studies',true)));
    }
  }else if(httpUrl(v)){
    t.notice=notice(t,'');pageCover(t);renderTabs();
    try{
      const openRoute=()=>requestWithDeadline('/route',{method:'POST',headers:{'X-Novix-Shell':'1','X-Destination':v,'X-Novix-Session':browsingSession,...(prior?{'X-Novix-Previous':prior.cap}:{})}});
      let r=await openRoute();
      if(r.status===403 && (await r.clone().json().catch(()=>({}))).error==='Reload Novix to start a session.'){
        // Server restart invalidates signatures. Refresh only after explicit session rejection.
        const refreshed=await refreshShellSession();
        if(refreshed && !leaving && t.version===version) r=await openRoute();
      }
      if(r.status===429){if(t.version===version)pageCover(t,'Browsing capacity reached. Try again shortly.');return;}
      if(!r.ok){if(t.version===version)pageCover(t,r.status===403?'The session or destination was refused.':'The route service returned HTTP '+r.status+'.');return;}const route=await r.json();if(leaving||t.version!==version){release(route.cap);return;}
      route.upstream=new URL(v).origin;t.route=route;
      frame(t,route.origin+'/?isolated=1&ui='+encodeURIComponent(location.origin)+'&id='+t.id,'Website');
      t.timer=setTimeout(()=>{pageCover(t,'This page took too long to respond.');},35000);
    }catch(error){if(t.version===version)pageCover(t,error.name==='TimeoutError'?'The route service timed out.':'Could not reach the route service.');}finally{release(prior?.cap);}
  }
  renderTabs();
}
addEventListener('message',e=>{
  const t=tabs.find(t=>t.route?.origin===e.origin&&t.frame?.contentWindow===e.source);const d=e.data;
  if(!t||!d||String(t.id)!==String(d.id))return;
  if(d.type==='isolate-ready')e.source.postMessage({action:'isolate',id:String(t.id),capability:t.route.cap,upstream:t.route.upstream},e.origin);
  if(d.type==='ready'&&!t.route.started){t.route.started=true;navigateWithinRoute(t,current(t));}
  if(d.type==='painted'){clearTimeout(t.timer);reveal(t);}
  if(d.type==='error'){clearTimeout(t.timer);pageCover(t,String(d.message||'Page unavailable.').slice(0,220));}
  if(d.type==='origin-proof-navigate'&&t===active&&httpUrl(d.url))visit(d.url,d.redirect===true);
  if(d.type==='navigation'&&httpUrl(d.url)?.protocol==='https:'){
    if(new URL(d.url).origin!==t.route.upstream){
      t.redirects??=[];
      if(t.redirects.length>=10){dispose(t);notice(t,'This website keeps redirecting.');return;}
      t.redirects.push(current(t));t.stack[t.at]=d.url;mount(t);return;
    }
    if(!t.route.committed&&!t.route.committing){
      const route=t.route;route.committing=true;
      void (async()=>{
        try{
          for(let attempt=0;attempt<3&&t.route===route;attempt++){
            try{
              const response=await requestWithDeadline('/committed',{method:'POST',headers:{'X-Novix-Shell':'1','X-Route':route.cap}},5000);
              if(response.ok){route.committed=true;return;}
              if(response.status===410)return;
            }catch{}
            await new Promise(resolve=>setTimeout(resolve,200*(attempt+1)));
          }
        }finally{route.committing=false;}
      })();
    }
    
    if(current(t)!==d.url){t.stack.splice(t.at+1);t.stack.push(d.url);t.at++;}
    t.title=String(d.title||label(d.url)).slice(0,120);
    if(t.visits[0]?.url!==d.url){t.visits.unshift({url:d.url,title:t.title});t.visits.splice(150);}
    renderTabs();
  }
});
addEventListener('pagehide',()=>{
  leaving=true;clearInterval(heartbeat);clearLegacy();
  for(const t of tabs){dispose(t);t.stack.length=0;t.visits.length=0;t.bookmarks.length=0;}
  prefs.search='DuckDuckGo';prefs.links={};
});
// A back/forward cached document must not resume its old private session.
addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
function doSearch(id){const text=$(id).value;if(text.trim())visit(address(text));}
function shortcut(name){visit(address(prefs.links[name]||defaultLinks[name]));}
function selectSidebarNav(btn,view){
  
  visit(view==='Search'?'Home':view);if(view==='Search')$('searchInput').focus();
}
function bookmark(){
  const bookmarks=active.bookmarks;
  const url=current(active);if(!httpUrl(url))return list('Bookmarks',bookmarks);
  const i=bookmarks.findIndex(b=>b.url===url);
  if(i>=0)bookmarks.splice(i,1);else bookmarks.push({url,title:active.title||label(url)});
  list('Bookmarks',bookmarks);
}
function list(title,items){dialog(title,...(items.length?items.map(b=>action(b.title||b.url,()=>visit(b.url))):['No saved pages.']));}
const menuButton=$('menuButton'), browserMenu=$('browserMenu');
const menuItems=[...browserMenu.querySelectorAll('button')];
function hideMenu(restore=false){
  if(browserMenu.inert)return;
  browserMenu.inert=true;menuButton.setAttribute('aria-expanded','false');
  if(restore)menuButton.focus();
}
function openMenu(last=false){
  browserMenu.inert=false;menuButton.setAttribute('aria-expanded','true');
  menuItems[last?menuItems.length-1:0].focus();
}
menuButton.onclick=()=>browserMenu.inert?openMenu():hideMenu(true);
menuButton.onkeydown=e=>{
  if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();openMenu(e.key==='ArrowUp');}
};
browserMenu.onkeydown=e=>{
  const i=menuItems.indexOf(document.activeElement);
  const positions={Home:0,End:menuItems.length-1,ArrowDown:(i+1)%menuItems.length,ArrowUp:(i+menuItems.length-1)%menuItems.length};
  if(Object.hasOwn(positions,e.key)){e.preventDefault();menuItems[positions[e.key]].focus();}
  if(e.key==='Tab')hideMenu(); // Let Tab continue naturally instead of stealing focus.
};
for(const item of menuItems)item.onclick=()=>{
  hideMenu(true);
  switch(item.dataset.destination){
    case 'Bookmarks':list('Bookmarks',active.bookmarks);break;
    case 'History':list('History',active.visits);break;
    case 'Settings':settings();break;
  }
};
document.addEventListener('pointerdown',e=>{
  if(!browserMenu.contains(e.target)&&!menuButton.contains(e.target))hideMenu();
});
window.addEventListener('blur',()=>hideMenu());
function settings(){
  dialog('Customize',$('settingsForm').content.cloneNode(true));
  const form=$('preferencesForm'), provider=form.elements.provider;
  provider.value=prefs.search;
  for(const [name,url] of Object.entries(defaultLinks)){
    const row=document.createElement('label');row.className='shortcut-field';
    const icon=document.querySelector('.tile-btn[title="'+name+'"] svg').cloneNode(true);
    icon.setAttribute('aria-hidden','true');
    const label=document.createElement('span');label.textContent=name;
    const input=document.createElement('input');input.name=name;input.type='url';input.required=true;
    input.value=prefs.links[name]||url;input.autocomplete='off';input.spellcheck=false;
    input.oninput=()=>input.setCustomValidity('');
    row.append(icon,label,input);$('shortcutFields').append(row);
  }
  const submit=document.createElement('button');submit.type='submit';submit.setAttribute('form',form.id);
  submit.textContent='Save changes';submit.className='primary';
  $('panelActions').replaceChildren(action('Cancel',closeModal),submit);
  form.onsubmit=e=>{
    e.preventDefault();
    const links={...prefs.links};
    for(const name of Object.keys(defaultLinks)){
      const input=form.elements.namedItem(name),url=httpUrl(input.value.trim());
      if(!url){input.setCustomValidity('Enter an HTTP or HTTPS address without credentials.');input.reportValidity();return;}
      links[name]=url.href;
    }
    const next={...prefs,search:provider.value,links};
    Object.assign(prefs,next);closeModal();
  };
}
function studiesStatus(message, retry=false) {
  const status=$('studiesStatus');
  status.replaceChildren();
  status.hidden=!message;
  if (message) status.append(document.createTextNode(message));
  if (retry) status.append(action('Retry',()=>void loadCatalog().catch(()=>{})));
}
function appendStudiesPage() {
  const fragment=document.createDocumentFragment();
  for(const g of matchingStudies.slice(shownStudies,shownStudies+studiesPageSize)){
    const b=action('',()=>visit('game:'+g.id));b.className='study-card';b.dataset.studyId=g.id;
    b.innerHTML='<div class="study-thumb"><div class="study-thumb-emblem">'+getEmblemSvg(g.icon)+'</div><span class="study-launch-badge">↗</span></div><div class="study-info"><div class="study-card-title"></div><div class="study-card-cat"></div></div>';
    if(g.cover){
      const img=document.createElement('img');img.src=g.cover;img.alt='';img.loading='lazy';img.decoding='async';
      img.onerror=()=>img.remove();b.querySelector('.study-thumb').prepend(img);
    }
    b.querySelector('.study-card-title').textContent=g.title;
    b.querySelector('.study-card-cat').textContent=g.category;
    fragment.append(b);
  }
  shownStudies+=fragment.childElementCount;
  $('studiesGrid').append(fragment);
  $('studiesMore').hidden=shownStudies>=matchingStudies.length;
  if (matchingStudies.length) studiesStatus('Showing '+shownStudies+' of '+matchingStudies.length+' games');
}
function scheduleStudiesSearch() {
  clearTimeout(studiesSearchTimer);
  studiesSearchTimer=setTimeout(renderStudiesGrid,110);
}
function renderStudiesGrid() {
  clearTimeout(studiesSearchTimer);
  if (!STUDIES_ITEMS.length) return;
  matchingStudies=getFilteredStudies();
  shownStudies=0;
  $('studiesGrid').replaceChildren();
  if (!matchingStudies.length) studiesStatus('No games match your search.');
  appendStudiesPage();
}
$('studiesMore').onclick=()=>{
  const first=shownStudies;
  appendStudiesPage();
  $('studiesGrid').children[first]?.focus({preventScroll:true});
};
function pickRandomStudy(){const items=getFilteredStudies();if(items.length)visit('game:'+items[Math.floor(Math.random()*items.length)].id);}
$('modal').addEventListener('cancel',e=>{e.preventDefault();closeModal();});
$('modal').onclick=e=>{
  const r=$('modal').getBoundingClientRect();
  if(e.target===$('modal')&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))closeModal();
};
addEventListener('keydown',e=>{
  if(e.key!=='Escape'||$('modal').open)return;
  if(!browserMenu.inert)hideMenu(true);
  else if(!$('sidebarDrawer').inert){closeSidebar();$('sidebarHandle').focus();}
});
for(const id of ['searchInput','topUrlInput'])$(id).onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();doSearch(id);}};
$('aiPromptInput').placeholder='Cloud AI is disabled';document.querySelector('.ai-composer-box').onsubmit=e=>e.preventDefault();
newTab();
function loadCatalog(){
  if (!catalogRequest) studiesStatus('Loading game library…');
  catalogRequest??=requestWithDeadline('/catalog.json').then(response=>{
    if(!response.ok)throw Error('Catalog unavailable');
    return response.json();
  }).then(games=>{
  if (!Array.isArray(games)||!games.length) throw Error('Game catalog is empty');
  const categories=$('studiesCategorySelect');categories.replaceChildren(new Option('All categories'));
  for(const c of [...new Set(games.map(g=>g.category))].sort())categories.add(new Option(c));
  for(const g of games){
    g.icon=({Racing:'gauge',Sports:'trophy',Puzzle:'grid'})[g.category]||'gamepad';
    g.searchTerms=(g.title+' '+g.category).toLowerCase();
  }
  STUDIES_ITEMS.push(...games);if(current(active)==='Studies')renderStudiesGrid();
}).catch(error=>{catalogRequest=undefined;studiesStatus('Could not load the game library.',true);throw error;});
  return catalogRequest;
}

/* Integrated Cloud Gaming */
const novixCloudTabs=new WeakSet();
const novixAppReturn=new WeakMap();

function syncNovixCloudMode(){
  const tab=active;
  const enabled=!!(tab&&tab.page&&
    novixCloudTabs.has(tab)&&!tab.page.hidden);

  document.body.classList.toggle('novix-cloud-mode',enabled);

  for(const page of document.querySelectorAll('#documents > section')){
    const selected=enabled&&page===tab.page;
    page.classList.toggle('novix-cloud-app',selected);

    let exit=page.querySelector(':scope > .novix-cloud-exit');

    if(!selected){
      exit?.remove();
      continue;
    }

    if(!exit){
      exit=document.createElement('button');
      exit.type='button';
      exit.className='novix-cloud-exit';
      exit.textContent='×';
      exit.title=novixAppReturn.has(tab)?'Return to AI Hub':'Return to Cloud Gaming';
      exit.setAttribute('aria-label','Exit app');

      exit.onclick=()=>{
        novixCloudTabs.delete(tab);
        syncNovixCloudMode();
        visit('Home',true);
        const cloud=document.getElementById(
novixAppReturn.get(tab)||'novixCloudView');
novixAppReturn.delete(tab);
        if(!cloud.open)cloud.showModal();
      };

      page.append(exit);
    }
  }
}

const originalCloudRenderTabs=renderTabs;

renderTabs=function(...args){
  const result=originalCloudRenderTabs.apply(this,args);
  syncNovixCloudMode();
  return result;
};

window.novixLaunchCloud=function(provider){
  const destinations={
    xbox:'https://www.xbox.com/en-US/play',
    geforce:'https://play.geforcenow.com/'
  };

  if(!Object.hasOwn(destinations,provider)||!active)return;

  document.getElementById('novixCloudView').close();
  novixCloudTabs.add(active);

  // Use the existing isolated Novix proxy route.
  visit(destinations[provider]);
  syncNovixCloudMode();
};



window.novixLaunchAI=function(provider){
const destinations={
chatgpt:'https://chatgpt.com/',
gemini:'https://gemini.google.com/',
claude:'https://claude.ai/',
deepseek:'https://chat.deepseek.com/'
};

if(!Object.hasOwn(destinations,provider)||!active)return;

document.getElementById('novixAIHub').close();
novixAppReturn.set(active,'novixAIHub');
novixCloudTabs.add(active);

visit(destinations[provider]);
syncNovixCloudMode();
};

if(new URL(location.href).searchParams.get('play')==='roblox'){
  history.replaceState(history.state,'',location.pathname);
  $('novixCloudView').showModal();$('nxStart').focus();
}
// Private, ephemeral browsing route. Never append game navigation to tab history.
(()=>{
 const menu=$('novixCloudView'),box=$('nxPlayer'),stage=$('nxStage'),load=$('nxLoading');
 const sound=$('nxSound'),tip=$('nxAudio'),gain=$('nxGain');
 const gameURL='https://now.gg/apps/mini-games-rb/19905/Brookhaven.html';
 function belongs(url){
   return url?.origin==='https://now.gg'&&!url.username&&!url.password;
 }
 let run,hiddenTimer,idle,hideTimer;
 const bar=box.querySelector('header'),reveal=$('nxReveal');
 // A provider-owned fullscreen iframe sits above the normal Novix toolbar.
 // Offer a way back on touch devices without overriding the game's inputs.
 const back=$('nxReturn'),corner=$('nxCorner'),leave=$('nxExit');
 function hideBack(){
   if(corner.matches('[popover]')){
     if(corner.matches(':popover-open'))corner.hidePopover();
     corner.removeAttribute('popover');
   }
   back.hidden=true;
 }
 document.addEventListener('fullscreenchange',()=>{
   const label=document.fullscreenElement?'Exit fullscreen':'Fullscreen';
   $('nxFull').setAttribute('aria-label',label);
   $('nxFull').title=label;
   if(!box.open)return;
   if(run?.frame&&document.fullscreenElement===run.frame){
     // Keep both buttons in the browser's top layer while the stream is fullscreen.
     try{
       corner.setAttribute('popover','manual');
       back.hidden=false;
       corner.showPopover();
     }catch{
       corner.removeAttribute('popover');back.hidden=true;
       document.exitFullscreen().catch(()=>{});
     }
   }else{
     hideBack();
     if(run?.live&&document.fullscreenElement===$('nxSurface')){
       run.frame.focus();
       tuckControls();
     }else controls();
   }
 });
 back.onclick=()=>{if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})};
 function controls(){
   clearTimeout(hideTimer);
   bar.hidden=false;reveal.hidden=true;
   if(run&&load.hidden&&tip.hidden)hideTimer=setTimeout(()=>{
     if(bar.querySelector(':focus-visible')||!tip.hidden)return;
     bar.hidden=true;reveal.hidden=false;
   },2300);
 }
 function tuckControls(){
   clearTimeout(hideTimer);
   tip.hidden=true;sound.setAttribute('aria-expanded','false');
   bar.hidden=true;reveal.hidden=false;
 }
 reveal.onclick=()=>{
   const keyboard=reveal.matches(':focus-visible');
   controls();
   if(keyboard)sound.focus();
   else run?.frame?.focus();
 };
 bar.onpointermove=bar.onfocusout=bar.onpointerleave=()=>{
   // The browser fires focusout when a focused button is hidden.
   if(!bar.hidden)controls();
 };
 box.addEventListener('pointerdown',e=>{
   if(!bar.contains(e.target)&&!tip.contains(e.target)){tip.hidden=true;sound.setAttribute('aria-expanded','false')}
 });
 box.addEventListener('keydown',e=>{if(e.key==='Tab')controls()});

 function resetIdle(){
   clearTimeout(idle);
   if(run)idle=setTimeout(()=>fail('Session closed after 15 minutes without input.'),900000);
 }
 for(const name of ['pointerdown','keydown','touchstart'])box.addEventListener(name,resetIdle,{passive:true});
 function releaseGame(){
   const r=run;run=null;hideBack();
   clearTimeout(hiddenTimer);clearTimeout(idle);
   tip.hidden=true;sound.setAttribute('aria-expanded','false');controls();
   if(!r)return;
   clearInterval(r.heartbeat);clearTimeout(r.timeout);
   r.frame?.remove();
   if(r.cap)release(r.cap);
 }
 function show(title,detail,error=false){
   load.hidden=false;controls();
   $('nxTitle').textContent=title;$('nxDetail').textContent=detail;
   load.classList.toggle('failed',error);
   load.querySelector('.nxNote').hidden=error;
   sound.hidden=error;
   $('nxAgain').hidden=!error;
   $('nxRetry').hidden=error;
   if(error&&box.open)$('nxAgain').focus({preventScroll:true});
 }
 function fail(text,title='Couldn’t start Roblox'){
   releaseGame();show(title,text,true);
 }
 function revealPlayer(r,live){
   if(!live&&r.live)return;
   r.restoring=false;
   r.live=live;
   load.hidden=true;
   clearTimeout(r.timeout);
   r.frame.focus();
   if(live)tuckControls();else controls();
 }

 function send(r,action,extra={}){
   r.frame.contentWindow.postMessage({action,id:r.id,...extra},r.origin);
 }
 async function connect(){
   releaseGame();
   const r=run={id:crypto.randomUUID()};resetIdle();
   show('Starting Roblox','Opening an isolated Novix connection…');
   // Keep a repeated Enter key from immediately triggering Leave Game.
   load.focus({preventScroll:true});
   r.timeout=setTimeout(()=>{if(run===r)fail('The game service took too long to respond.')},45000);
   try{
     const openRoute=()=>requestWithDeadline('/route',{method:'POST',headers:{'X-Novix-Shell':'1','X-Destination':gameURL}});
     let res=await openRoute();
     // A saved tab can outlive the signed shell cookie or a server restart.
     // Renew only an explicitly expired shell, never a refused destination.
     if(res.status===403&&(await res.clone().json().catch(()=>null))?.error==='Reload Novix to start a session.'){
       if(run!==r||!box.open)return;
       if(await refreshShellSession()&&run===r&&box.open)res=await openRoute();
     }
     if(!res.ok){
       if(run===r)fail(res.status===429?'Close an unused Novix tab and try again.':
         res.status===403?'Novix couldn’t open this session. Reload the page to try again.':'Novix couldn’t reach the game service.');
       return;
     }
     const route=await res.json();
     if(run!==r){release(route.cap);return}
     r.cap=route.cap;r.origin=route.origin;
     const frame=r.frame=document.createElement('iframe');
     frame.title='Roblox game stream';
     frame.referrerPolicy='no-referrer';
     frame.sandbox='allow-scripts allow-same-origin allow-forms allow-pointer-lock';
     frame.allow="autoplay; fullscreen; gamepad; microphone 'none'; camera 'none'; clipboard-read 'none'; geolocation 'none'";
     frame.src=route.origin+'/?'+new URLSearchParams({isolated:'1',ui:location.origin,id:r.id,player:'roblox'});
     stage.append(frame);
     show('Starting Roblox','Preparing your private session…');
     r.heartbeat=setInterval(async()=>{
       if(run!==r||r.pending)return;
       r.pending=true;
       try{
         const reply=await routeHeartbeat(r);
         if(!reply.ok){
           if(reply.status===410||reply.status===403){
             if(run===r)fail('Start a new session to reconnect.','Cloud session ended');
             return;
           }
           throw Error();
         }
         r.missedBeats=0;
       }catch{
         // The route lease lasts a minute. A single missed check should not
         // destroy a healthy live stream on a brief Wi-Fi interruption.
         r.missedBeats=(r.missedBeats||0)+1;
         if(run===r&&r.missedBeats>=3)fail('The Novix connection was lost.','Stream interrupted');
       }
       finally{r.pending=false}
     },15000);
   }catch{if(run===r)fail('Check your connection and try again.')}
 }
 addEventListener('message',e=>{
   const r=run,d=e.data;
   if(!r?.frame||e.source!==r.frame.contentWindow||e.origin!==r.origin||d?.id!==r.id)return;
   switch(d.type){
     case 'isolate-ready':send(r,'isolate',{capability:r.cap});break;
     case 'ready':
       if(r.started)return;
       r.started=true;
       send(r,'volume',{value:Number(gain.value)/100});
       show('Connecting to Roblox','Opening Brookhaven RP…');
       clearTimeout(r.timeout);
       r.timeout=setTimeout(()=>{if(run===r)fail('The provider did not load the Roblox player.')},60000);
       send(r,'navigate',{url:gameURL});
       break;
     case 'navigation':{
       const url=httpUrl(d.url);
       if(!belongs(url))return fail('The game tried to open another site. The session has been closed.');
       if(!r.committed){
         r.committed=true;
         fetch('/committed',{method:'POST',headers:{'X-Novix-Shell':'1','X-Route':r.cap}}).catch(()=>{});
       }
       break;
     }
     case 'game-ui':revealPlayer(r,false);break;
     case 'game-launch':
       clearTimeout(r.timeout);
       r.timeout=setTimeout(()=>{if(run===r)fail('The provider did not start a live stream.')},90000);
       show('Starting Roblox','Requesting a cloud session…');
       break;
     case 'game-queued':
     case 'game-preparing':
     case 'game-loading':
     case 'game-waiting':{
       // A paused video may still be mounted. Keep the shorter recovery
       // deadline until the same player actually delivers frames again.
       if(r.restoring&&(d.type==='game-waiting'||d.type==='game-loading'))break;
       r.restoring=false;
       const detail={
         'game-loading':'Contacting the game service…',
         'game-queued':'Waiting for an available cloud session…',
         'game-preparing':'Waiting for the game to start…',
         'game-waiting':'Player connected · Waiting for live video…'
       };
       r.live=false;
       show('Preparing Roblox',detail[d.type]);
       clearTimeout(r.timeout);
       r.timeout=setTimeout(()=>{if(run===r)fail('The provider did not start a live stream.')},d.type==='game-queued'?300000:90000);
       break;
     }
     case 'game-rtc':
       fail('The stream needs WebRTC. Check that it’s enabled in your browser.');break;
     case 'game-controls':controls();break;
     case 'game-input':
       resetIdle();
       if(!tip.hidden){tip.hidden=true;sound.setAttribute('aria-expanded','false');controls()}
       break;
     case 'game-video':revealPlayer(r,true);break;
     case 'game-capacity':
       fail('All available sessions are in use. Try again later.','All sessions are busy');break;
     case 'game-ended':
       fail('Start a new session to reconnect.','Cloud session ended');break;
     case 'game-interrupted':
       if(r.live){
         r.live=false;
         r.restoring=true;
         show('Restoring Roblox','Waiting for the video to resume…');
         clearTimeout(r.timeout);
         r.timeout=setTimeout(()=>{if(run===r)fail('Reconnect to start a new session.','Stream interrupted')},30000);
       }
       break;
     case 'game-tls':fail('The game couldn’t establish a secure connection. Try reconnecting.');break;
     case 'game-network-refused':
       fail('The cloud service detected a VPN or proxy. Use a connection without one, then try again.','Connection blocked');
       break;
     case 'game-unavailable':
       fail('The cloud player failed to load. Try again in a few minutes.','Roblox is unavailable');
       break;
     case 'game-error':case 'error':fail('The cloud player failed to load. Try reconnecting.');break;
   }
 });
 $('nxStart').onclick=()=>{if(!box.open){menu.close();box.showModal();connect()}};
 $('nxRetry').onclick=$('nxAgain').onclick=()=>{if(box.open&&!leavingGame)connect()};
 // Keep Leave independent of the auto-hiding controls, including while loading.
 let leavingGame=false;
 leave.onclick=async()=>{
   if(!box.open||leavingGame)return;
   leavingGame=true;
   try{
     const full=document.fullscreenElement;
     const exit=full&&(full===run?.frame||full===$('nxSurface'))
       ?document.exitFullscreen().catch(()=>{}):null;
     releaseGame();
     if(exit)await exit;
     if(box.open)box.close();
   }finally{leavingGame=false}
 };
 box.oncancel=e=>{if(document.fullscreenElement){e.preventDefault();document.exitFullscreen().catch(()=>{})}};
 sound.onclick=()=>{tip.hidden=!tip.hidden;controls();sound.setAttribute('aria-expanded',String(!tip.hidden))};
 gain.oninput=()=>{
   $('nxAmount').textContent=gain.value+'%';
   if(run?.frame)send(run,'volume',{value:Number(gain.value)/100,userAction:true});
 };
 $('nxFull').hidden=!document.fullscreenEnabled;
 $('nxFull').onclick=async()=>{
   try{if(document.fullscreenElement)await document.exitFullscreen();else await $('nxSurface').requestFullscreen()}
   catch{$('nxFull').hidden=true}
 };
 box.onclose=()=>{if(box.open)return;releaseGame();tip.hidden=true;sound.setAttribute('aria-expanded','false');menu.showModal();$('nxStart').focus()};
 document.addEventListener('visibilitychange',()=>{
   clearTimeout(hiddenTimer);
   if(document.hidden&&run)hiddenTimer=setTimeout(()=>{if(document.hidden&&run)fail('Closed after two minutes in the background.')},120000);
 });
 addEventListener('pagehide',()=>{releaseGame();if(box.open)box.close()});
})();
