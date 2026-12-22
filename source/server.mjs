import http from 'node:http';
import {gzipSync} from 'node:zlib';
import {createAdmission} from './runtime/isolation/admission.mjs';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createReadStream,readFileSync,statSync,realpathSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createLocalWebSockets} from './runtime/isolation/local-websockets.mjs';
import {createOriginRegistry,upstreamOrigin} from './runtime/isolation/origin-registry.mjs';
import {createUpstreamHTTP} from './runtime/isolation/upstream-http.mjs';
import {createRouteLease} from './runtime/isolation/route-lease.mjs';
import {serveBrokerHTTP,proxyDiagnostic,authorizeLocalForm} from './runtime/isolation/fixture-http-route.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const port=Number(process.env.NOVIX_SHELL_PORT||8780), shell='http://127.0.0.1:'+port;
const contentPort=Number(process.env.NOVIX_CONTENT_PORT||8781);
const privateIngress=process.env.NOVIX_PRIVATE_INGRESS==='1';
const classicPairs=JSON.parse(process.env.NOVIX_LOCAL_CLASSIC_PAIRS||'[]');
for(const [page,script] of classicPairs){
  if(upstreamOrigin(page)!==page||!script.startsWith('https://')||upstreamOrigin(script)===page)throw Error('Invalid local classic script pair');
}
const virtualHosts=new Map();
// One private ingress dispatches exact authorities to isolated handlers. Never
// use the shell as a fallback for an expired or unknown content authority.
function registerContent(server,label){
  const authority=label+'.novix.localhost:'+contentPort;
  if(virtualHosts.has(authority))throw Error('Content origin already allocated');
  server.expectedHost=authority;
  virtualHosts.set(authority,server);
  return 'http://'+authority;
}
const registry=createOriginRegistry(), broker=createUpstreamHTTP({registry});
const routes=new Map();
const sockets=createLocalWebSockets({cookie:broker.socketCookie,allowed:r=>registry.authorize(r.workspace,r.id)===r});
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json',wasm:'application/wasm',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',svg:'image/svg+xml',ogg:'audio/ogg',mp3:'audio/mpeg',webp:'image/webp',woff2:'font/woff2',woff:'font/woff',ttf:'font/ttf',atlas:'text/plain',eot:'application/vnd.ms-fontobject',gif:'image/gif',ico:'image/x-icon'};
function serveFile(req,res,folder,name){
  try {
    const base=path.join(root,folder), file=realpathSync(path.join(base,decodeURIComponent(name)));
    if(!file.startsWith(base+path.sep))throw Error();
    let payload=file;
    if(folder.startsWith('games/hosted/')&&file.endsWith('.js')&&existsSync(file+'.gz')){
      res.setHeader('Vary','Accept-Encoding');
      if(/(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding']||'')){
        payload=realpathSync(file+'.gz');
        if(!payload.startsWith(base+path.sep))throw Error();
        res.setHeader('Content-Encoding','gzip');
      }
    }
    const stat=statSync(payload);
    if(!stat.isFile())throw Error();
    if(folder.startsWith('games/hosted/')||folder==='public'&&name.startsWith('/game-covers/')){
      const etag='W/"'+stat.size+'-'+stat.mtimeMs+'"';
      res.setHeader('ETag',etag);
      res.setHeader('Cache-Control','public, max-age=300');
      if(req.headers['if-none-match']===etag)return res.writeHead(304).end();
    }
    res.setHeader('Content-Length',stat.size);
    if(!res.hasHeader('Content-Type'))res.setHeader('Content-Type',types[file.split('.').pop()]||'application/octet-stream');
    if(req.method==='HEAD')return res.end();
    createReadStream(payload).on('error',()=>res.destroy()).pipe(res);
  } catch {res.writeHead(404).end();}
}
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(value));}
function localServer(handler){
  const srv=http.createServer((req,res)=>{
    const host=req.headers.host;
    if(host!==srv.expectedHost && !(srv.isIngress && (virtualHosts.has(host)||gameHosts.has(host)))){res.writeHead(421).end();return;}
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    Promise.resolve(handler(req,res)).catch(()=>{if(!res.headersSent)res.writeHead(502);res.end();});
  });
  srv.maxConnections=64;srv.headersTimeout=10000;srv.requestTimeout=30000;
  return srv;
}
function listen(srv,num,host){
  return new Promise((resolve,reject)=>{
    srv.once('error',reject);
    srv.listen(num,'127.0.0.1',()=>{srv.expectedHost=host+':'+srv.address().port;resolve('http://'+srv.expectedHost);});
  });
}
const catalog=JSON.parse(readFileSync(path.join(root,'public/catalog.json')));
const clientCatalog=catalog.map(game=>privateIngress?{...game,playerUrl:'http://g-'+game.id+'.novix.localhost:'+contentPort+game.url}:game);
const catalogBytes=Buffer.from(JSON.stringify(clientCatalog));
const catalogGzip=gzipSync(catalogBytes);
const catalogTag='W/"'+createHash('sha256').update(catalogBytes).digest('base64url')+'"';
function serveCatalog(req,res){
  res.setHeader('Vary','Accept-Encoding');
  res.setHeader('Cache-Control','public, max-age=0, must-revalidate');
  res.setHeader('ETag',catalogTag);
  if(req.headers['if-none-match']===catalogTag)return res.writeHead(304).end();
  const gzip=/(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding']||'');
  const bytes=gzip?catalogGzip:catalogBytes;
  if(gzip)res.setHeader('Content-Encoding','gzip');
  res.writeHead(200,{'Content-Type':'application/json','Content-Length':bytes.length});
  res.end(req.method==='HEAD'?undefined:bytes);
}
const gameEntries=new Map(catalog.map(game=>[game.url,game]));
const gameHosts=new Map(catalog.map(game=>['g-'+game.id+'.novix.localhost:'+contentPort,game]));
const hostedGames=new Set(['upload-0','upload-112','upload-114']);
function serveGame(req,res,game){
  if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end();
  const pathname=new URL(req.url,shell).pathname;
  res.setHeader('Content-Security-Policy','frame-ancestors '+shell);
  if(hostedGames.has(game.id)){
    const folder='games/hosted/'+game.id;
    if(pathname===game.url)return serveFile(req,res,folder,'index.html');
    if(pathname.startsWith('/assets/'))return serveFile(req,res,folder,pathname.slice(8));
  }
  if(pathname!==game.url)return res.writeHead(404).end();
  res.setHeader('Content-Type','text/html');
  return serveFile(req,res,'games',game.url);
}
const players=new Map();
// Bind on first launch. Stable ports keep each game's storage separate on Safari and Chromium.
function playerOrigin(game){
  if(privateIngress)return 'http://g-'+game.id+'.novix.localhost:'+contentPort;
  const existing=players.get(game.id);
  if(existing){existing.touch();return existing.origin;}
  if(players.size>=32)throw Error('Too many open game players');
  const port=20000+Number(game.id.replace('upload-',''));
  let timer;
  const touch=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>server.close(),60*60*1000).unref();
  };
  const server=localServer((req,res)=>{
    touch();
    return serveGame(req,res,game);
  });
  const cleanup=()=>{clearTimeout(timer);players.delete(game.id);};
  server.once('close',cleanup);
  const origin=listen(server,port,'localhost').catch(error=>{cleanup();throw error;});
  players.set(game.id,{origin,touch});
  touch();
  return origin;
}
const gameServer=localServer(async(req,res)=>{
  const assigned=privateIngress&&gameHosts.get(req.headers.host);
  if(assigned)return serveGame(req,res,assigned);
  const target=virtualHosts.get(req.headers.host);
  if(target)return target.emit('request',req,res);
  if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end();
  const game=gameEntries.get(new URL(req.url,shell).pathname);
  if(!game)return res.writeHead(404).end();
  try{
    const origin=await playerOrigin(game);
    res.writeHead(302,{Location:origin+game.url,'Cache-Control':'no-store'}).end();
  }catch{res.writeHead(503).end('Game player unavailable. Close unused players and try again.');}
});
gameServer.isIngress=privateIngress;
gameServer.on('upgrade',(req,socket,head)=>{
  const target=virtualHosts.get(req.headers.host);
  if(!target?.emit('upgrade',req,socket,head))socket.destroy();
});
await listen(gameServer,contentPort,'localhost');
const safeAssets=/^\/(?:index\.html|bridge\.(?:css|js)|[a-z-]+\.mjs|route-recovery\.js|(?:scramjet|controller)\/[a-zA-Z0-9_.-]+)$/;
const worker=readFileSync(path.join(root,'runtime/bridge/sw.js'),'utf8');
// Only bundled engine bytes are shared. Never cache broker responses or route configuration.
const bundles=new Map();
for(const name of ['/scramjet/scramjet.js','/scramjet/scramjet.wasm','/controller/controller.api.js',
 '/controller/controller.inject.js','/controller/controller.sw.js','/bridge.js','/fixture-transport.mjs',
 '/route-recovery.js','/worker-startup.mjs','/link-navigation.mjs','/load-watchdog.mjs',
 '/page-lifecycle.mjs','/page-evidence.mjs','/active-context.mjs','/selection-evidence.mjs']){
  const raw=readFileSync(path.join(root,'runtime/bridge',name));
  bundles.set(name,{raw,gzip:gzipSync(raw)});
}
const reserveRoute=createAdmission(256,8);
const reserveRequest=createAdmission(160,24);
async function allocate(destination,owner,language,previousCap,userAgent){
  const upstream=upstreamOrigin(destination);
  const releaseSlot=reserveRoute(owner);
  if(!releaseSlot)return null;
  const space=randomUUID(),cap=randomBytes(32).toString('hex'),cancel=new AbortController();
  let route,lease,assetServer,assetOrigin,classic,active=0;
  const srv=localServer(async(req,res)=>{
    if(!route||!lease?.check()||!registry.authorize(space,route.id))return res.writeHead(410).end();
    const url=new URL(req.url,route.origin);
    res.setHeader('Content-Security-Policy',"frame-ancestors 'self' "+shell);
    if(url.pathname==='/isolated-ws-ticket'){
      if(req.method!=='POST'||req.headers.origin!==route.origin||req.headers['x-poxey-route-capability']!==cap)return res.writeHead(403).end();
      let protocols;try{protocols=JSON.parse(req.headers['x-poxey-websocket-protocols']||'[]');}catch{return res.writeHead(400).end();}
      const token=sockets.issue({route,signal:cancel.signal,url:req.headers['x-poxey-websocket-url'],protocols});
      return token?json(res,200,{token}):res.writeHead(403).end();
    }
    if(classic&&url.pathname==='/classic-ticket'){
      if(req.method!=='POST'||req.headers.origin!==route.origin||req.headers['x-poxey-route-capability']!==cap)return res.writeHead(403).end();
      const token=classic.issue(req.headers['x-novix-script'],req.headers['x-novix-prefix']);
      return token?json(res,200,{location:assetOrigin+'/'+token}):res.writeHead(403).end();
    }
    if(url.pathname==='/document-cookies'){
      if(req.method!=='POST'||req.headers.origin!==route.origin||req.headers['x-poxey-route-capability']!==cap)return res.writeHead(403).end();
      const release=active<12&&reserveRequest(owner);
      if(!release)return res.writeHead(429).end();
      active++;
      try{
        const chunks=[];let bytes=0;
        for await(const chunk of req){bytes+=chunk.length;if(bytes>16384)return res.writeHead(413).end();chunks.push(chunk);}
        const {url:documentURL,values}=JSON.parse(Buffer.concat(chunks).toString());
        if(typeof documentURL!=='string'||documentURL.length>4096||values!==undefined&&(!Array.isArray(values)||values.length>16||values.some(v=>typeof v!=='string'||Buffer.byteLength(v)>4096)))return res.writeHead(400).end();
        return json(res,200,broker.syncDocumentCookies(route,documentURL,values));
      }catch{return res.writeHead(400).end();}
      finally{active--;release();}
    }
    if(url.pathname==='/isolated-http'){
      if(req.headers['x-poxey-route-capability']!==cap)return res.writeHead(403).end();
      const releaseRequest=active<12&&reserveRequest(owner);
      if(!releaseRequest)return res.writeHead(429,{'Retry-After':'1','Cache-Control':'no-store'}).end();
      active++;
      try {await serveBrokerHTTP(req,res,{broker,route,language,userAgent,workspaceSignal:cancel.signal,headerDestination:true,allowConvertedRedirect:true,publicCORS:true,authorize:request=>authorizeLocalForm(route,request,routes.get(cap)?.committed)});}
      finally {active--;releaseRequest();}
      return;
    }
    if(req.method!=='GET')return res.writeHead(405).end();
    if(url.pathname==='/isolation-config.js'){
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Content-Type','text/javascript');return res.end('export default '+JSON.stringify({uiOrigin:shell,upstream,broker:true,isolated:true,classicTargets:classic?.targets,hasCookieState:broker.hasCookieState(route)}));
    }
    if(url.pathname==='/sw.js'&&url.search==='?scope=pages'){
      res.setHeader('Service-Worker-Allowed','/~/sj/');res.setHeader('Content-Type','text/javascript');
      return res.end('self.POXEY_ISOLATED_SHELL='+JSON.stringify(shell)+';self.NOVIX_ASSET_ORIGIN='+JSON.stringify(assetOrigin||'')+';\n'+worker);
    }
    const name=url.pathname==='/'?'/index.html':url.pathname;
    const bundle=bundles.get(name);
    if(bundle){
      const compressed=/(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding']||'');
      const bytes=compressed?bundle.gzip:bundle.raw;
      res.writeHead(200,{'Content-Type':types[name.split('.').pop()],'Content-Length':bytes.length,
        'Cache-Control':'private, max-age=300','Vary':'Accept-Encoding',...(compressed?{'Content-Encoding':'gzip'}:{})});
      return res.end(bytes);
    }
    if(safeAssets.test(name))return serveFile(req,res,'runtime/bridge',name);
    res.writeHead(404).end();
  });
  try {
    const origin=privateIngress?registerContent(srv,'r-'+space):await listen(srv,0,'localhost');
    route=registry.allocate(space,destination,{fixtureOrigin:origin});
    if(classicPairs.some(([page])=>page===route.upstream)){
      const {classicSession}=await import('./runtime/isolation/local-classic.mjs');
      classic=classicSession({route,alive:()=>lease?.check()&&registry.authorize(space,route.id)===route,signal:cancel.signal,pairs:classicPairs,reserve:()=>reserveRequest(owner)});
      assetServer=localServer(classic.serve);
      assetOrigin=await listen(assetServer,0,'localhost');
    }
    srv.on('upgrade',(req,socket,head)=>{
      if(req.headers.host!==srv.expectedHost||!lease?.check()||!registry.authorize(space,route.id))return socket.destroy();
      sockets.upgrade(req,socket,head,route);
    });
    function close(){
      cancel.abort();assetServer?.close();assetServer?.closeAllConnections();sockets.prune();registry.revokeWorkspace(space);broker.releaseWorkspace(space);
      releaseSlot();routes.delete(cap);virtualHosts.delete(srv.expectedHost);if(srv.listening){srv.close();srv.closeAllConnections();}
    }
    lease=createRouteLease({onExpire:close,hardDeadline:route.expires});
    const previous=routes.get(previousCap);
    if(previous?.owner===owner&&previous.lease.check()){
      broker.moveCookies(previous.route,route);
      previous.lease.close();
    }
    routes.set(cap,{lease,owner,route});return {origin,cap};
  }catch(e){releaseSlot();virtualHosts.delete(srv.expectedHost);if(srv.listening)srv.close();throw e;}
}
const ui=localServer(async(req,res)=>{
  if(req.method==='GET'&&req.url==='/opaque-response')return res.writeHead(204,{'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'cross-origin'}).end();
  const url=new URL(req.url,shell);
  res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  if(req.method==='POST'){
    if(req.headers.origin!==shell||req.headers['x-novix-shell']!=='1')return res.writeHead(403).end();
    if(url.pathname==='/route'){
      const owner=req.headers['x-novix-session'];
      if(!/^[a-f0-9-]{36}$/.test(owner||''))return json(res,400,{error:'Reload Novix to start a session.'});
      const language=req.headers['accept-language'];
      try{
        const result=await allocate(req.headers['x-destination'],owner,language,req.headers['x-novix-previous'],req.headers['user-agent']);
        return result?json(res,200,result):json(res,429,{error:'Browsing capacity reached. Close an unused tab or try again shortly.'});
      }catch{return json(res,403,{error:'Destination unavailable.'});}
    }
    if(url.pathname==='/committed'){
      const entry=routes.get(req.headers['x-route']);
      if(!entry||!entry.lease.check())return res.writeHead(410).end();
      entry.committed=true;return res.writeHead(204).end();
    }
    if(url.pathname==='/release'){routes.get(req.headers['x-route'])?.lease.close();return res.writeHead(204).end();}
    if(url.pathname==='/heartbeat'){const alive=routes.get(req.headers['x-route'])?.lease.renew();return res.writeHead(alive?204:410,{'Cache-Control':'no-store'}).end();}
    return res.writeHead(404).end();
  }
  if(!['HEAD','GET'].includes(req.method))return res.writeHead(405).end();
  if(url.pathname==='/reference')return serveFile(req,res,'reference','Novix_Browser_UI.html');
  if(url.pathname==='/preview-config.json')return json(res,200,{gameOrigin:'http://localhost:'+contentPort});
  if(url.pathname==='/catalog.json')return serveCatalog(req,res);
  serveFile(req,res,'public',url.pathname==='/'?'index.html':url.pathname);
});
await listen(ui,port,'127.0.0.1');
console.log('Novix local preview '+shell);
