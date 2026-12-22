import http from 'node:http';
import https from 'node:https';
import {Cookie, CookieJar} from 'tough-cookie';
import {resolvePublicHost, isPublicIP} from '../security.mjs';
import {upstreamOrigin} from './origin-registry.mjs';

const redirects = new Set([301, 302, 303, 307, 308]);
const allowedMethods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
const requestHeaders = new Set(['accept', 'accept-language', 'content-type', 'range',
 'if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since',
 'x-csrftoken','x-csrf-token','x-requested-with','x-fb-lsd','x-asbd-id','x-ig-app-id',
 'x-youtube-client-name','x-youtube-client-version','x-goog-visitor-id']);
const privateHeaders = new Set(['x-novix-opaque','set-cookie', 'set-cookie2', 'authentication-info',
 'www-authenticate', 'proxy-authenticate', 'proxy-authentication-info', 'service-worker-allowed']);
const corsRequestHeaders=new Set(['accept','accept-language']);
const corsResponseHeaders=new Set(['cache-control','content-language','content-length','content-type',
 'expires','last-modified','pragma']);
const maxRequestBytes = 2 * 1024 * 1024;
const maxCookiesPerRoute = 128;

function cleanHeaders(headers,allow=requestHeaders) {
 const result = {};
 for (const [name, value] of headers) {
  const key = name.toLowerCase();
  if (allow.has(key)) result[key] = value;
 }
 return result;
}

export function redirectTarget(status, location, source, method) {
 if (!redirects.has(status) || !location) return null;
 const target = new URL(location, source);
 const origin = upstreamOrigin(target.href);
 const convertsToGet = (status === 303 && method !== 'HEAD') ||
  ((status === 301 || status === 302) && method === 'POST');
 return {url: target.href, origin, method: convertsToGet ? 'GET' : method};
}

// Server-only transport. The caller chooses the request context from its
// trusted navigation state. Browser headers never supply cookie or TLS authority.
export function createUpstreamHTTP({registry, resolve=resolvePublicHost,
 dial=(secure, options, callback)=>(secure ? https : http).request(options, callback),
 timeoutMs=15000}={}) {
 const jars = new Map();
 const agents = new Map();
 const dnsByWorkspace=new Map();
 function resolveAddress(workspace,hostname){
  let cache=dnsByWorkspace.get(workspace);
  if(!cache){cache=new Map();dnsByWorkspace.set(workspace,cache);}
  const now=performance.now(), existing=cache.get(hostname);
  if(existing&&existing.until>now)return existing.lookup;
  if(cache.size>=64)cache.delete(cache.keys().next().value);
  const entry={until:now+5000};
  entry.lookup=Promise.resolve().then(()=>resolve(hostname)).then(address=>{
   if(!isPublicIP(address))throw Error('Upstream connection denied');
   return address;
  }).catch(error=>{
   if(cache.get(hostname)===entry)cache.delete(hostname);
   throw error;
  });
  cache.set(hostname,entry);
  return entry.lookup;
 }
 function agentFor(route) {
  let agent=agents.get(route.workspace);
  if(!agent){
   agent=new https.Agent({keepAlive:true,maxSockets:12,maxTotalSockets:12,maxFreeSockets:2,timeout:15000});
   agents.set(route.workspace,agent);
  }
  return agent;
 }
 function releaseWorkspace(workspace) {
  agents.get(workspace)?.destroy();
  agents.delete(workspace);
  dnsByWorkspace.delete(workspace);
  for(const [id,entry] of jars)if(entry.route.workspace===workspace)jars.delete(id);
 }
 function jarFor(route) {
  let entry = jars.get(route.id);
  if (!entry) {
   entry = {route, jar:new CookieJar(undefined,{prefixSecurity:'strict',allowSecureOnLocal:false})};
   jars.set(route.id, entry);
  }
  return entry;
 }

 function visibleCookie(cookie){
  const copy=cookie.clone();
  if(copy.hostOnly)copy.domain=null;
  return copy.toString();
 }
 function storeCookie(jar,cookie,url,options){
  const accepted=jar.setCookieSync(cookie,url,options);
  if(!accepted)return;
  const stored=jar.serializeSync().cookies;
  if(stored.length>maxCookiesPerRoute){
   // A script cannot displace an existing session cookie by adding new names.
   const discard=options.http?stored.find(item=>!item.httpOnly)??stored[0]:accepted;
   jar.store.removeCookie(discard.domain,discard.path,discard.key,()=>{});
   if(discard.key===accepted.key&&discard.domain===accepted.domain&&discard.path===accepted.path)return;
  }
  return accepted;
 }
 function syncDocumentCookies(route,url,values){
  if(registry.authorize(route.workspace,route.id)!==route||upstreamOrigin(url)!==route.upstream)throw Error('Expired or foreign route');
  const jar=jarFor(route).jar;
  if(values===undefined){
   return jar.getCookiesSync(url,{http:false,sameSiteContext:'strict'}).map(visibleCookie);
  }
  for(const value of values){
   const cookie=Cookie.parse(value);
   if(!cookie||cookie.httpOnly||cookie.secure&&!url.startsWith('https:')||cookie.sameSite==='none'&&!cookie.secure)continue;
   storeCookie(jar,cookie,url,{http:false,ignoreError:true,sameSiteContext:'strict'});
  }
  return [];
 }
 function socketCookie(route,url) {
  if(registry.authorize(route.workspace,route.id)!==route||upstreamOrigin(url.href)!==route.upstream)return '';
  return jars.get(route.id)?.jar.getCookieStringSync(url.href,{sameSiteContext:'strict'})||'';
 }
 async function request({workspace, routeID, url, method='GET', headers=[], body,
  cookieContext='omit', publicCORS=false, policy={}, language, userAgent, signal}) {
  const route = registry.authorize(workspace, routeID);
  const target = new URL(url);
  const destination=upstreamOrigin(target.href);
  const foreign=route&&destination!==route.upstream;
  if (!route || foreign&&(!publicCORS||!['GET','HEAD'].includes(method)) ||
   !allowedMethods.has(method) || !['omit','same-site','cross-site-navigation'].includes(cookieContext)) {
   throw Error('Upstream request denied');
  }
  if (body != null && (!Buffer.isBuffer(body) || body.length > maxRequestBytes ||
   method === 'GET' || method === 'HEAD')) throw Error('Upstream request body denied');
  if (cookieContext === 'cross-site-navigation' && method !== 'GET' && method !== 'HEAD') {
   throw Error('Cross-site request body denied');
  }

  const connectStarted = performance.now();
  signal?.throwIfAborted();
  // Each request can stop waiting without cancelling a lookup used by another request.
  const dnsDeadline=AbortSignal.timeout(timeoutMs);
  const dnsSignal=signal?AbortSignal.any([signal,dnsDeadline]):dnsDeadline;
  const address=await new Promise((done,fail)=>{
   const abort=()=>fail(dnsSignal.reason);
   dnsSignal.addEventListener('abort',abort,{once:true});
   resolveAddress(workspace,target.hostname).then(done,fail).finally(()=>dnsSignal.removeEventListener('abort',abort));
  });
  signal?.throwIfAborted();
  if(performance.now()-connectStarted>=timeoutMs)throw new DOMException('Connection timed out','TimeoutError');
  if (!isPublicIP(address) || registry.authorize(workspace, routeID) !== route) {
   throw Error('Upstream connection denied');
  }
  const secure = target.protocol === 'https:';
  const safeHeaders = cleanHeaders(headers,foreign?corsRequestHeaders:requestHeaders);
  // Fetch permits a single byte range as a CORS-safelisted request header.
  if(foreign){
   const ranges=headers.filter(([name])=>name.toLowerCase()==='range');
   if(ranges.length){
    if(ranges.length!==1||!/^bytes=\d+-\d*$/.test(ranges[0][1]))throw Error('Upstream request denied');
    safeHeaders.range=ranges[0][1];
   }
  }
  safeHeaders.host = target.host;
  safeHeaders['accept-language'] ||= typeof language==='string'&&language.length<=160&&/^[a-zA-Z0-9*,;. =-]+$/.test(language)?language:'en-US,en;q=0.9';
  safeHeaders['accept-encoding'] = method==='GET'&&!safeHeaders.range?'gzip':'identity';
  // Sites negotiate browser features using the shell browser's actual identity.
  safeHeaders['user-agent'] = typeof userAgent==='string' && /^[\x20-\x7e]{1,512}$/.test(userAgent)
    ? userAgent : 'Novix/0.1';
  if(foreign)safeHeaders.origin=route.upstream;
  if(!foreign&&cookieContext==='same-site'&&!['GET','HEAD'].includes(method))safeHeaders.origin=route.upstream;
  if (body != null) safeHeaders['content-length'] = body.length;
  const credentials = foreign||cookieContext==='omit' ? null : jarFor(route);
  if (credentials) {
   const sameSiteContext = cookieContext==='same-site' ? 'strict' : 'lax';
   const cookie = credentials.jar.getCookieStringSync(target.href,{sameSiteContext});
   if (cookie) safeHeaders.cookie = cookie;
  }

  return new Promise((resolveResponse,reject)=>{
   const opening=new AbortController();
   const deadline=signal?AbortSignal.any([opening.signal,signal]):opening.signal;
   const outbound = dial(secure,{
    hostname: address, port: secure ? 443 : 80, path: target.pathname+target.search,
    servername: secure ? target.hostname : undefined, rejectUnauthorized:true,
    // The workspace pool cannot share sockets across TLS origins. The agent
    // keys sockets by the freshly verified address, port and TLS server name.
    method, headers:safeHeaders, agent:secure?agentFor(route):false,
    signal:deadline, maxHeaderSize:32768
   }, response=>{
    clearTimeout(timer);
    response.setTimeout?.(timeoutMs,()=>response.destroy(new Error('Upstream body stalled')));
    try {
     if (registry.authorize(workspace, routeID) !== route) throw Error('Expired route');
     const redirect = redirectTarget(response.statusCode,response.headers.location,target,method);
     const exposed=new Set(corsResponseHeaders);
     let exposeAll=false;
     if(redirect&&policy.redirect==='error')throw Error('Upstream request denied');
     // CORS permission to read a response does not waive CORP for a no-cors embed.
     if(foreign&&policy.mode==='no-cors'&&response.headers['cross-origin-resource-policy']==='same-origin'){
      throw Error('Cross-origin response denied');
     }
     if(foreign&&policy.mode==='no-cors'&&(!policy.destination||response.statusCode===204)){
      if(redirect||!['cross-origin',undefined].includes(response.headers['cross-origin-resource-policy']))throw Error('Cross-origin response denied');
      resolveResponse({opaque:true,body:response});return;
     }
     if(foreign){
      const permitted=response.headers['access-control-allow-origin'];
      const permittedOrigin=policy.mode!=='no-cors'&&policy.credentials==='include'?permitted===route.upstream&&response.headers['access-control-allow-credentials']==='true':['*',route.upstream].includes(permitted);
      if((redirect&&redirect.origin!==destination)||!permittedOrigin){
       const error=Error('Cross-origin response denied');
       error.remoteStatus=response.statusCode;
       throw error;
      }
      const names=(response.headers['access-control-expose-headers']||'').split(',').map(name=>name.trim().toLowerCase());
      exposeAll=policy.credentials!=='include'&&names.includes('*');
      for(const name of names)exposed.add(name);
     }
     const visibleUpdates=[];
     if (credentials) {
      for (const value of response.headers['set-cookie'] ?? []) {
       if (Buffer.byteLength(value)>4096) continue;
       const cookie = Cookie.parse(value);
       if (!cookie || (cookie.secure && !secure) ||
        (cookie.sameSite==='none' && !cookie.secure)) continue;
       cookie.sameSite||='lax';
       const accepted=storeCookie(credentials.jar,cookie,target.href,{http:true,ignoreError:true,
        sameSiteContext:cookieContext==='same-site'?'strict':'lax'});
       if(accepted&&!accepted.httpOnly)visibleUpdates.push(['set-cookie',visibleCookie(accepted)]);
      }
     }
     const headers = visibleUpdates;
     for (let index=0; index<response.rawHeaders.length; index+=2) {
      const name=response.rawHeaders[index];
      if (!privateHeaders.has(name.toLowerCase())&&(!foreign||exposeAll||exposed.has(name.toLowerCase()))) headers.push([name,response.rawHeaders[index+1]]);
     }
     resolveResponse({status:response.statusCode,statusText:response.statusMessage,
      headers,redirect,body:response});
    } catch(error) {
     response.destroy();
     reject(error);
    }
   });
   const timer=setTimeout(()=>opening.abort(new DOMException('Connection timed out','TimeoutError')),Math.max(1,timeoutMs-(performance.now()-connectStarted))).unref();
   outbound.on('error',error=>{clearTimeout(timer);reject(error);});
   outbound.end(body);
  });
 }
 // Called only by the trusted shell's single-use route handoff. The jar stays
 // server-side; tough-cookie applies domain, path, Secure and SameSite filtering.
 function moveCookies(previous,next){
  if(!previous||!next||registry.authorize(previous.workspace,previous.id)!==previous||
    registry.authorize(next.workspace,next.id)!==next)return;
  const entry=jars.get(previous.id);
  if(entry){jars.delete(previous.id);jars.set(next.id,{route:next,jar:entry.jar});}
 }
 async function requestFollowingPublicRedirects(options){
  let result=await request(options);
  const route=registry.authorize(options.workspace,options.routeID);
  if(!options.publicCORS||!route||upstreamOrigin(options.url)===route.upstream)return result;
  for(let hops=0;result.redirect;hops++){
   result.body.destroy();
   if(options.policy?.redirect==='manual'||hops>=3)throw Error('Cross-origin response denied');
   // Each hop stays on the same CDN origin, rechecks public DNS and requires CORS.
   result=await request({...options,url:result.redirect.url,method:result.redirect.method});
   result.followedRedirect=true;
  }
  return result;
 }
 return {hasCookieState:route=>jars.get(route.id)?.route===route,request:requestFollowingPublicRedirects,releaseWorkspace,socketCookie,moveCookies,syncDocumentCookies};
}
