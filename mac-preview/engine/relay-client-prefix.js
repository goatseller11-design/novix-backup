// Prepended to the packaged libcurl ES module. Only its own relay socket uses
// this credential. Each document has its own module instance and binding.
let novixRelay;
export function bindNovixRelay(url, capability) {
  if (!/^[a-f0-9]{64}$/.test(capability)) throw new TypeError('Invalid relay grant');
  novixRelay = {url, capability};
}
const WebSocket = class extends globalThis.WebSocket {
  constructor(url, protocols) {
    const relay=novixRelay && String(url)===novixRelay.url?novixRelay:null;
    super(url, relay ? ['novix-wisp-v1', 'grant.' + relay.capability] : protocols);
    if(relay)this.addEventListener('message',()=>relay.wake?.());
  }
};

// libcurl's normal timer stays enabled. Wake it after a network event instead
// of waiting for the browser's next timer tick. Coalesce bursts, never reenter
// WebAssembly from a socket callback and never run a timer on idle pages.
export function onRelayData(client) {
  if(!novixRelay||typeof MessageChannel!=='function')return;
  const relay=novixRelay;
  const {port1,port2}=new MessageChannel();
  let queued=false;
  port1.onmessage=()=>{
    queued=false;
    const session=client.session;
    if(session?.event_loop && session.session_ptr && session.active_requests>0){
      session.event_loop_func();
    }
  };
  relay.wake=()=>{
    if(queued||!client.session?.event_loop||typeof client.session.event_loop_func!=='function')return;
    queued=true;
    port2.postMessage(0);
  };
  addEventListener('pagehide',()=>{
    relay.wake=null;
    port1.close();
    port2.close();
  },{once:true});
}

// After a submitted navigation has a grant, overlap just its first TCP
// handshake with worker activation. No URL path, HTTP headers or payload
// are sent until libcurl uses the stream. Wisp enforces the same checks.
export function prepareTransport(origin){
  const Socket=libcurl.wisp?.WispWebSocket;
  if(!novixRelay||!origin||typeof Socket!=='function')return;
  try{
    const target=new URL(origin);
    if(target.origin!==origin||target.protocol!=='https:'||target.port)return;
    const destination=novixRelay.url+target.hostname+':443';
    let first=new Socket(destination);
    const release=()=>{
      if(!first)return;
      const stream=first;
      first=null;
      if(stream.readyState===stream.OPEN)stream.close();
      else if(stream.readyState===stream.CONNECTING)stream.addEventListener('open',()=>stream.close(),{once:true});
    };
    const timer=setTimeout(release,2000);
    return function Transport(url){
      if(first&&url===destination){
        const stream=first;
        first=null;
        clearTimeout(timer);
        if(stream.readyState===stream.OPEN||stream.readyState===stream.CONNECTING)return stream;
      }
      return new Socket(url);
    };
  }catch{ /* Normal libcurl setup can retry when the request arrives. */ }
}
