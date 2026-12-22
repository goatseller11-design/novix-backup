// Run against an isolated local Novix shell. No upstream connection is opened.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import WebSocket from 'ws';
const port=Number(process.env.NOVIX_SHELL_PORT||18976);
const shell='http://127.0.0.1:'+port;
const page=await fetch(shell);
const cookie=page.headers.get('set-cookie').split(';')[0];
const headers={cookie,origin:shell,'x-novix-shell':'1','x-destination':'https://example.com'};
const allocation=await fetch(shell+'/route',{method:'POST',headers});
assert.equal(allocation.status,200);
const {origin,cap}=await allocation.json();
const host=new URL(origin);
const endpoint='ws://127.0.0.1:'+host.port+'/wisp/';
const protocols=['novix-wisp-v1','grant.'+cap];
const connect=(offered,source=origin)=>new WebSocket(endpoint,offered,{origin:source,headers:{Host:host.host},handshakeTimeout:3000});
try {
  await assert.rejects(once(connect([]),'open'));
  await assert.rejects(once(connect(['novix-wisp-v1','grant.'+'0'.repeat(64)]),'open'));
  await assert.rejects(once(connect(protocols,shell),'open'));
  for(let i=0;i<2;i++){
    const ws=connect(protocols);
    await once(ws,'open');
    assert.equal(ws.protocol,'novix-wisp-v1');
    const closed=once(ws,'close');
    ws.close();
    await closed;
  }
} finally {
  assert.equal((await fetch(shell+'/release',{method:'POST',headers:{...headers,'x-route':cap}})).status,204);
}
await assert.rejects(once(connect(protocols),'open'));
console.log('PASS URL alone, wrong grant, wrong origin and released route denied. Authorized reconnect passed.');
