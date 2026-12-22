// Exercise the normal shell handlers without binding a network interface.
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {Writable} from 'node:stream';
const servers = new Map();
let ephemeral = 31000;
http.Server.prototype.listen = function(port, host, callback) {
  assert.equal(host, '127.0.0.1');
  const bound = port || ephemeral++;
  this.address = () => ({port:bound});
  servers.set(bound,this);
  callback();
  return this;
};
await import('../server.mjs');
const port=Number(process.env.NOVIX_SHELL_PORT || 8780);
const shell=servers.get(port);
async function request(method, url, cookie, extra={}) {
  const headers={host:'127.0.0.1:'+port,origin:'http://127.0.0.1:'+port,'x-novix-shell':'1',...extra};
  if(cookie)headers.cookie=cookie;
  const output=new Map(), chunks=[];
  const res=new Writable({write(chunk,encoding,next){chunks.push(chunk);next();}});
  res.statusCode=200;
  res.setHeader=(name,value)=>output.set(name.toLowerCase(),value);
  res.hasHeader=name=>output.has(name.toLowerCase());
  res.writeHead=(status,fields={})=>{res.statusCode=status;for(const [k,v] of Object.entries(fields))res.setHeader(k,v);return res;};
  const finished=once(res,'finish');
  shell.emit('request',{method,url,headers},res);
  await finished;
  return {status:res.statusCode,cookie:output.get('set-cookie')?.split(';')[0],body:Buffer.concat(chunks).toString()};
}
const a=(await request('GET','/')).cookie, b=(await request('GET','/index.html')).cookie;
assert(a && b && a!==b);
const destination={'x-destination':'https://example.com'};
assert.equal((await request('POST','/route',null,{...destination,'x-novix-session':crypto.randomUUID()})).status,403);
const created=await request('POST','/route',a,destination);
assert.equal(created.status,200);
const route={'x-route':JSON.parse(created.body).cap};
for(const path of ['/committed','/heartbeat','/release'])assert.equal((await request('POST',path,b,route)).status,403);
assert.equal((await request('POST','/heartbeat',a,route)).status,204);
assert.equal((await request('POST','/release',a,route)).status,204);
assert.equal((await request('POST','/heartbeat',a,route)).status,410);
console.log('PASS: shell-issued cookies, route creation, three ownership checks, renewal and release.');
for(const size of [10,25,50]){
  const owners=await Promise.all(Array.from({length:size},async()=>(await request('GET','/')).cookie));
  const grants=await Promise.all(owners.map(owner=>request('POST','/route',owner,destination)));
  assert(grants.every(r=>r.status===200));
  const caps=grants.map(r=>JSON.parse(r.body).cap);
  assert.equal(new Set(caps).size,size);
  await Promise.all(owners.map(async(owner,i)=>{
    const route={'x-route':caps[i]};
    assert.equal((await request('POST','/heartbeat',owners[(i+1)%size],route)).status,403);
    assert.equal((await request('POST','/heartbeat',owner,route)).status,204);
    assert.equal((await request('POST','/release',owner,route)).status,204);
  }));
  console.log('PASS:',size,'concurrent synthetic shell sessions (no upstream or media traffic)');
}
