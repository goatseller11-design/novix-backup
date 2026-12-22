var $scramjetController;(()=>{const poxeyIsHttpOnly=function isHttpOnly(value) {
 return value.split(';').slice(1).some(attribute=>attribute.split('=')[0].trim().toLowerCase()==='httponly');
};const poxeyBodyTransfer=(function createBodyTransfer() {
 const probe = new MessageChannel();
 let nativeStreams = false;
 try { const stream = new ReadableStream(); probe.port1.postMessage(stream, [stream]); nativeStreams = true; }
 catch {} finally { probe.port1.close(); probe.port2.close(); }
 function encode(body) {
  if (!(body instanceof ReadableStream)) return {body, transfer: body instanceof ArrayBuffer ? [body] : []};
  if (nativeStreams) return {body, transfer: [body]};
  const reader = body.getReader();
  const {port1: source, port2: destination} = new MessageChannel();
  let closed = false, pumping = false;
  source.onmessage = async ({data}) => {
   if (data === 'cancel') {closed = true; source.close(); try {await reader.cancel();} catch {} return;}
   const credit = data === 'pull' ? 1 : data?.type === 'pull' && data?.window === 4 ? 4 : 0;
   if (closed || pumping || !credit) return;
   pumping = true;
   try {
    // A four-chunk credit window removes serial request round trips without
    // waiting to fill a batch. Slow streams still deliver their first chunk immediately.
    for (let i = 0; i < credit && !closed; i++) {
     const {done, value} = await reader.read();
     if (closed) break;
     source.postMessage({done, value, remaining: credit - i - 1});
     if (done) {closed = true; source.close(); break;}
    }
   } catch (error) {if (!closed) {source.postMessage({error: String(error)}); closed = true; source.close();}}
   finally {pumping = false;}
  };
  return {body: destination, transfer: [destination]};
 }
 function decode(body) {
  if (!(body instanceof MessagePort)) return body;
  let finishPull, remaining = 0, closed = false;
  return new ReadableStream({
   start(controller) {body.onmessage = ({data}) => {
    if (closed) return;
    remaining = Number.isInteger(data.remaining) && data.remaining >= 0 && data.remaining < 4 ? data.remaining : 0;
    if (data.error !== undefined) {closed = true; body.close(); controller.error(new Error(data.error));}
    else if (data.done) {closed = true; body.close(); controller.close();}
    else controller.enqueue(data.value);
    finishPull?.(); finishPull = null;
   };},
   pull() {return new Promise(resolve => {finishPull = resolve; if (!remaining) {remaining = 4; body.postMessage({type: 'pull', window: 4});}});},
   cancel() {closed = true; body.postMessage('cancel'); body.close(); finishPull?.(); finishPull = null;}
  }, {highWaterMark: 0});
 }
 return {encode, decode};
})();
var e={805(e,t,r){r.d(t,{C:()=>o});class o{methods;id;sendRaw;counter=0;promiseCallbacks=new Map;constructor(e,t,r){this.methods=e,this.id=t,this.sendRaw=r}recieve(e){if(null==e||"object"!=typeof e)return;let t=e[this.id];if(null==t||"object"!=typeof t)return;let r=t.$type;if("response"===r){let e=t.$token,r=t.$data,o=t.$error,s=this.promiseCallbacks.get(e);if(!s)return;this.promiseCallbacks.delete(e),void 0!==o?s.reject(Error(o)):s.resolve(r)}else if("request"===r){let e=t.$method,r=t.$args;this.methods[e](r).then(e=>{this.sendRaw({[this.id]:{$type:"response",$token:t.$token,$data:e?.[0]}},e?.[1])}).catch(e=>{console.error(e),this.sendRaw({[this.id]:{$type:"response",$token:t.$token,$error:e?.toString()||"Unknown error"}},[])})}}call(e,t,r=[]){let o=this.counter++;return new Promise((s,i)=>{this.promiseCallbacks.set(o,{resolve:s,reject:i}),this.sendRaw({[this.id]:{$type:"request",$method:e,$args:t,$token:o}},r)})}}}},t={};function r(o){var s=t[o];if(void 0!==s)return s.exports;var i=t[o]={exports:{}};return e[o](i,i.exports,r),i.exports}r.d=(e,t)=>{for(var o in t)r.o(t,o)&&!r.o(e,o)&&Object.defineProperty(e,o,{enumerable:!0,get:t[o]})},r.o=(e,t)=>Object.prototype.hasOwnProperty.call(e,t),r.r=e=>{"undefined"!=typeof Symbol&&Symbol.toStringTag&&Object.defineProperty(e,Symbol.toStringTag,{value:"Module"}),Object.defineProperty(e,"__esModule",{value:!0})};var o={};(()=>{r.r(o),r.d(o,{route:()=>a,shouldRoute:()=>n});var e=r(805);let t=Object.create(null);addEventListener("message",e=>{if(e.data&&"object"==typeof e.data){if(e.data.$sw$setCookieDone&&"object"==typeof e.data.$sw$setCookieDone){let r=e.data.$sw$setCookieDone,o=t[r.id];o&&e.source?.id===o.clientID&&(o.resolve(),delete t[r.id])}if(e.data.$sw$initRemoteTransport&&"object"==typeof e.data.$sw$initRemoteTransport){const {port:t,prefix:r}=e.data.$sw$initRemoteTransport;if(!e.source?.url||e.source.type!=="window"||e.ports.length!==1||t!==e.ports[0]||typeof r!=="string")return;const source=new URL(e.source.url);if(source.origin!==self.location.origin)return;const o=i.find(tab=>source.pathname.startsWith(tab.prefix)&&r===self.location.origin+tab.prefix);if(o)o.rpc.call("initRemoteTransport",t,[t]).catch(()=>{})}}});class s{prefix;id;rpc;constructor(r,o,s){this.prefix=r,this.id=o,this.rpc=new e.C({sendSetCookie:async({cookies:e,options:r})=>{let o=(await self.clients.matchAll()).filter(client=>new URL(client.url).pathname.startsWith(this.prefix)),s=[],i=[],n=r?.destination==="document"||r?.destination==="iframe";for(let a of o){let upstream;try{const path=new URL(a.url).pathname.slice(this.prefix.length).split("/");upstream=new URL(decodeURIComponent(path[1])).origin}catch{continue}const scoped=e.filter(item=>{try{return new URL(item.url).origin===upstream}catch{return false}});if(!scoped.length)continue;let o=Math.random().toString(36).substring(2,10);s.push(o),a.postMessage({$controller$setCookie:{cookies:scoped,options:r,id:o}}),n||i.push(new Promise(e=>{t[o]={clientID:a.id,resolve:()=>e(o)}}))}if(i.length>0){let r,n=!1,a=new Promise(i=>{r=setTimeout(()=>{if(!n){let r=s.filter(e=>void 0!==t[e]);console.error("Timed out waiting for a website cookie update")}i()},1e3)});try{await Promise.race([a,Promise.any(i).then(()=>{n=!0}).catch(()=>{})])}finally{for(let e of(void 0!==r&&clearTimeout(r),s))delete t[e]}}}},"tabchannel-"+o,(e,t)=>{s.postMessage(e,t)}),s.onmessage=e=>{this.rpc.recieve(e.data)},s.onmessageerror=console.error,this.rpc.call("ready",void 0)}}let i=[];function n(e){let t=new URL(e.request.url);return void 0!==i.find(e=>t.pathname.startsWith(e.prefix))}async function a(e){try{let t=new URL(e.request.url),r=i.find(e=>t.pathname.startsWith(e.prefix)),o=e.clientId?await clients.get(e.clientId):null;if(o?.url){const client=new URL(o.url);if(client.origin===t.origin&&client.pathname.startsWith("/~/sj/")&&!client.pathname.startsWith(r.prefix))return new Response("Controller access denied",{status:403,headers:{"Cache-Control":"no-store"}})}let s=[...e.request.headers],encoded=poxeyBodyTransfer.encode(e.request.body),n=await r.rpc.call("request",{rawUrl:e.request.url,rawReferrer:e.request.referrer,destination:e.request.destination,mode:e.request.mode,credentials:e.request.credentials,redirect:e.request.redirect,referrer:e.request.referrer,method:e.request.method,body:encoded.body,cache:e.request.cache,forceCrossOriginIsolated:!1,initialHeaders:s,rawClientUrl:o?o.url:void 0,clientId:e.clientId||e.resultingClientId},encoded.transfer);return new Response(poxeyBodyTransfer.decode(n.body),{status:n.status,statusText:n.statusText,headers:n.headers})}catch(e){return new Response("Internal Service Worker Error: The website request failed",{status:500,headers:{"Cache-Control":"no-store"}})}}addEventListener("message",e=>{if(!e.data||"object"!=typeof e.data||!e.data.$controller$init||"object"!=typeof e.data.$controller$init)return;const t=e.data.$controller$init,owner=e.source;if(!owner?.url||owner.type!=="window"||e.ports.length!==1)return;const url=new URL(owner.url);if(url.origin!==self.location.origin||url.pathname!=="/"||url.searchParams.get("ui")!==(self.POXEY_ISOLATED_SHELL||"http://127.0.0.1:8800")||!/^\d{1,5}$/.test(url.searchParams.get("id")||"")||typeof t.id!=="string"||!/^[a-f0-9-]{36}$/.test(t.id)||t.prefix!=="/~/sj/"+t.id+"/")return;const r=i.findIndex(e=>e.id===t.id);if(r!==-1){if(i[r].owner!==owner.id)return;i[r].port.close();i.splice(r,1)}const controller=new s(t.prefix,t.id,e.ports[0]);controller.owner=owner.id;controller.port=e.ports[0];i.push(controller)}),addEventListener("install",()=>{self.skipWaiting()}),addEventListener("activate",e=>{e.waitUntil(clients.claim())}),setTimeout(async()=>{for(let e of(console.log("service worker activated, notifying clients to revive"),await clients.matchAll()))e.postMessage({$controller$swrevive:{}})},100)})(),$scramjetController=o})();
//# sourceMappingURL=controller.sw.js.map