const query = new URLSearchParams(location.search);
const id = query.get('id'), shell = query.get('ui');
if (parent === window || !shell) throw Error('Missing shell');
const send = (type, extra = {}) => parent.postMessage({type, id, ...extra}, shell);
async function bounded(promise, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + ' timed out.')), 15000);
    })]);
  } finally { clearTimeout(timer); }
}
function applyNavigationDefaults(target) {
  const requested = target.href;
  const {hostname, pathname, searchParams} = target;
  const google = hostname === 'www.google.com' || hostname === 'google.com';
  const youtube = hostname === 'www.youtube.com' || hostname === 'youtube.com';
  const consent = hostname === 'consent.google.com' || hostname === 'consent.youtube.com';
  const googlePage = google && ['/', '/search'].includes(pathname);
  const youtubePage = youtube && ['/', '/results', '/watch', '/shorts'].some(
    entry => pathname === entry || (entry === '/shorts' && pathname.startsWith('/shorts/'))
  );
  if (googlePage || youtubePage || consent) {
    if (!searchParams.has('hl')) searchParams.set('hl', 'en');
    if (!searchParams.has('gl')) searchParams.set('gl', 'US');
  }
  if (youtubePage) {
    // A light first document on a dark device makes YouTube replace the
    // whole page during startup. Request the matching theme on the first GET.
    if (!searchParams.has('theme') && !searchParams.has('themeRefresh') &&
        matchMedia('(prefers-color-scheme: dark)').matches) {
      searchParams.set('theme', 'dark');
    }
    if (requested !== target.href) return {requested, effective: target.href};
  }
  if ((hostname === 'tiktok.com' || hostname === 'www.tiktok.com') && pathname === '/') {
    target.pathname = '/en/';
  }
  if ((hostname === 'duckduckgo.com' || hostname === 'www.duckduckgo.com') &&
      pathname === '/' && searchParams.has('q') && !searchParams.has('kl')) {
    searchParams.set('kl', 'us-en');
  }
  if ((hostname === 'bing.com' || hostname === 'www.bing.com') && ['/', '/search'].includes(pathname)) {
    if (!searchParams.has('setlang')) searchParams.set('setlang', 'en-us');
    if (!searchParams.has('cc')) searchParams.set('cc', 'US');
  }
}
const gameMode=query.get('player')==='roblox';
function providerPage(url){
  return url.protocol==='https:'&&url.hostname==='now.gg'&&!url.port&&!url.username&&!url.password&&
    url.pathname==='/apps/mini-games-rb/19905/Brookhaven.html';
}
// now.gg can return a successful HTTP status with a network refusal page
// while preparing a guest. Examine only this specific HTML error response.
// Nothing from the provider page is stored or sent to the Novix shell.
function networkRefused(text){
  return /proxy\s*\/\s*vpn\s+detected/i.test(text);
}
let streamStarted=false,refusalSent=false;
async function checkGameStart(url,method,response){
  if(!gameMode||streamStarted||refusalSent||method!=='POST'||url.origin!=='https://now.gg'||
     !url.pathname.endsWith('/createPlayUser')||
     !response.headers.some(([name,value])=>name.toLowerCase()==='content-type'&&/^text\/html\b/i.test(value)))return;
  const limit=65536;
  let text='';
  if(response.body?.tee){
    const [original,sample]=response.body.tee();
    response.body=original;
    const reader=sample.getReader(),decoder=new TextDecoder();
    try{
      let left=limit;
      while(left>0){
        const {value,done}=await reader.read();
        if(done)break;
        text+=decoder.decode(value.subarray(0,left),{stream:true});
        left-=value.byteLength;
        if(networkRefused(text))break;
      }
    }finally{reader.cancel().catch(()=>{});}
  }else if(typeof response.body==='string'){
    text=response.body.slice(0,limit);
  }else if(response.body instanceof ArrayBuffer){
    text=new TextDecoder().decode(response.body.slice(0,limit));
  }
  if(!streamStarted&&!refusalSent&&networkRefused(text)){
    refusalSent=true;
    send('game-network-refused');
  }
}
let volume=1,volumeTouched=false,watchedDocument,unwatch=()=>{};
function setGameVolume(el){
  el.volume=volume;
  if(volumeTouched&&el.srcObject)el.muted=volume===0;
}
// A presentation layer for the dedicated Roblox route. Keep the provider's
// original video, its keyboard/touch handlers and its native aspect ratio.
// The ordinary browser, other cloud games and the shell never get these rules.
function fitGameVideo(doc,video){
  const surface=video.parentElement;
  const field=video.closest('section')||surface;
  if(!surface||!field||field===doc.body)return;
  const mobile=surface.classList.contains('mobileMode');
  const style=doc.createElement('style');
  style.textContent=`
    html[data-nx-playing],html[data-nx-playing] body{
      overflow:clip!important;overscroll-behavior:none!important;background:black!important
    }
    /* Keep the dimensions the provider uses to calculate input positions.
       Off-screen catalog links should not take keyboard focus behind the game. */
    [data-nx-path] > :not([data-nx-path],[data-nx-field],dialog,[aria-modal=true],[role=dialog]){
      visibility:hidden!important;pointer-events:none!important
    }
    [data-nx-field="desktop"]{
      position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;
      height:calc(100dvh + var(--nx-footer,0px))!important;
      max-height:none!important;max-width:none!important;min-width:0!important;min-height:0!important;
      margin:0!important;padding:0!important;border:0!important;box-sizing:border-box!important;
      z-index:2147483640!important;overflow:hidden!important;background:black!important
    }
    [data-nx-field="mobile"]{z-index:2147483640!important;overflow:hidden!important;background:black!important}
    [data-nx-surface]{isolation:isolate;z-index:30!important;border:none!important}
    [data-nx-surface]>video[data-nx-game]{z-index:8!important}
    [data-nx-surface]>#ng-control-bar,
    [data-nx-surface]>:has(#game-controls-cross),
    [data-nx-field] .drag-react{visibility:hidden!important;pointer-events:none!important}
    [data-nx-reward],[data-nx-promo]{display:none!important}
    [data-nx-field="mobile"] [data-nx-surface]{container-type:size}
    [data-nx-field="mobile"] [data-nx-surface]>video[data-nx-game].landscape-0{
      width:min(100cqw,calc(100cqh * var(--nx-aspect)))!important;
      height:min(100cqh,calc(100cqw / var(--nx-aspect)))!important;
      top:50%!important;left:50%!important;transform:translate(-50%,-50%)!important
    }
    [data-nx-field="mobile"] [data-nx-surface]>div:not(:has(input,textarea,canvas,[role=dialog])){
      visibility:hidden!important;pointer-events:none!important
    }
  `;
  const html=doc.documentElement;
  const setAspect=()=>{
    if(video.videoWidth&&video.videoHeight)
      video.style.setProperty('--nx-aspect',String(video.videoWidth/video.videoHeight));
  };
  // now.gg reserves the content height of its bottom toolbar. Give that
  // space back to the video through the same resize path as a window resize.
  let footer;
  const measure=()=>{
    const h=footer?.isConnected?footer.clientHeight:0;
    field.style.setProperty('--nx-footer',Math.min(128,h)+'px');
  };
  const sizes=new ResizeObserver(measure);
  const refreshLayout=()=>{
    const current=mobile?null:surface.querySelector(':scope > #ng-control-bar.footer');
    if(current!==footer){
      sizes.disconnect();footer=current;
      if(footer)sizes.observe(footer);
      measure();
    }
  };
  html.setAttribute('data-nx-playing','');
  const path=[];
  for(let node=field.parentElement;node&&node!==doc.body&&node.id!=='__next';node=node.parentElement){
    node.setAttribute('data-nx-path','');
    path.push(node);
  }
  field.setAttribute('data-nx-field',mobile?'mobile':'desktop');
  surface.setAttribute('data-nx-surface','');
  video.setAttribute('data-nx-game','');
  setAspect();video.addEventListener('resize',setAspect);
  doc.head.append(style);
  refreshLayout();
  const layout=new MutationObserver(refreshLayout);
  layout.observe(surface,{childList:true});
  return ()=>{
    layout.disconnect();sizes.disconnect();style.remove();
    video.removeEventListener('resize',setAspect);
    video.style.removeProperty('--nx-aspect');field.style.removeProperty('--nx-footer');
    html.removeAttribute('data-nx-playing');field.removeAttribute('data-nx-field');
    for(const node of path)node.removeAttribute('data-nx-path');
    for(const node of doc.querySelectorAll('[data-nx-reward],[data-nx-promo]')){
      node.removeAttribute('data-nx-reward');node.removeAttribute('data-nx-promo');
    }
    surface.removeAttribute('data-nx-surface');video.removeAttribute('data-nx-game');
  };
}
function watchGame(doc){
  if(!gameMode||!doc?.body||watchedDocument===doc)return;
  watchedDocument=doc;
  unwatch();
  let lastInput=0,lastEdge=0,launchAt=0,restoreLayout;
  const playLabel=/^(?:play|launch) in browser$/i;
  const manualLaunch=e=>{
    if(!e.isTrusted||launchAt||closed)return;
    const button=e.target.closest?.('button,[role=button]');
    if(button&&playLabel.test(button.innerText?.trim()))launchAt=Date.now();
  };
  doc.addEventListener('click',manualLaunch,true);
  const input=e=>{
    if(!closed&&e.isTrusted&&e.type==='pointermove'&&e.clientY<18&&
       Math.abs(e.clientX-doc.defaultView.innerWidth/2)<160&&Date.now()-lastEdge>500){lastEdge=Date.now();send('game-controls')}
    if(!closed&&e.isTrusted&&Date.now()-lastInput>5000){lastInput=Date.now();send('game-input')}
  };
  for(const name of ['pointerdown','keydown','touchstart','pointermove'])doc.addEventListener(name,input,{passive:true,capture:true});
  let active=null,activeSource=null,previous='',pending=0,closed=false;
  const waiting=new WeakSet();
  function report(status){
    if(status!==previous&&!closed){previous=status;send(status)}
  }
  // Optional promotions can arrive in a floating layer after playback has
  // started. Limit changes to presentation. Keep required interactions intact.
  const offer=/^now\.gg(?: logo)?$|\bnow\s*(?:prime|premium|bux)\b|\b(?:get|install|download|try|join|play on|play with|powered by)\s+(?:the )?now\.gg\b|\bnow\.gg\s*(?:premium|rewards?|store|app|shop|wallet)\b|ads help keep now\.gg free|^remove ads$/i;
  const essential='input,form,iframe,textarea,canvas,video,audio,[contenteditable=true],#preroll-wrapper,[data-nx-field],[data-nx-surface]';
  const prompt=/\b(?:consent|privacy|terms|verification|verify|captcha|sign in|log in|payment|purchase|checkout|session ended|time limit|disconnected|permission|ad blocker)\b/i;
  const layerSelector='dialog,[role=dialog],[aria-modal=true],[role=status],[role=alert],.Toastify__toast,aside,[data-promo]';
  const ignored='#ng-control-bar,script,style,noscript,template,[data-nx-promo],[data-nx-reward],form,textarea,[contenteditable=true],#preroll-wrapper';
  function checkOffer(node){
    if(!active||!node)return;
    const el=node.nodeType===3?node.parentElement:node;
    if(!el||el.nodeType!==1||el.closest(ignored)||el.contains(active))return;
    const copy=(node.nodeType===3?node.data:el.getAttribute('aria-label')||el.getAttribute('alt')||el.getAttribute('title')||'').trim();
    if(!offer.test(copy)&&!/(?:lose your reward|lose my reward)/i.test(copy))return;
    let panel=el.closest(layerSelector);
    if(!panel||panel.contains(active))panel=el.closest('a,button,[role=button]')||el;
    if(panel.contains(active))return;
    // An unlabelled reward modal may be wrapped in its own backdrop.
    for(let parent=panel.parentElement;parent&&parent!==doc.body&&!parent.contains(active);parent=parent.parentElement){
      if(parent.querySelector(essential)||parent.matches(essential))break;
      const text=parent.textContent.trim();
      if(text.length>1000||prompt.test(text))break;
      if(text!==panel.textContent.trim()&&panel.matches(layerSelector))break;
      const style=doc.defaultView.getComputedStyle(parent);
      if(style.position==='fixed'||style.position==='absolute'||parent.matches(layerSelector)){
        panel=parent;
        if(style.position==='fixed')break;
      }
    }
    const text=panel.textContent.trim();
    if(panel.matches(essential)||panel.querySelector(essential)||prompt.test(text)||text.length>1000)return;
    const reward=/lose your reward/i.test(text)&&/keep playing/i.test(text);
    if(reward||offer.test(copy))panel.setAttribute(reward?'data-nx-reward':'data-nx-promo','');
  }
  function checkPromotions(node){
    if(node.nodeType===3)return checkOffer(node);
    if(node.nodeType!==1||node.closest(ignored))return;
    checkOffer(node);
    const walk=doc.createTreeWalker(node,5,{acceptNode(part){
      if(part.nodeType===3)return 1;
      if(part.matches(ignored))return 2;
      return part.matches('[aria-label],[alt],[title]')?1:3;
    }});
    while(walk.nextNode())checkOffer(walk.currentNode);
  }
  function preparing(){
    const pre=doc.getElementById('preroll-wrapper');
    return pre&&pre.getClientRects().length&&doc.defaultView.getComputedStyle(pre).visibility!=='hidden';
  }
  function inspect(){
    if(closed)return;
    if(!doc.body||doc.defaultView===null)return;
    // Never expose the surrounding catalog if a track or the player goes away.
    if(active?.isConnected&&active.srcObject===activeSource&&activeSource?.active&&
       activeSource.getVideoTracks().some(t=>t.readyState==='live')&&!active.paused)return;
    if(active){
      report('game-interrupted');
      restoreLayout?.();restoreLayout=null;
      active=activeSource=null;
    }
    const text=doc.body.innerText.trim().slice(0,560);
    if(networkRefused(text))return report('game-network-refused');
    if(/servers? (?:are )?overloaded|all (?:the )?servers (?:are )?busy|servers? at capacity/i.test(text))return report('game-capacity');
    if(/session (?:has )?(?:expired|ended)|disconnected due to inactivity/i.test(text))return report('game-ended');
    if(/Internal Service Worker Error|SSL connect error/i.test(text))return report(/SSL|code 35/i.test(text)?'game-tls':'game-error');
    if(/disabled WebRTC|enable WebRTC/i.test(text))return report('game-rtc');
    if(/an unexpected error has occurred|try out these top-performing games/i.test(text))return report('game-unavailable');
    // Keep the Novix loading screen up through the provider's complete launch
    // sequence. Do not skip timers or treat a preview/intro video as the game.
    if(preparing()||/will launch after the ad/i.test(text))return report('game-preparing');
    if(/waiting in queue|your position in (the )?queue/i.test(text))return report('game-queued');
    const player=doc.getElementById('js-game-video');
    // A video element can be mounted before the guest has pressed Play.
    // Wait for a usable button without consuming the one automatic click.
    if(!player||(!streamStarted&&!player.srcObject)){
      if(/verify you are human|sign in to continue/i.test(text))return report('game-ui');
      const play=[...doc.querySelectorAll('button,[role=button]')].find(el=>
        playLabel.test(el.innerText?.trim())&&el.getBoundingClientRect().height>=16&&
        doc.defaultView.getComputedStyle(el).visibility==='visible'&&!el.disabled);
      if(play){
        if(!launchAt){
          if(doc.hidden)return;
          const rect=play.getBoundingClientRect();
          const hit=doc.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
          if(!hit||!play.contains(hit)||doc.querySelector('[aria-modal="true"]'))return report('game-ui');
          launchAt=Date.now();
          report('game-launch');
          play.click();
        }else if(Date.now()-launchAt>3500&&!/Preparing to launch|Launching game/i.test(text))report('game-ui');
        return;
      }
    }
    const stream=player?.tagName==='VIDEO'&&player.srcObject?.getVideoTracks?.().some(t=>t.readyState==='live')&&
      player.videoWidth>0&&!player.paused?player:null;
    if(stream){
      if(waiting.has(stream))return;
      waiting.add(stream);
      const source=stream.srcObject;
      const ready=()=>{
        waiting.delete(stream);
        if(closed||!stream.isConnected||stream.paused||stream.srcObject!==source||!source.active||preparing())return;
        restoreLayout=fitGameVideo(doc,stream);
        if(!restoreLayout)return report('game-error');
        streamStarted=true;
        active=stream;activeSource=stream.srcObject;
        checkPromotions(doc.body);
        for(const el of doc.querySelectorAll('audio,video'))if(el.srcObject)setGameVolume(el);
        // Give the native player time to react to its new dimensions before
        // uncovering the feed. No canvas or second copy of the stream.
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          if(!closed&&active===stream&&activeSource===source&&stream.isConnected)report('game-video');
        }));
      };
      if(stream.requestVideoFrameCallback)stream.requestVideoFrameCallback(ready);
      else if(stream.readyState>=2)ready();
      else waiting.delete(stream);
      return;
    }
    const interaction=!player&&Array.from(doc.querySelectorAll('button,[role=button],form')).some(el=>{
      if(el.getBoundingClientRect().height<10||doc.defaultView.getComputedStyle(el).visibility!=='visible')return false;
      return /verify|consent|accept all|reject all|captcha/i.test(el.innerText+' '+el.getAttribute('aria-label'));
    });
    if(interaction)return report('game-ui');
    report(player?'game-waiting':'game-loading');
  }
  const refresh=changes=>{
    if(active)for(const change of changes){
      // A provider may reuse the same overlay for a later, required prompt.
      const target=change.target.nodeType===3?change.target.parentElement:change.target;
      const reused=target?.closest('[data-nx-promo],[data-nx-reward]');
      if(reused){
        reused.removeAttribute('data-nx-promo');
        reused.removeAttribute('data-nx-reward');
        checkPromotions(reused);
      }else if(change.type==='childList'){
        for(const node of change.addedNodes)checkPromotions(node);
      }else checkOffer(change.target);
    }
    if(active&&changes.every(change=>change.type!=='childList'))return;
    if(!pending)pending=setTimeout(()=>{pending=0;inspect()},120);
  };
  const observer=new MutationObserver(refresh);
  observer.observe(doc.body,{subtree:true,childList:true,characterData:true,
    attributeFilter:['aria-label','alt','title']});
  const poll=setInterval(inspect,750);
  unwatch=()=>{closed=true;doc.removeEventListener('click',manualLaunch,true);for(const name of ['pointerdown','keydown','touchstart','pointermove'])doc.removeEventListener(name,input,true);observer.disconnect();clearInterval(poll);clearTimeout(pending);restoreLayout?.()};
  inspect();
}
// Begin setup in parallel, keeping all capabilities in this isolated frame.
function loadEngineScripts(){
  return Promise.all(['/scramjet/scramjet.js','/controller/controller.api.js'].map(path=>{
    const script=document.createElement('script');
    script.async=false;
    script.src=path;
    return new Promise((resolve,reject)=>{
      script.onload=resolve;
      script.onerror=()=>reject(Error('Engine asset unavailable'));
      document.head.append(script);
    });
  }));
}
function toBase64(bytes){
  if(typeof bytes.toBase64==='function')return bytes.toBase64();
  const parts=[];
  for(let i=0;i<bytes.length;i+=16384)parts.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
  return btoa(parts.join(''));
}
async function readWasm(){
  const shared=document.querySelector('meta[name="novix-wasm"]')?.content;
  if(shared){
    try{
      const res=await fetch(shared,{credentials:'omit',signal:AbortSignal.timeout(2500)});
      if(res.ok)return {path:shared,bytes:await res.arrayBuffer()};
    }catch{} // An isolated origin always has its own packaged copy.
  }
  const path='/scramjet/scramjet.wasm';
  const res=await fetch(path);
  if(!res.ok)throw Error('Rewriter unavailable');
  return {path,bytes:await res.arrayBuffer()};
}
let frame, resolveGrant, paintTimer, checkPaint, lastPainted, youtubeRequest;
function cancelPaintCheck(){
  clearTimeout(paintTimer);
  checkPaint=null;
}
addEventListener('pagehide',cancelPaintCheck);
const grant = new Promise(resolve => { resolveGrant = resolve; });
addEventListener('message', event => {
  if (event.source !== parent || event.origin !== shell || String(event.data?.id) !== id) return;
  if(gameMode&&event.data.action==='volume'&&Number.isFinite(event.data.value)){
    volume=Math.min(1,Math.max(0,event.data.value));
    volumeTouched=event.data.userAction===true;
    for(const el of frame?.element.contentDocument?.querySelectorAll('audio,video')||[])if(el.srcObject)setGameVolume(el);
  }
  if (event.data.action === 'isolate') resolveGrant({key:event.data.capability,upstream:event.data.upstream});
  if (event.data.action === 'navigate' && frame) {
    try {
      const target = new URL(event.data.url);
      if (target.protocol !== 'https:' || target.username || target.password) throw Error();
      if(gameMode&&!providerPage(target))throw Error();
      youtubeRequest = applyNavigationDefaults(target);
      const previous=frame.element.contentDocument;
      cancelPaintCheck();
      const deadline=performance.now()+35000;
      const start=performance.now();
      const next=()=>{
        const elapsed=performance.now()-start;
        paintTimer=setTimeout(checkPaint,gameMode?150:elapsed<1500?32:elapsed<5000?90:200);
      };
      checkPaint=()=>{
        clearTimeout(paintTimer);
        if(performance.now()>deadline){cancelPaintCheck();return;}
        const doc=frame.element.contentDocument;
        if(!doc?.body||doc.URL==='about:blank')return next();
        // A previous document can remain visible until navigation commits.
        if(doc===previous && target.href!==lastPainted)return next();
        if(!doc.body.innerText.trim() && !Array.from(doc.querySelectorAll('img,video,canvas,svg')).some(el=>el.getBoundingClientRect().height>12))return next();
        cancelPaintCheck();
        lastPainted=target.href;
        // Slow optional assets must not delay detection of provider prompts or errors.
        if(gameMode&&doc!==previous){
          try{
            const href=frame.element.contentWindow.location.href;
            const resolved=new URL(new URL(href).origin===location.origin?$scramjet.unrewriteUrl(href,frame.context):href);
            if(providerPage(resolved))watchGame(doc);
          }catch{}
        }
        send('painted');
      };
      next();
      frame.go(target.href);
    } catch { send('error', {message:'The engine could not navigate to this address.'}); }
  }
});
let phase = 'Session handshake';
try {
  send('isolate-ready');
  const {key,upstream} = await bounded(grant, phase);
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error();
  phase = 'Service worker registration';
  const workers = navigator.serviceWorker;
  if (!workers) throw Error();
  // Fetch and compile the transport during worker startup, including on
  // browsers that ignore modulepreload. The relay is initialized below.
  const moduleURL = document.querySelector('link[rel=modulepreload]').href;
  const transport = import(moduleURL).catch(error => {
    if (new URL(moduleURL).origin === location.origin) throw error;
    return import('/transport/index.mjs');
  });
  void transport.catch(() => {});
  const assets=Promise.all([loadEngineScripts(),readWasm()]);
  void assets.catch(()=>{});
  const registration=workers.register('/sw.js');
  void registration.catch(()=>{});
  phase = 'Transport initialization';
  const {default:LibcurlClient,bindNovixRelay,prepareTransport,onRelayData} = await bounded(transport, phase);
  const socketUrl = new URL('/wisp/',location.origin);
  socketUrl.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  bindNovixRelay(socketUrl.href,key);
  class EnglishTransport extends LibcurlClient {
    async request(url, method, body, headers, signal) {
      const localized=headers.filter(([name])=>name.toLowerCase()!=='accept-language');
      localized.push(['Accept-Language','en-US,en;q=0.9']);
      let response;
      try {
        response=await super.request(url,method,body,localized,signal);
      } catch (error) {
        // Code 35 is a TLS handshake failure before an HTTP response. Give a
        // bodyless read one retry with identical TLS and destination policy.
        if (signal?.aborted || !['GET','HEAD'].includes(method) || body != null ||
            !(error instanceof TypeError) || !/^Request failed with error code 35:/.test(error.message)) {
          throw error;
        }
        await new Promise(resolve=>setTimeout(resolve,150));
        if (signal?.aborted) throw signal.reason ?? error;
        response=await super.request(url,method,body,localized,signal);
      }
      if(gameMode)checkGameStart(url,method,response).catch(()=>{});
      return response;
    }
  }
  const client=new EnglishTransport({
    wisp:socketUrl.href,transport:gameMode?undefined:prepareTransport?.(upstream)
  });
  if(!gameMode)onRelayData?.(client);
  phase = 'Service worker registration';
  await bounded(registration, phase);
  phase = 'Service worker activation';
  await bounded(workers.ready, phase);
  if (!workers.controller) await bounded(new Promise(resolve => {
    const claimed = () => {
      if (!workers.controller) return;
      workers.removeEventListener('controllerchange', claimed);
      resolve();
    };
    workers.addEventListener('controllerchange', claimed);
    claimed();
  }), phase);
  const [,wasm]=await bounded(assets,'Engine assets');
  class NovixController extends $scramjetController.Controller {
    async loadScramjetWasm(){
      if(this.wasmAlreadyFetched)return;
      if(typeof $scramjet.setWasm!=='function')return super.loadScramjetWasm();
      // Reuse a single validated package fetch for the controller and
      // its virtual script. The controller owns this string per route.
      $scramjet.setWasm(wasm.bytes);
      this.wasmAlreadyFetched=true;
      if('wasmPayload' in this)this.wasmPayload="self.WASM = '"+toBase64(new Uint8Array(wasm.bytes))+"';";
    }
  }
  const controller = new NovixController({
    serviceworker:workers.controller, transport:client,
    config:{wasmPath:wasm.path}
  });
  phase = 'Controller handshake';
  await bounded(controller.wait(), phase);
  frame = controller.createFrame(undefined,{plugins:[]});
  frame.element.allow = 'fullscreen; autoplay';
  frame.element.allowFullscreen = true;
  frame.element.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
  frame.element.addEventListener('load', () => {
    try {
      const href = frame.element.contentWindow.location.href;
      if (href === 'about:blank') return;
      if(!gameMode)checkPaint?.();
      const url = new URL($scramjet.unrewriteUrl(href,frame.context));
      if (url.protocol !== 'https:' || url.username || url.password) throw Error();
      if(gameMode){
        if(!providerPage(url)){send('game-error');return}
        watchGame(frame.element.contentDocument);
      }
      // Keep generated defaults out of the address bar and Back history.
      // Only map an exact match so real YouTube redirects remain visible.
      const hrefForShell = url.href === youtubeRequest?.effective ? youtubeRequest.requested : url.href;
      youtubeRequest = null;
      send('navigation',{url:gameMode?url.origin:hrefForShell,title:gameMode?'Roblox':frame.element.contentDocument.title});
    } catch { send('error',{message:'The destination loaded without a readable navigation result.'}); }
  });
  document.body.append(frame.element);
  send('ready');
} catch (error) {
  send('error',{message:phase+' failed ('+(error?.name || 'Error')+'). Reload to retry.'});
}
