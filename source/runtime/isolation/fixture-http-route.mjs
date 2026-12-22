import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';

// Session-local, bounded cache for credential-free, CORS-approved public assets.
const assetsByRoute=new WeakMap();
function publicAssetTTL(response){
 const h=response.body.headers, cc=(h['cache-control']||'').toLowerCase();
 if(response.status!==200||h['set-cookie']||h['set-cookie2']||h['content-range']||!cc.split(',').some(v=>v.trim()==='public')||/private|no-store|no-cache/.test(cc))return 0;
 if(!/^(?:image\/|font\/|text\/(?:css|javascript)|application\/(?:javascript|wasm))/.test(h['content-type']||''))return 0;
 if((h.vary||'').split(',').some(v=>v.trim()&&!['origin','accept','accept-language','accept-encoding','user-agent'].includes(v.trim().toLowerCase())))return 0;
 const age=Number(h.age||0), max=Number(cc.match(/(?:^|,)\s*max-age=(\d+)(?:\s*,|$)/)?.[1]||0);
 return Math.min(300,Math.max(0,max-age))*1000;
}

// Local opt-in diagnostics: fixed categories only, never URLs, headers or user data.
const lastDiagnostic = new Map();
export function proxyDiagnostic(category) {
 if(process.env.NOVIX_DIAGNOSTICS !== '1')return;
 const now=Date.now();
 if(now-(lastDiagnostic.get(category)??0)<5000)return;
 lastDiagnostic.set(category,now);
 console.warn('[Novix diagnostic] '+category);
}
export function classifyBrokerFailure(error) {
 const categories=new Map([
 ['Upstream request denied','request-policy'],['Cross-origin response denied','cross-origin-response-policy'],
 ['Upstream request body denied','request-body-policy'],['Cross-site request body denied','request-body-policy'],
 ['Upstream connection denied','destination-policy'],['Destination denied','destination-policy'],
 ['Private destination denied','destination-policy'],['Expired route','expired-route']]);
 if(categories.has(error?.message))return categories.get(error.message);
 if(error?.name==='TimeoutError'||error?.code==='ETIMEDOUT')return 'timeout';
 if(error?.name==='AbortError'||error?.code==='ABORT_ERR')return 'aborted';
 if(error?.code==='HPE_HEADER_OVERFLOW')return 'upstream-header-overflow';
 if(['ENOTFOUND','EAI_AGAIN'].includes(error?.code))return 'dns-failure';
 if(['ECONNRESET','ECONNREFUSED','EPIPE','ENETUNREACH','EHOSTUNREACH'].includes(error?.code))return 'connection-failure';
 if(['CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','ERR_TLS_CERT_ALTNAME_INVALID','SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT'].includes(error?.code))return 'tls-validation-failure';
 return 'other-broker-failure';
}

// Permit form submissions and JSON API calls only to the allocated origin.
// Re-encode text-only multipart forms so no uploaded file or raw MIME part is forwarded.
export async function normalizeTextForm(type,bytes){
 if(bytes.length>128*1024)throw Error('Form too large');
 const fields=await new Response(bytes,{headers:{'Content-Type':type}}).formData();
 const clean=new FormData();let count=0;
 for(const [key,value] of fields){
  if(++count>128||typeof value!=='string'||key.length>256||/[\r\n\0]/.test(key)||value.includes('\0'))throw Error('Invalid text form');
  clean.append(key,value);
 }
 const encoded=new Response(clean);
 return {type:encoded.headers.get('content-type'),body:Buffer.from(await encoded.arrayBuffer())};
}
export function authorizeLocalForm(route,{url,method,headers=[]},committed=false) {
 if(method==='GET'||method==='HEAD'){
  if(committed&&new URL(url).origin===route.upstream)return 'same-site';
  return 'cross-site-navigation';
 }
 if(method!=='POST')return null;
 try {
  const target=new URL(url);
  if(target.origin!==route.upstream||target.username||target.password)return null;
  const types=headers.filter(([name])=>name.toLowerCase()==='content-type');
  if(types.length!==1||!/^application\/(?:x-www-form-urlencoded|json)(?:\s*;\s*charset=utf-8)?\s*$/i.test(types[0][1]))return null;
  return 'same-site';
 } catch {return null;}
}

// Stream a broker response to an authorized, same-origin transport.
export async function serveBrokerHTTP(req,res,{broker,route,
 language,userAgent,authorize=()=> 'same-site',complete=()=>{},workspaceSignal,allowConvertedRedirect=false,headerDestination=false,publicCORS=false}) {
 const refuse=status=>{req.resume();res.writeHead(status,{'Cache-Control':'no-store'}).end();};
 if(req.method!=='POST'||req.headers.origin!==route.origin||
    !['same-origin',undefined].includes(req.headers['sec-fetch-site'])||
    req.headers['x-poxey-isolated-http']!=='1')return refuse(403);
 const stop=new AbortController();
 const signal=workspaceSignal?AbortSignal.any([stop.signal,workspaceSignal]):stop.signal;
 res.once('close',()=>stop.abort());
 let request,upstream;
 try {
  const body=[];
  let length=0;
  for await (const bytes of req) {
   length+=bytes.length;
   if(length>2*1024*1024)return refuse(413);
   body.push(bytes);
  }
  const url=headerDestination?req.headers['x-poxey-upstream-url']:new URL(req.url,route.origin).searchParams.get('url');
  const method=req.headers['x-poxey-upstream-method'];
  if(typeof method!=='string'||typeof url!=='string'||url.length>4096)return refuse(400);
  const requestHeaders=JSON.parse(req.headers['x-poxey-upstream-headers']||'[]');
  if(!Array.isArray(requestHeaders)||requestHeaders.length>32||
     requestHeaders.some(pair=>!Array.isArray(pair)||pair.length!==2||pair.some(value=>typeof value!=='string')))return refuse(400);
  let payload=length?Buffer.concat(body,length):undefined;
  const contentTypes=requestHeaders.filter(([name])=>name.toLowerCase()==='content-type');
  let cookieContext;
  if(method==='POST'&&new URL(url).origin===route.upstream&&contentTypes.length===1&&/^multipart\/form-data\s*;/i.test(contentTypes[0][1])){
   try{
    const normalized=await normalizeTextForm(contentTypes[0][1],payload||Buffer.alloc(0));
    // Use the same origin and method policy as an ordinary text form.
    const validationHeaders=requestHeaders.map(pair=>pair===contentTypes[0]?[pair[0],'application/x-www-form-urlencoded']:pair);
    cookieContext=authorize({url,method,headers:validationHeaders});
    contentTypes[0][1]=normalized.type;payload=normalized.body;
   }catch{return refuse(403);}
  }else cookieContext=authorize({url,method,headers:requestHeaders});
  if(!cookieContext){proxyDiagnostic('request-body-policy');return refuse(403);}
  const target=new URL(url);
  const policy=JSON.parse(req.headers['x-novix-fetch']||'{}');
  if(!policy||typeof policy!=='object')return refuse(400);
  const foreign=target.origin!==route.upstream;
  if(policy.credentials==='omit')cookieContext='omit';
  if(foreign&&policy.mode==='same-origin')return refuse(403);
  const cacheKey=publicCORS&&policy.credentials!=='include'&&policy.mode!=='no-cors'&&policy.redirect!=='error'&&policy.redirect!=='manual'&&method==='GET'&&!payload&&target.protocol==='https:'&&target.origin!==route.upstream&&!target.search&&
    requestHeaders.every(([key])=>['accept','accept-language'].includes(key.toLowerCase()))
    ?JSON.stringify([url,requestHeaders,language,userAgent]):null;
  const assets=assetsByRoute.get(route);
  const hit=cacheKey&&assets?.get(cacheKey);
  if(hit&&hit.expires>performance.now()){
   res.writeHead(200,{...hit.headers,'X-Novix-Asset-Ms':Math.floor(hit.expires-performance.now()),'X-Novix-Public-Cache':'hit'}).end(hit.body);return;
  }
  request={url,method};
  upstream=await broker.request({workspace:route.workspace,routeID:route.id,
   url,method,headers:requestHeaders,body:payload,
   cookieContext,publicCORS,language,userAgent,signal,policy});
  if(upstream.opaque){upstream.body.destroy();res.writeHead(200,{'Cache-Control':'no-store','X-Novix-Opaque':'1'}).end();return;}
  complete({...request,upstream});
  request=null;
  // Non-document cross-site fetches and body-preserving cross-site redirects
  // stay blocked until they can be independently authorized by the shell.
  if(upstream.redirect && upstream.redirect.origin!==route.upstream) {
   upstream.body.destroy();
   if(upstream.redirect.method!=='GET'||(method!=='GET'&&!allowConvertedRedirect))return refuse(409);
   // Emit only metadata. The parent must independently mount the target route.
   const location=Buffer.from(upstream.redirect.url).toString('base64');
   if(location.length>5500)return refuse(409);
   res.writeHead(409,{'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin',
    'X-Poxey-Fixture-Location':location}).end();
   return;
  }
  // Let Fetch stream-decode the outer response, so Scramjet receives ordinary bytes.
  const gzip=method==='GET'&&upstream.status!==206&&upstream.body.headers['content-encoding']==='gzip';
  const responseHeaders=upstream.headers.filter(([name])=>{
    const key=name.toLowerCase();
    return key!=='x-poxey-fixture-location'&&!(gzip&&['content-encoding','content-length'].includes(key));
  });
  const envelope=Buffer.from(JSON.stringify({
   status:upstream.status,statusText:upstream.statusText,headers:responseHeaders
  })).toString('base64');
  // Base64 and JSON expand the already size-limited upstream headers.
  // Preserve CSP and other policy metadata, including on large documents.
  if(envelope.length>49152){proxyDiagnostic('response-envelope-too-large');upstream.body.destroy();return refuse(502);}
  const outer={'Content-Type':'application/octet-stream','Cache-Control':'no-store',
   'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
   ...(gzip?{'Content-Encoding':'gzip'}:{}),'X-Poxey-Upstream-Response':envelope};
  const ttl=cacheKey&&!upstream.followedRedirect&&publicAssetTTL(upstream), size=Number(upstream.body.headers['content-length']);
  const cacheable=ttl&&size>0&&size<=65536;
  res.writeHead(200,cacheable?{...outer,'X-Novix-Asset-Ms':ttl}:outer);
  // A large or ranged stream can deliver its metadata while waiting for media bytes.
  if(method==='GET'&&(upstream.status===206||/^(audio|video)\//i.test(upstream.body.headers['content-type']||'')))res.flushHeaders();
  if(cacheable){
   const chunks=[];let bytes=0;
   const capture=new Transform({transform(chunk,encoding,next){
    bytes+=chunk.length;if(bytes<=size)chunks.push(chunk);next(null,chunk);
   }});
   await pipeline(upstream.body,capture,res);
   if(bytes===size&&!workspaceSignal?.aborted){
    const entries=assetsByRoute.get(route)||new Map();
    if(entries.size>=4)entries.delete(entries.keys().next().value);
    entries.set(cacheKey,{headers:outer,body:Buffer.concat(chunks,size),expires:performance.now()+ttl});
    assetsByRoute.set(route,entries);
   }
  }else await pipeline(upstream.body,res);
 }catch(error) {
  proxyDiagnostic(classifyBrokerFailure(error));
  if(!res.headersSent&&!res.destroyed){
   res.setHeader('X-Novix-Failure',classifyBrokerFailure(error));
   if(Number.isInteger(error.remoteStatus))res.setHeader('X-Novix-Remote-Status',error.remoteStatus);
   refuse(502);
  }
 }finally{if(request)complete({...request,upstream});}
}

export const serveFixtureHTTP=serveBrokerHTTP;
