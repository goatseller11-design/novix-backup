import http from 'node:http';
import {distinctSites} from './runtime/isolation/sites.mjs';
import {createShellSessions} from './runtime/isolation/shell-session.mjs';
import {gzipSync} from 'node:zlib';
import {createAdmission} from './runtime/isolation/admission.mjs';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createReadStream,readFileSync,statSync,realpathSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createOriginRegistry,upstreamOrigin} from './runtime/isolation/origin-registry.mjs';
import {createRouteLease} from './runtime/isolation/route-lease.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
import {serveEngine,openRelay,servePublicTransport,transportPath,wasmPath} from "./engine/adapter.mjs";
import {publicDestination} from "./engine/browsing-policy.mjs";
const port=Number(process.env.NOVIX_SHELL_PORT||18976), shell=process.env.NOVIX_HTTPS_SHELL||'http://127.0.0.1:'+port;
const contentPort=Number(process.env.NOVIX_CONTENT_PORT||18977);
const hosted=Boolean(process.env.NOVIX_HTTPS_SHELL);
const base=process.env.NOVIX_CONTENT_DOMAIN;
const shellHost=new URL(shell).hostname;
if(hosted && (new URL(shell).protocol!=='https:'||new URL(shell).origin!==shell||
 !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(base||'')||
 !distinctSites(shellHost,base)))throw Error('Configure distinct HTTPS shell and content namespace');
const privateIngress=hosted||process.env.NOVIX_PRIVATE_INGRESS==='1';
const publicPort=hosted?new URL(shell).port:'';
const contentHost=label=>label+'.'+(hosted?base+(publicPort?':'+publicPort:''):'novix.localhost:'+contentPort);
const contentOrigin=label=>(hosted?'https://':'http://')+contentHost(label);
const transportHost=contentHost('assets');
const transportURL=privateIngress ? contentOrigin('assets')+transportPath : null;
const wasmURL=privateIngress ? contentOrigin('assets')+wasmPath : null;
const virtualHosts=new Map();
// One private ingress dispatches exact authorities to isolated handlers. Never
// use the shell as a fallback for an expired or unknown content authority.
function registerContent(server,label){
  const authority=contentHost(label);
  if(virtualHosts.has(authority))throw Error('Content origin already allocated');
  server.expectedHost=authority;
  virtualHosts.set(authority,server);
  return contentOrigin(label);
}
const registry=createOriginRegistry(hosted?{contentBase:base,publicPort}:{});
const routes=new Map();
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json',wasm:'application/wasm',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',svg:'image/svg+xml',ogg:'audio/ogg',mp3:'audio/mpeg',webp:'image/webp',woff2:'font/woff2',woff:'font/woff',ttf:'font/ttf',atlas:'text/plain',eot:'application/vnd.ms-fontobject',gif:'image/gif',ico:'image/x-icon'};
function serveFile(req,res,folder,name){
  try {
    const base=path.join(root,folder), file=realpathSync(path.join(base,decodeURIComponent(name)));
    if(!file.startsWith(base+path.sep))throw Error();
    const payload=file, stat=statSync(file);
    if(!stat.isFile())throw Error();
    res.setHeader('Content-Length',stat.size);
    if(!res.hasHeader('Content-Type'))res.setHeader('Content-Type',types[file.split('.').pop()]||'application/octet-stream');
    if(req.method==='HEAD')return res.end();
    createReadStream(payload).on('error',()=>res.destroy()).pipe(res);
  } catch {res.writeHead(404).end();}
}
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(value));}
function localServer(handler, maxConnections = 64){
  const srv=http.createServer((req,res)=>{
    const host=req.headers.host;
    if(host!==srv.expectedHost && !(srv.isIngress && (virtualHosts.has(host)||host===transportHost))){res.writeHead(421).end();return;}
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    Promise.resolve(handler(req,res)).catch(()=>{if(!res.headersSent)res.writeHead(502);res.end();});
  });
  srv.maxConnections=maxConnections;srv.headersTimeout=10000;srv.requestTimeout=30000;
  return srv;
}
function listen(srv,num,host){
  return new Promise((resolve,reject)=>{
    srv.once('error',reject);
    srv.listen(num,'127.0.0.1',()=>{srv.expectedHost=host+':'+srv.address().port;resolve('http://'+srv.expectedHost);});
  });
}
// The consent value identifies a policy revision, never a person. Changing
// this revision requires a new affirmative choice, including from returning browsers.
const revision='2026-12-19';
const agreementName=hosted?'__Host-novix_terms':'novix_terms_'+port;
const agreementCookie=agreementName+'='+revision;
const accepted=req=>(req.headers.cookie||'').split(';').some(part=>part.trim()===agreementCookie);
const information=readFileSync(path.join(root,'public/novix-information.html'),'utf8');
function pageAsset(file) {
  let html=readFileSync(path.join(root,'public',file),'utf8').replace('<!--NOVIX-INFO-->',information);
  if(file==='welcome.html')html=html.replace('id="nv-accept"','id="nv-accept" data-version="'+revision+'"');
  if(hosted)html=html.replace('>Local preview</span>','>Free access</span>');
  const raw=Buffer.from(html);
  return {type:'text/html; charset=utf-8',raw,tag:null,gzip:gzipSync(raw)};
}
const entry=pageAsset('welcome.html');
const home=pageAsset('index.html');
// Prepare public shell assets once. Session HTML remains uncached.
const shellAssets=new Map([
  ['/novix-access.js','text/javascript; charset=utf-8'],
  ['/novix-access.css','text/css; charset=utf-8'],
  ['/inter-latin.woff2','font/woff2'],
  ['/inter-license.txt','text/plain; charset=utf-8'],
  ['/novix.css','text/css; charset=utf-8'],
  ['/novix.js','text/javascript; charset=utf-8'],
  ['/novix-home.css','text/css; charset=utf-8'],
  ['/wallpaper.jpeg','image/jpeg']
].map(([url,type])=>{
  const raw=readFileSync(path.join(root,'public',url.slice(1)));
  const tag='W/"'+createHash('sha256').update(raw).digest('base64url')+'"';
  return [url,{type,raw,tag,gzip:/^(image|font)\//.test(type)?null:gzipSync(raw)}];
}));
// Bind the shell's existing inline code to the exact shipped HTML. The isolated
// content listener serves its own policy because it renders third-party pages.
const shellHtml=home.raw.toString('utf8').replace(/\r\n?/g,'\n');
const scriptHashes=matches=>[...new Set(Array.from(matches,match=>
  "'sha256-"+createHash('sha256').update(match[1]).digest('base64')+"'"
))].join(' ');
const scriptBlocks=scriptHashes(shellHtml.matchAll(/<script>([\s\S]*?)<\/script>/gi));
const eventHandlers=scriptHashes(shellHtml.matchAll(/\son(?:click|change|input|submit|error)="([^"]*)"/gi));
const allowedFrames=hosted?'https://*.'+base+(publicPort?':'+publicPort:''):
  'http://localhost:* http://*.novix.localhost:'+contentPort;
const shellPolicy=[
  "default-src 'none'",
  "script-src 'self' "+scriptBlocks,
  "script-src-attr 'unsafe-hashes' "+eventHandlers,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self' "+shell.replace(/^http/,'ws'),
  'frame-src '+allowedFrames,
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'"
].join('; ');
function serveShellAsset(req,res,asset) {
  const accept=req.headers['accept-encoding']||'';
  if(asset.tag){
    res.setHeader('ETag',asset.tag);
    res.setHeader('Cache-Control','public, max-age=0, must-revalidate');
    if(asset.gzip)res.setHeader('Vary','Accept-Encoding');
    if((req.headers['if-none-match']||'').split(',').some(tag=>tag.trim()===asset.tag))
      return res.writeHead(304).end();
  }else res.setHeader('Cache-Control','no-store');
  const gzip=asset.gzip && accept.split(',').some(value=>{
    const match=/^gzip(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(value.trim());
    return match && Number(match[1]??1)>0;
  });
  const body=gzip?asset.gzip:asset.raw;
  if(asset.gzip)res.setHeader('Vary','Accept-Encoding');
  res.setHeader('Content-Type',asset.type);
  res.setHeader('Content-Length',body.length);
  if(gzip)res.setHeader('Content-Encoding','gzip');
  return res.end(req.method==='HEAD'?undefined:body);
}
const gameServer=localServer(async(req,res)=>{
  if(privateIngress && req.headers.host===transportHost)return servePublicTransport(req,res);
  const target=virtualHosts.get(req.headers.host);
  if(target)return target.emit('request',req,res);
  return res.writeHead(404).end();
},privateIngress?160:64);
gameServer.isIngress=privateIngress;
gameServer.on('upgrade',(req,socket,head)=>{
  const target=virtualHosts.get(req.headers.host);
  if(!target?.emit('upgrade',req,socket,head))socket.destroy();
});
await listen(gameServer,contentPort,'localhost');
const reserveRoute=createAdmission(256,8);
const reserveRelay=createAdmission(128,8);
async function allocate(destination,owner,language,previousCap){
 const upstream=upstreamOrigin(destination);
 const originalMediaPath=/(?:^|\.)(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(new URL(upstream).hostname);
 if(!upstream.startsWith('https://')||!publicDestination(new URL(upstream).hostname)||new URL(upstream).port)throw Error('Unauthorized destination');
 const release=reserveRoute(owner);
 if(!release)return null;
 const cap=randomBytes(32).toString('hex'),space=randomUUID(), peers=new Set();
 let lease,route;
 const srv=localServer((req,res)=>{
   if(!lease?.check())return res.writeHead(410).end();
   res.setHeader('Content-Security-Policy',"frame-ancestors 'self' "+shell);
   return serveEngine(req,res,transportURL,originalMediaPath?null:wasmURL);
 });
 try{
   if(hosted){
     route=registry.allocate(space,destination);
     srv.expectedHost=route.authority;virtualHosts.set(route.authority,srv);
   }
   const origin=hosted?route.origin:privateIngress?registerContent(srv,'r-'+space):await listen(srv,0,'localhost');
   if(!hosted)route=registry.allocate(space,destination,{fixtureOrigin:origin});
   const close=()=>{
     for(const peer of peers)peer.destroy();
     virtualHosts.delete(srv.expectedHost);registry.revokeWorkspace(space);routes.delete(cap);release();
     if(srv.listening){srv.close();srv.closeAllConnections();}
   };
   lease=createRouteLease({onExpire:close,hardDeadline:route.expires});
   srv.on('upgrade',(req,socket,head)=>{
     const protocols=(req.headers['sec-websocket-protocol']||'').split(',').map(value=>value.trim());
     const authorized=protocols.length===2 && protocols[0]==='novix-wisp-v1' && protocols[1]==='grant.'+cap;
     if(!lease.check() || !authorized || req.headers.host!==srv.expectedHost || req.headers.origin!==origin ||
        req.url!=='/wisp/' || req.headers.upgrade?.toLowerCase()!=='websocket')return socket.destroy();
     const done=reserveRelay(owner);if(!done)return socket.destroy();
     peers.add(socket);socket.once('close',()=>{peers.delete(socket);done();});
     socket.on('error',()=>socket.destroy());
     try{openRelay(req,socket,head);}catch{socket.destroy();}
   });
   routes.set(cap,{lease,owner,route});
   const prior=routes.get(previousCap);if(prior?.owner===owner)prior.lease.close();
   return {origin,cap,relayProtocol:'novix-wisp-v1'};
 }catch(error){release();virtualHosts.delete(srv.expectedHost);registry.revokeWorkspace(space);if(srv.listening)srv.close();throw error;}
}
const sessions=createShellSessions(shell);
const ui=localServer(async(req,res)=>{
  if(req.method==='GET'&&req.url==='/opaque-response')return res.writeHead(204,{'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'cross-origin'}).end();
  const url=new URL(req.url,shell);
  res.setHeader('Content-Security-Policy',shellPolicy);
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('X-Frame-Options','DENY');
  if(hosted) res.setHeader('Strict-Transport-Security','max-age=31536000');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');
  if(url.pathname==='/agreement'){
    res.setHeader('Cache-Control','no-store');
    if(req.method==='GET')return res.writeHead(accepted(req)?204:403).end();
    if(req.method!=='POST'||req.headers.origin!==shell||req.headers['x-novix-agreement']!==revision)
      return res.writeHead(403).end();
    res.setHeader('Set-Cookie',agreementCookie+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=34560000'+(hosted?'; Secure':''));
    return res.writeHead(204).end();
  }
  if(req.method==='POST'&&!accepted(req))
    return json(res,403,{error:'Open Novix to review the terms first.'});
if(req.method==='POST'){
    if(req.headers.origin!==shell||req.headers['x-novix-shell']!=='1')return res.writeHead(403).end();
    const owner=sessions.owner(req.headers.cookie);
    if(!owner)return json(res,403,{error:'Reload Novix to start a session.'});
    if(url.pathname==='/route'){
      const language=req.headers['accept-language'];
      try{
        const result=await allocate(req.headers['x-destination'],owner,language,req.headers['x-novix-previous'],req.headers['user-agent']);
        return result?json(res,200,result):json(res,429,{error:'Browsing capacity reached. Close an unused tab or try again shortly.'});
      }catch{return json(res,403,{error:'Destination unavailable.'});}
    }
    const entry=routes.get(req.headers['x-route']);
    if(entry && entry.owner!==owner)return res.writeHead(403).end();
    if(url.pathname==='/committed'){
      if(!entry||!entry.lease.check())return res.writeHead(410).end();
      entry.committed=true;return res.writeHead(204).end();
    }
    if(url.pathname==='/release'){routes.get(req.headers['x-route'])?.lease.close();return res.writeHead(204).end();}
    if(url.pathname==='/heartbeat'){const alive=routes.get(req.headers['x-route'])?.lease.renew();return res.writeHead(alive?204:410,{'Cache-Control':'no-store'}).end();}
    return res.writeHead(404).end();
  }
  if(!['HEAD','GET'].includes(req.method))return res.writeHead(405).end();
  if(['/', '/index.html'].includes(url.pathname)){
    if(!accepted(req))return serveShellAsset(req,res,entry);
    if(req.method==='GET'&&!sessions.owner(req.headers.cookie))res.setHeader('Set-Cookie',sessions.issue());
    return serveShellAsset(req,res,home);
  }
  const shellAsset=shellAssets.get(url.pathname);
  if(shellAsset)return serveShellAsset(req,res,shellAsset);
  return res.writeHead(404).end();
},128);
await listen(ui,port,'127.0.0.1');
if(hosted)ui.expectedHost=new URL(shell).host;
console.log('Novix local preview '+shell);
