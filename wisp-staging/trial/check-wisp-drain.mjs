// Compare the actual pinned upstream reader and the staging reader with a slow
// downstream consumer. Redirect only the fixture connection within this process.
import assert from 'node:assert/strict';
import net from 'node:net';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {NodeTCPSocket} from '../engine/node_modules/@mercuryworkshop/wisp-js/src/server/net.mjs';
import {WispTCPSocket} from '../engine/wisp-tcp.mjs';
const payload=Buffer.alloc(256*1024,137);
const origin=net.createServer(socket=>socket.end(payload));
origin.listen(0,'127.0.0.1');await once(origin,'listening');
const original=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(options,...rest){
  if(options?.host==='1.1.1.1' && options.port===443)
    return original.call(this,{...options,host:'127.0.0.1',port:origin.address().port},...rest);
  return original.call(this,options,...rest);
};
try{
  for(const Type of [NodeTCPSocket,WispTCPSocket]){
    const reader=new Type('fixture.example.org',443);
    await reader.connect('1.1.1.1');
    await delay(150);
    const chunks=[];let chunk;
    while((chunk=await reader.recv())!=null)chunks.push(chunk);
    const received=Buffer.concat(chunks);
    console.log(Type.name,received.length,'of',payload.length);
    if(Type===WispTCPSocket)assert.deepEqual(received,payload);
    reader.close();
  }
  await assert.rejects(new WispTCPSocket('fixture.example.org',443).connect('127.0.0.1'));
  await assert.rejects(new WispTCPSocket('fixture.example.org',80).connect('1.1.1.1'));
}finally{net.Socket.prototype.connect=original;origin.close();}
