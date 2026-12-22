'use strict';
const $=id=>document.getElementById(id);
const template=document.querySelector('.browser-tab');
template.remove();
const addButton=document.querySelector('.new-tab-btn');
const tabs=[];
let active,serial=0;
const STUDIES_ITEMS=[];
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
    url.searchParams.set('hl',navigator.languages?.[0]||'en');
  }
  return url.href;
}
function address(text){
  text=text.trim();if(!text)return null;
  if(/^\w[\w+.-]*:/.test(text))return localized(httpUrl(text));
  if(/^[^\s/]+\.[^\s/]+/.test(text))return localized(httpUrl('https://'+text));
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
const heartbeat=setInterval(()=>{
  if(leaving)return;
  for(const t of tabs){const route=t.route;if(!route||t.beating)continue;
    t.beating=true;
    fetch('/heartbeat',{method:'POST',cache:'no-store',headers:{'X-Novix-Shell':'1','X-Route':route.cap}})
      .then(r=>{if(r.status===410&&t.route===route){dispose(t);notice(t,'Session expired. Reload this tab to start fresh.');renderTabs();}})
      .catch(()=>{}).finally(()=>{t.beating=false;});
  }
},15000);
function release(cap){if(cap)fetch('/release',{method:'POST',keepalive:true,headers:{'X-Novix-Shell':'1','X-Route':cap}}).catch(()=>{});}
function dispose(t){t.version++;clearTimeout(t.timer);release(t.route?.cap);t.route=null;t.frame=null;t.page.replaceChildren();t.page.classList.remove('playing');t.title='';}
function visit(value,replace=false){
  if(!value)return dialog('Address unavailable','Enter an HTTP or HTTPS address.');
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
      const live=await fetch('/heartbeat',{method:'POST',headers:{'X-Novix-Shell':'1','X-Route':route.cap}});
      if(t.version!==version||t.route!==route||current(t)!==url)return;
      if(live.ok){navigateWithinRoute(t,url);return;}
    }catch{}
  }
  if(t.version===version&&current(t)===url)mount(t);
}
function navigateWithinRoute(t,url){
  t.notice.hidden=false;t.notice.textContent='Opening page…';
  clearTimeout(t.timer);
  t.timer=setTimeout(()=>{t.notice.textContent='Page timed out. Reload to try again.';},35000);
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
      let source=game.playerUrl;
      if(!source){
        try{
          const response=await fetch('/preview-config.json');
          if(!response.ok)throw Error();
          source=new URL(game.url,(await response.json()).gameOrigin).href;
        }catch{
          if(t.version===version){notice(t,'Game connection unavailable. Reconnect the private preview and reload.');renderTabs();}
          return;
        }
      }
      if(t.version!==version)return;
      const f=frame(t,source,game.title);
      f.addEventListener('load',()=>{if(t===active&&document.hasFocus())f.focus();});
    }else{
      notice(t,'This game is no longer in the library.').append(action('Back to Games',()=>visit('Studies',true)));
    }
  }else if(httpUrl(v)){
    const status=notice(t,'Opening page…');renderTabs();
    try{
      const r=await fetch('/route',{method:'POST',headers:{'X-Novix-Shell':'1','X-Destination':v,'X-Novix-Session':browsingSession,...(prior?{'X-Novix-Previous':prior.cap}:{})}});
      if(r.status===429){status.textContent='Browsing capacity reached. Close an unused tab or try again shortly.';return;}
      if(!r.ok)throw Error();const route=await r.json();if(leaving||t.version!==version){release(route.cap);return;}
      route.upstream=new URL(v).origin;t.route=route;t.notice=status;
      frame(t,route.origin+'/?isolated=1&ui='+encodeURIComponent(location.origin)+'&id='+t.id,'Website');
      t.timer=setTimeout(()=>{status.hidden=false;status.textContent='Page timed out. Reload to try again.';},35000);
    }catch{status.textContent='Novix could not open this destination.';}finally{release(prior?.cap);}
  }
  renderTabs();
}
addEventListener('message',e=>{
  const t=tabs.find(t=>t.route?.origin===e.origin&&t.frame?.contentWindow===e.source);const d=e.data;
  if(!t||!d||String(t.id)!==String(d.id))return;
  if(d.type==='isolate-ready')e.source.postMessage({action:'isolate',id:String(t.id),capability:t.route.cap},e.origin);
  if(d.type==='ready')e.source.postMessage({action:'navigate',id:String(t.id),url:current(t)},e.origin);
  if(d.type==='error'){clearTimeout(t.timer);t.notice.hidden=false;t.notice.textContent=String(d.message||'Page unavailable.').slice(0,220);}
  if(d.type==='origin-proof-navigate'&&t===active&&httpUrl(d.url))visit(d.url,d.redirect===true);
  if(d.type==='navigation'&&httpUrl(d.url)?.origin===httpUrl(current(t))?.origin){
    if(!t.route.committed&&!t.route.committing){
      const route=t.route;route.committing=true;
      void (async()=>{
        try{
          for(let attempt=0;attempt<3&&t.route===route;attempt++){
            try{
              const response=await fetch('/committed',{method:'POST',headers:{'X-Novix-Shell':'1','X-Route':route.cap}});
              if(response.ok){route.committed=true;return;}
              if(response.status===410)return;
            }catch{}
            await new Promise(resolve=>setTimeout(resolve,200*(attempt+1)));
          }
        }finally{route.committing=false;}
      })();
    }
    clearTimeout(t.timer);t.notice.hidden=true;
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
  if(view==='Movies')return visit('https://archive.org/details/feature_films');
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
function renderStudiesGrid(){
 const grid=$('studiesGrid');grid.replaceChildren();
 for(const g of getFilteredStudies()){
   const b=action('',()=>visit('game:'+g.id));b.className='study-card';b.dataset.studyId=g.id;
   b.innerHTML='<div class="study-thumb"><div class="study-thumb-emblem">'+getEmblemSvg(g.icon)+'</div><span class="study-launch-badge">↗</span></div><div class="study-info"><div class="study-card-title"></div><div class="study-card-cat"></div></div>';
   if(g.cover){
     const img=document.createElement('img');img.src=g.cover;img.alt='';img.loading='lazy';img.decoding='async';
     img.onerror=()=>img.remove();b.querySelector('.study-thumb').prepend(img);
   }
   b.querySelector('.study-card-title').textContent=g.title;b.querySelector('.study-card-cat').textContent=g.category;grid.append(b);
 }
 if(!grid.children.length)grid.textContent='No games match your search.';
}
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
for(const id of ['searchInput','topUrlInput'])$(id).onkeydown=e=>{if(e.key==='Enter')doSearch(id);};
$('aiPromptInput').placeholder='Cloud AI is disabled';document.querySelector('.ai-composer-box').onsubmit=e=>e.preventDefault();
newTab();
fetch('/catalog.json').then(r=>r.json()).then(games=>{
  const categories=$('studiesCategorySelect');categories.replaceChildren(new Option('All categories'));
  for(const c of [...new Set(games.map(g=>g.category))].sort())categories.add(new Option(c));
  for(const g of games)g.icon=({Racing:'gauge',Sports:'trophy',Puzzle:'grid'})[g.category]||'gamepad';
  STUDIES_ITEMS.push(...games);renderStudiesGrid();if(active.pending)mount(active);
}).catch(()=>{$('studiesGrid').textContent='Game catalog unavailable.';});
