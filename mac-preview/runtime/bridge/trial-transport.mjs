function waitForCapacity(ms,signal){
 return new Promise((resolve,reject)=>{
  signal?.throwIfAborted();
  const abort=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
  signal?.addEventListener('abort',abort,{once:true});
 });
}

// Only the controlled isolated fixture server advertises this transport.
export class FixtureTransport {
 ready=true;
 #workspace;
 #pending=Promise.resolve();
 #publicAssets=new Map();
 async documentCookies(url,values){
  const options={method:'POST',cache:'no-store',credentials:'omit',
   headers:{'Content-Type':'application/json','X-Poxey-Route-Capability':this.#workspace},body:JSON.stringify({url,values})};
  let result=await fetch('/document-cookies',options);
  for(let attempt=0;result.status===429&&attempt<2;attempt++){
   await result.body?.cancel();
   await waitForCapacity(1000*(attempt+1));
   result=await fetch('/document-cookies',options);
  }
  if(!result.ok)throw Error('Cookie synchronization unavailable');
  return result.json();
 }
 recordCookies(url,values){
  this.#pending=this.#pending.catch(()=>{}).then(()=>this.documentCookies(url,values));
  return this.#pending;
 }
 #isolated;
 constructor(workspace,{isolated=false}={}) {
  if(!/^[a-f0-9]{64}$/.test(workspace||''))throw Error('The isolated fixture workspace is unavailable.');
  this.#workspace=workspace;
  this.#isolated=isolated;
 }
 #traceId=0;
 async request(remote,method,body,headers,signal,policy={}) {
  const cdn=/(^|\.)googlevideo\.com$/.test(remote.hostname);
  const youtube=/(^|\.)youtube\.com$/.test(remote.hostname);
  const google=/(^|\.)(google\.com|gstatic\.com|ytimg\.com)$/.test(remote.hostname);
  const path=remote.pathname;
  let kind;
  if(cdn||youtube||google) {
   if(path.includes('generate_204'))kind='probe';
   else if(cdn)kind=path.includes('videoplayback')?'media':'other-media-host';
   else if(youtube&&path.startsWith('/youtubei/v1/player'))kind='player-api';
   else if(youtube&&path.startsWith('/s/player/'))kind='player-asset';
   else if(google&&path.includes('cast_sender'))kind='cast';
   else if(google&&path.startsWith('/js/th/'))kind='google-script';
  }
  if(!kind)return this.#request(remote,method,body,headers,signal,policy);
  const id=++this.#traceId;
  const log=(stage,status)=>console.info('NOVIX_STAGE '+JSON.stringify({id,kind,stage,status}));
  log('entered');
  try {
   const response=await this.#request(remote,method,body,headers,signal,policy);
   log('headers',response.status);return response;
  }catch(error){log(signal?.aborted?'aborted':'failed');throw error;}
 }
 async #request(remote,method,body,headers,signal,policy) {
  await this.#pending;
  const endpoint=new URL(this.#isolated?'/isolated-http':'/origin-proof-http',location.origin);
  if(!this.#isolated)endpoint.searchParams.set('url',remote.href);
  const requestHeaders=headers.filter(([name])=>
   /^(accept|accept-language|content-type|range|if-match|if-none-match|if-modified-since|if-unmodified-since|x-csrftoken|x-csrf-token|x-requested-with|x-fb-lsd|x-asbd-id|x-ig-app-id|x-youtube-client-name|x-youtube-client-version|x-goog-visitor-id)$/i.test(name));
  if(body instanceof ReadableStream) {
   const reader=body.getReader(), chunks=[];
   let length=0;
   try {
    for (;;) {
     const {done,value}=await reader.read();
     if(done)break;
     length+=value.byteLength;
     if(length>2*1024*1024)throw Error('This request is too large for the isolated fixture.');
     chunks.push(value);
    }
   } catch(error) {
    await reader.cancel().catch(()=>{});
    throw error;
   } finally {reader.releaseLock();}
   body=new Blob(chunks);
  }
  const cacheKey=this.#isolated&&method==='GET'&&!body?JSON.stringify([remote.href,requestHeaders,policy]):null;
  const saved=cacheKey&&this.#publicAssets.get(cacheKey);
  if(saved&&saved.expires>performance.now()){
   signal?.throwIfAborted();
   return {...saved.metadata,headers:saved.metadata.headers.map(pair=>[...pair]),body:saved.blob.stream()};
  }
  const options={method:'POST',credentials:'omit',cache:'no-store',
   signal,body,headers:{'X-Poxey-Isolated-HTTP':'1','X-Poxey-Upstream-Method':method,
    'X-Poxey-Upstream-Headers':JSON.stringify(requestHeaders),'X-Novix-Fetch':JSON.stringify(policy),
    ...(this.#isolated?{'X-Poxey-Upstream-URL':remote.href}:{}),[this.#isolated?'X-Poxey-Route-Capability':'X-Poxey-Fixture-Workspace']:this.#workspace}};
  let response=await fetch(endpoint,options);
  // The broker emits an outer 429 before opening any upstream request.
  // An upstream site's own 429 stays inside the response envelope.
  for(let retry=0;retry<2&&response.status===429&&response.headers.get('Retry-After')==='1'&&
      !body&&['GET','HEAD'].includes(method);retry++){
   await response.body?.cancel();
   await waitForCapacity(1000*(retry+1)+Math.random()*250,signal);
   response=await fetch(endpoint,options);
  }
  if (/(^|\.)googlevideo\.com$/.test(remote.hostname) && remote.pathname.includes('videoplayback')) {
    let inner;
    try {inner=JSON.parse(atob(response.headers.get('X-Poxey-Upstream-Response'))).status;} catch {}
    console.info('NOVIX_MEDIA_STATUS '+JSON.stringify({outer:response.status,
      inner:inner??response.headers.get('X-Novix-Remote-Status'),reason:response.headers.get('X-Novix-Failure'),
      method,mode:policy.mode,range:requestHeaders.some(([name])=>name.toLowerCase()==='range')}));
  }
  if(response.headers.get('X-Novix-Opaque')==='1')return {status:204,statusText:'',headers:[['x-novix-opaque','1']],body:null};
  const redirect=response.headers.get('X-Poxey-Fixture-Location');
  if(response.status===409&&redirect){
   const bytes=Uint8Array.from(atob(redirect),c=>c.charCodeAt(0));
   return {status:409,statusText:'Conflict',body:'Opening the destination in its own isolated route.',
    headers:[['Content-Type','text/plain; charset=utf-8'],
     ['x-poxey-fixture-location',new TextDecoder().decode(bytes)]]};
  }
  if(!response.ok)throw Error('The destination was blocked by the isolated fixture route.');
  const bytes=Uint8Array.from(atob(response.headers.get('X-Poxey-Upstream-Response')||''),c=>c.charCodeAt(0));
  const metadata=JSON.parse(new TextDecoder().decode(bytes));
  if(method==='HEAD'||[204,205,304].includes(metadata.status)){
   await response.body?.cancel();
   return {...metadata,body:null};
  }
  const ttl=Math.min(300000,Number(response.headers.get('X-Novix-Asset-Ms')));
  if(cacheKey&&ttl>0&&response.body){
   const expires=performance.now()+ttl,cache=this.#publicAssets,chunks=[];
   let size=0;
   const capture=new TransformStream({
    transform(chunk,controller){
     size+=chunk.byteLength;
     if(size<=131072)chunks.push(chunk.slice());else chunks.length=0;
     controller.enqueue(chunk);
    },
    flush(){
     if(size===0||size>131072||expires<=performance.now())return;
     if(cache.size>=4)cache.delete(cache.keys().next().value);
     cache.set(cacheKey,{metadata:structuredClone(metadata),expires,blob:new Blob(chunks)});
    }
   });
   return {...metadata,body:response.body.pipeThrough(capture)};
  }
  return {...metadata,body:response.body};
 }
 connect(url,protocols,_requestHeaders,onopen,onmessage,onclose,onerror) {
  if(!this.#isolated)throw Error('This WebSocket cannot be opened through the isolated route.');
  const cancellation=new AbortController();
  let socket,ready=false;
  void (async()=>{
   try{
    const response=await fetch('/isolated-ws-ticket',{method:'POST',cache:'no-store',credentials:'omit',
     signal:AbortSignal.any([cancellation.signal,AbortSignal.timeout(10000)]),
     headers:{'X-Poxey-Route-Capability':this.#workspace,'X-Poxey-WebSocket-URL':url.href,
      'X-Poxey-WebSocket-Protocols':JSON.stringify(protocols||[])}});
    if(!response.ok)throw Error('WebSocket route rejected');
    const {token}=await response.json();
    if(!/^[a-f0-9]{64}$/.test(token)||cancellation.signal.aborted)throw Error('WebSocket authorization expired');
    const endpoint=new URL('/isolated-ws',location.origin);
    endpoint.protocol=location.protocol==='https:'?'wss:':'ws:';
    socket=new WebSocket(endpoint,['poxey-route.v1',token]);
    socket.binaryType='arraybuffer';
    socket.onmessage=event=>{
     if(ready){onmessage(event.data);return;}
     try{const metadata=JSON.parse(event.data);ready=true;onopen(metadata.protocol,'');}
     catch{socket.close();onerror();}
    };
    socket.onerror=()=>onerror();
    socket.onclose=event=>onclose(event.code,event.reason);
   }catch{if(!cancellation.signal.aborted)onerror();}
  })();
  return [data=>{if(ready&&socket?.readyState===WebSocket.OPEN)socket.send(data);},
   (code,reason)=>{cancellation.abort();if(socket&&socket.readyState<WebSocket.CLOSING)socket.close(code,reason);}];
 }
}
