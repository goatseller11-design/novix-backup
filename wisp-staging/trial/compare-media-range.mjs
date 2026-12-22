// One public MP4, bounded byte ranges, native TLS verification, Wisp v1.
// Measures the deployed relay independently of Scramjet and browser codecs.
import WebSocket from 'ws';
import tls from 'node:tls';
import {Duplex} from 'node:stream';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
const target=new URL('https://www.w3schools.com/html/mov_bbb.mp4');
async function route(port){
  const shell='http://127.0.0.1:'+port;
  if(port===18975)return {origin:shell,path:'/wisp/',release:async()=>{}};
  const page=await fetch(shell);
  const cookie=page.headers.get('set-cookie').split(';')[0];
  const headers={cookie,origin:shell,'x-novix-shell':'1'};
  const r=await fetch(shell+'/route',{method:'POST',headers:{...headers,'x-destination':target.href}});
  if(!r.ok)throw Error('Route HTTP '+r.status);
  const {origin,cap,relayProtocol}=await r.json();
  const authenticated=relayProtocol==='novix-wisp-v1';
  return {origin,path:authenticated?'/wisp/':'/wisp/'+cap+'/',protocols:authenticated?[relayProtocol,'grant.'+cap]:[],release:()=>fetch(shell+'/release',{method:'POST',headers:{...headers,'x-route':cap}})};
}
async function range(r,start){
  const origin=new URL(r.origin),started=performance.now();
  const ws=new WebSocket('ws://127.0.0.1:'+origin.port+r.path,r.protocols||[],{origin:r.origin,headers:{Host:origin.host},handshakeTimeout:5000});
  await once(ws,'open');
  const packet=(type,body)=>Buffer.concat([Buffer.from([type,1,0,0,0]),body]);
  const tunnel=new Duplex({read(){},write(bytes,_,cb){ws.send(packet(2,bytes),cb)}});
  ws.on('message',b=>{
    if(b.readUInt32LE(1)!==1)return;
    if(b[0]===2)tunnel.push(b.subarray(5));
    if(b[0]===4)tunnel.push(null);
  });
  ws.on('error',e=>tunnel.destroy(e));
  ws.on('close',()=>tunnel.push(null));
  ws.send(packet(1,Buffer.concat([Buffer.from([1,187,1]),Buffer.from(target.hostname)])));
  const sock=tls.connect({socket:tunnel,servername:target.hostname,rejectUnauthorized:true});
  const timeout=setTimeout(()=>sock.destroy(Error('Relay TLS/range timed out')),20000);
  try{
    await once(sock,'secureConnect');
    const tlsMs=Math.round(performance.now()-started),end=start+65535;
    sock.write('GET '+target.pathname+' HTTP/1.1\r\nHost: '+target.hostname+'\r\nRange: bytes='+start+'-'+end+'\r\nConnection: close\r\n\r\n');
    let bytes=Buffer.alloc(0);
    for await(const b of sock){
      bytes=Buffer.concat([bytes,b]);if(bytes.length>262144)throw Error('Range ignored');
    }
    const sep=bytes.indexOf('\r\n\r\n'),headers=bytes.subarray(0,sep).toString(),body=bytes.subarray(sep+4);
    const status=headers.split('\r\n')[0];
    if(!/^HTTP\/1\.1 206 /.test(status)||body.length!==65536||!headers.toLowerCase().includes('content-range: bytes '+start+'-'+end+'/'))throw Error(status+'; body bytes '+body.length);
    return {tlsMs,totalMs:Math.round(performance.now()-started),bytes:body.length,hash:createHash('sha256').update(body).digest('hex').slice(0,16)};
  }finally{clearTimeout(timeout);sock.destroy();ws.terminate();}
}
for(const [name,port] of [['reference',18975],['VPS',19876],['candidate',19976]]){
  const r=await route(port);
  try{for(const start of [0,131072]){try{console.log(name,start,await range(r,start));}catch(e){console.log(name,start,e.message);}}}
  finally{await r.release();}
}
