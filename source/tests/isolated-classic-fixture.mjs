import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createOriginRegistry} from '../runtime/isolation/origin-registry.mjs';
import {createUpstreamHTTP} from '../runtime/isolation/upstream-http.mjs';

globalThis.self=globalThis;
const {setWasm,rewriteJsInner,defaultConfig}=await import('../runtime/bridge/scramjet/scramjet.mjs');
setWasm(readFileSync(new URL('../runtime/bridge/scramjet/scramjet.wasm',import.meta.url)));
const registry=createOriginRegistry();
const workspace=randomUUID(),ticket=randomUUID();
const cdn=new URL('https://cdn.example'),site=new URL('https://page.example');
let route;


async function listen(handler){
 const server=http.createServer(handler);
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 return {server,origin:'http://127.0.0.1:'+server.address().port};
}
const source=await listen((req,res)=>{
 res.setHeader('Content-Type','text/javascript');
 if(req.url==='/restricted')res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 assert.equal(req.headers.cookie,undefined);
 res.end('document.body.dataset.marker="ran";function fixtureLocation(){return location.href}');
});
const broker=createUpstreamHTTP({registry,resolve:async name=>{
 assert.equal(name,cdn.hostname);return '93.184.215.14';
},dial:(_,options,cb)=>http.request(source.origin+options.path,{headers:options.headers},cb)});
const paths=new Set(['/allowed','/restricted']);
let forwarded=0;
const asset=await listen(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 if(req.headers.host!==asset.origin.slice(7)||req.method!=='GET'||(!req.url.startsWith('/'+ticket+'/')||!paths.has(req.url.slice(ticket.length+1)))||
    req.headers.referer!==page.origin+'/'||!registry.authorize(workspace,route.id)||
    req.headers['sec-fetch-dest']!=='script'||req.headers['sec-fetch-mode']!=='no-cors'){
  res.writeHead(403).end();return;
 }
 // Fixed, in-process fixture destination. No caller-supplied authority or credentials.
 try{
  const url=cdn.origin+req.url.slice(ticket.length+1);
  const result=await broker.request({workspace,routeID:route.id,url,cookieContext:'omit'});
  const headers=new Headers(result.headers);
  if(result.status!==200||result.redirect||headers.get('content-type')!=='text/javascript'||
     headers.has('cross-origin-resource-policy')||headers.has('content-security-policy')){
   result.body.destroy();res.writeHead(403).end();return;
  }
  const chunks=[];let size=0;
  for await(const chunk of result.body){
   size+=chunk.length;if(size>65536)throw Error('Fixture exceeded limit');
   chunks.push(chunk);
  }
  const context={config:defaultConfig,prefix:new URL('/~/sj/'+workspace+'/',page.origin),interface:{codecEncode:encodeURIComponent}};
  const rewritten=rewriteJsInner(Buffer.concat(chunks).toString(),url,context,{origin:site,base:site});
  assert.equal(rewritten.errors.length,0);
  assert.ok(rewritten.js.includes(defaultConfig.globals.wrapfn+'(location)'));
  forwarded++;
  res.writeHead(200,{'Content-Type':'text/javascript'});
  res.end(rewritten.js);
 }catch{res.destroy();}
});
const page=await listen((req,res)=>{
 res.setHeader('Content-Type','text/html');
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'nonce-fixture' "+asset.origin+"; connect-src "+asset.origin);
 res.end(`<body><script nonce="fixture">
 (async()=>{
 const origin=${JSON.stringify(asset.origin+'/'+ticket)},checks={};
 async function load(path,type){
  delete document.body.dataset.marker;
  const script=document.createElement('script');script.src=origin+path;
  if(type)script.type=type;
  await new Promise(done=>{script.onload=script.onerror=done;document.body.append(script)});
  return document.body.dataset.marker==='ran';
 }
 checks.classic=await load('/allowed');
 checks.restricted=await load('/restricted');
 checks.module=await load('/allowed','module');
 try{await fetch(origin+'/allowed');checks.readable=true}catch{checks.readable=false}
 const opaque=await fetch(origin+'/allowed',{mode:'no-cors'});
 checks.opaque=opaque.type==='opaque'&&opaque.status===0&&(await opaque.text())==='';
 window.results=checks;
 })()</script></body>`);
});
try{
 route=registry.allocate(workspace,cdn.href,{fixtureOrigin:asset.origin});
 const proc=spawn(process.env.NOVIX_WEBKIT_RUNNER,[page.origin,'JSON.stringify(window.results)'],{stdio:['ignore','pipe','pipe']});
 let output='';for(const stream of [proc.stdout,proc.stderr])stream.on('data',data=>output+=data);
 assert.equal((await once(proc,'exit'))[0],0);
 const match=output.match(/\{"classic":.*?\}/);assert.ok(match,output);
 const actual=JSON.parse(match[0]);assert.deepEqual(actual,{classic:true,restricted:false,module:false,readable:false,opaque:true});
 assert.equal(forwarded,1);
 const scriptHeaders={'Sec-Fetch-Dest':'script','Sec-Fetch-Mode':'no-cors',Referer:page.origin+'/'};
 const grantURL=asset.origin+'/'+ticket+'/allowed';
 assert.equal((await fetch(grantURL,{headers:{...scriptHeaders,Referer:source.origin+'/'}})).status,403);
 registry.revokeWorkspace(workspace);broker.releaseWorkspace(workspace);
 assert.equal((await fetch(grantURL,{headers:scriptHeaders})).status,403);
 assert.equal(forwarded,1);
 console.log(actual,'script bodies delivered:',forwarded);
}finally{for(const x of [page,asset,source])x.server.close();}
