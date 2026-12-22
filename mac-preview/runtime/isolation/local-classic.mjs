// Local opt-in. Only operator-approved page origin / exact HTTPS script pairs are eligible.
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {upstreamOrigin} from './origin-registry.mjs';
import {createUpstreamHTTP} from './upstream-http.mjs';

let engine;
async function getEngine(){
 if(!engine){
  globalThis.self??=globalThis;
  engine=import('../bridge/scramjet/scramjet.mjs').then(m=>{
   m.setWasm(readFileSync(new URL('../bridge/scramjet/scramjet.wasm',import.meta.url)));return m;
  });
 }
 return engine;
}

export function classicSession({route,alive,signal,pairs,reserve}){
 const grants=new Map();
 const targets=pairs.filter(([origin])=>origin===route.upstream).map(([,url])=>url);
 signal.addEventListener('abort',()=>grants.clear(),{once:true});
 function issue(url,prefix){
  for(const [k,g] of grants)if(g.until<=Date.now())grants.delete(k);
  if(!alive()||!targets.includes(url)||!/^\/~\/sj\/[\w-]{1,64}\/[\w-]{1,64}\/$/.test(prefix)||grants.size>=16)return null;
  const token=randomBytes(32).toString('hex');grants.set(token,{url,prefix,until:Date.now()+10000});return token;
 }
 async function serve(req,res){
  const deny=()=>res.writeHead(403,{'Cache-Control':'no-store'}).end();
  const token=req.url.slice(1),grant=grants.get(token);
  if(!alive()||!grant||grant.until<=Date.now()||req.method!=='GET'||req.headers['sec-fetch-mode']!=='no-cors'||
    req.headers['sec-fetch-dest']!=='script'||!req.headers.referer?.startsWith(route.origin+'/'))return deny();
  grants.delete(token);
  const release=reserve();if(!release)return deny();
  let body;
  try{
   // Separate cookie-free broker uses the same public-address validation and pinned TLS dial.
   const source={...route,upstream:upstreamOrigin(grant.url)};
   const isolated=createUpstreamHTTP({registry:{authorize:(w,id)=>alive()&&w===source.workspace&&id===source.id?source:null}});
   try{
    const response=await isolated.request({workspace:source.workspace,routeID:source.id,url:grant.url,cookieContext:'omit',signal});
    body=response.body;
    const h=body.headers;
    if(response.status!==200||response.redirect||!['application/javascript','text/javascript'].includes((h['content-type']||'').split(';')[0])||
       h['cross-origin-resource-policy']&&h['cross-origin-resource-policy']!=='cross-origin'||h['content-security-policy']||h['content-security-policy-report-only']||
       h['content-disposition']||h['content-encoding']&&!['identity','gzip'].includes(h['content-encoding']))return deny();
    let size=0;const chunks=[];
    for await(const chunk of body){size+=chunk.length;if(size>524288)return deny();chunks.push(chunk);}
    const bytes=Buffer.concat(chunks);const js=h['content-encoding']==='gzip'?gunzipSync(bytes,{maxOutputLength:524288}):bytes;
    const m=await getEngine(),site=new URL(route.upstream);
    const rewritten=m.rewriteJsInner(new TextDecoder('utf-8',{fatal:true}).decode(js),grant.url,
     {config:m.defaultConfig,prefix:new URL(grant.prefix,route.origin),interface:{codecEncode:encodeURIComponent}},
     {origin:site,base:site});
    if(!alive()||rewritten.errors.length)return deny();
    res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(rewritten.js);
   }finally{body?.destroy();isolated.releaseWorkspace(route.workspace);}
  }catch{if(!res.headersSent)deny();}finally{release();}
 }
 return {issue,serve,targets};
}
