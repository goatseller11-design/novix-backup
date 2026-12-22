import test from 'node:test';
import {readContent} from './read-content.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createAdmission} from '../runtime/isolation/admission.mjs';
import {createRouteLease} from '../runtime/isolation/route-lease.mjs';
import {createUpstreamHTTP} from '../runtime/isolation/upstream-http.mjs';
import {EventEmitter} from 'node:events';

test('100 simulated owners, 256 reservations, eight per owner, and idempotent releases',()=>{
 const take=createAdmission(256,8), releases=[];
 for(let n=0;n<100;n++)releases.push(take(n));
 for(let n=0;n<156;n++)releases.push(take(n%100));
 assert.ok(releases.every(Boolean));assert.equal(take(200),null);
 releases.forEach(release=>{release();release();});
 for(let n=0;n<8;n++)assert.ok(take('one'));
 assert.equal(take('one'),null);assert.ok(take('another'));
});

test('60 second abandonment, renewal and cleanup run once',()=>{
 let time=0,closed=0;
 const lease=createRouteLease({now:()=>time,onExpire:()=>closed++,schedule:()=>0,unschedule:()=>{}});
 time=59999;assert.ok(lease.renew());time+=60000;
 assert.equal(lease.check(),false);assert.equal(lease.renew(),false);lease.close();assert.equal(closed,1);
});

test('cookie handoff keeps domain scope, excludes other tabs, and clears on release',async()=>{
 const route=(workspace,upstream)=>({workspace,id:workspace,upstream});
 const first=route('a','https://consent.example.com'),next=route('b','https://www.example.com'),other=route('c',next.upstream);
 const records=[first,next,other];let headers;
 const broker=createUpstreamHTTP({registry:{authorize:(w,id)=>records.find(r=>r.workspace===w&&r.id===id)},resolve:async()=>'93.184.215.14',dial:(_,options,callback)=>{
   headers=options.headers;
   const req=new EventEmitter();req.end=()=>callback({statusCode:200,headers:{'set-cookie':['choice=1; Domain=example.com; Secure; HttpOnly; SameSite=Lax','onlyHere=1; Secure; HttpOnly']},rawHeaders:[]});return req;
 }});
 await broker.request({workspace:'a',routeID:'a',url:first.upstream,language:'fr-FR',cookieContext:'same-site'});
 assert.equal(headers['accept-language'],'fr-FR');broker.moveCookies(first,next);
 assert.equal(broker.socketCookie(next,new URL(next.upstream)),'choice=1');
 assert.equal(broker.socketCookie(other,new URL(other.upstream)),'');
 broker.releaseWorkspace('b');assert.equal(broker.socketCookie(next,new URL(next.upstream)),'');broker.releaseWorkspace('a');
});

test('live admission, engine compression and release with nine lightweight route requests',async()=>{
 const url='http://127.0.0.1:'+(process.env.NOVIX_SHELL_PORT||8780),session=randomUUID(), headers={Origin:url,'X-Novix-Shell':'1','X-Novix-Session':session,'X-Destination':'https://example.com'};
 const post=(path,h={})=>fetch(url+path,{method:'POST',headers:{...headers,...h}});
 const leases=[];
 try{
   for(let n=0;n<8;n++){const r=await post('/route');assert.equal(r.status,200);leases.push(await r.json());}
   assert.equal((await post('/route')).status,429);
   const route=leases[0];const bundle=route.origin+'/scramjet/scramjet.wasm';
   const raw=await readContent(bundle),zip=await readContent(bundle,'gzip');
   assert.equal(zip.headers.get('content-encoding'),'gzip');assert.ok(+zip.headers.get('content-length')<+raw.headers.get('content-length'));
   assert.deepEqual(Buffer.from(await zip.arrayBuffer()),Buffer.from(await raw.arrayBuffer()));
   assert.equal((await post('/release',{'X-Route':route.cap})).status,204);
   assert.equal((await post('/heartbeat',{'X-Route':route.cap})).status,410);
 }finally{await Promise.all(leases.map(r=>post('/release',{'X-Route':r.cap})));}
});
