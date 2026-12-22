import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizeLocalForm,normalizeTextForm} from '../runtime/isolation/fixture-http-route.mjs';
import {createUpstreamHTTP} from '../runtime/isolation/upstream-http.mjs';
import {EventEmitter} from 'node:events';

test('JSON API requests require the allocated destination',()=>{
 const route={upstream:'https://example.com'};
 const post=url=>authorizeLocalForm(route,{url,method:'POST',headers:[['Content-Type','application/json; charset=UTF-8']]});
 assert.equal(post(route.upstream+'/api'),'same-site');
 assert.equal(post('https://other.example/api'),null);
});

test('media range survives CORS and opening timeout ends at headers',async()=>{
 const route={upstream:'https://example.com',workspace:'w',id:'r'};
 let sent,deadline,idle;
 const broker=createUpstreamHTTP({registry:{authorize:()=>route},timeoutMs:50,resolve:async()=>'93.184.215.14',dial:(_,options,cb)=>{
  sent=options.headers;deadline=options.signal;
  const req=new EventEmitter();
  req.end=()=>cb({statusCode:206,headers:{'access-control-allow-origin':route.upstream},rawHeaders:[],setTimeout:ms=>{idle=ms;}});
  return req;
 }});
 const request={workspace:'w',routeID:'r',url:'https://cdn.example.com/movie',publicCORS:true,userAgent:'Novix test browser',headers:[['Range','bytes=200-'],['User-Agent','untrusted']]};
 const result=await broker.request(request);
 assert.equal(sent['user-agent'],'Novix test browser');assert.equal(sent.range,'bytes=200-');assert.equal(sent.cookie,undefined);assert.equal(result.status,206);
 await new Promise(resolve=>setTimeout(resolve,80));assert.equal(deadline.aborted,false);assert.equal(idle,50);
 await assert.rejects(broker.request({...request,headers:[['Range','bytes=1-3,7-9']]}));
});

test('committed documents may use same-site cookies on same-origin reads only',()=>{
 const route={upstream:'https://example.com'};
 const get={url:'https://example.com/choice',method:'GET'};
 assert.equal(authorizeLocalForm(route,get),'cross-site-navigation');
 assert.equal(authorizeLocalForm(route,get,true),'same-site');
 assert.equal(authorizeLocalForm(route,{...get,url:'https://other.example/choice'},true),'cross-site-navigation');
});

test('document cookie choices survive route handoff while HttpOnly stays server side',async()=>{
 const first={workspace:'a',id:'a',upstream:'https://example.com'};
 const next={...first,workspace:'b',id:'b'};
 const broker=createUpstreamHTTP({registry:{authorize:(_,id)=>id==='a'?first:next},
  resolve:async()=>'93.184.215.14',dial:(_,options,done)=>{
   const req=new EventEmitter();req.end=()=>done({statusCode:200,rawHeaders:[],headers:{'set-cookie':['session=private; HttpOnly; Secure','choice=old; Secure; Path=/']}});return req;
  }});
 const url=first.upstream+'/';
 const response=await broker.request({workspace:'a',routeID:'a',url,cookieContext:'same-site'});
 assert.equal(response.headers.length,1);assert.match(response.headers[0][1],/^choice=old/);
 broker.syncDocumentCookies(first,url,['choice=decline; Secure; Path=/','session=replacement; Secure']);
 broker.moveCookies(first,next);
 const visible=broker.syncDocumentCookies(next,url);
 assert.equal(visible.length,1);assert.match(visible[0],/^choice=decline/);
 assert.match(broker.socketCookie(next,new URL(url)),/session=private/);
 const fillers=Array.from({length:126},(_,index)=>'slot'+index+'=1; Secure; Path=/');
 broker.syncDocumentCookies(next,url,fillers);
 broker.syncDocumentCookies(next,url,['choice=accept; Secure; Path=/','overflow=1; Secure']);
 const capped=broker.syncDocumentCookies(next,url);
 assert.equal(capped.length,127);
 assert.ok(capped.some(value=>value.startsWith('choice=accept;')));
 assert.ok(!capped.some(value=>value.startsWith('overflow=')));
 assert.match(broker.socketCookie(next,new URL(url)),/session=private/);
 assert.throws(()=>broker.syncDocumentCookies(next,'https://elsewhere.com/',[]));
 broker.releaseWorkspace('b');assert.deepEqual(broker.syncDocumentCookies(next,url),[]);
});

test('text-only consent FormData survives reconstruction, file fields are rejected',async()=>{
 const form=new FormData();form.append('optional','decline');
 const pack=async form=>{const message=new Response(form);return normalizeTextForm(message.headers.get('content-type'),Buffer.from(await message.arrayBuffer()));};
 const result=await pack(form);
 assert.equal((await new Response(result.body,{headers:{'content-type':result.type}}).formData()).get('optional'),'decline');
 form.append('file',new Blob(['example']),'example.txt');
 await assert.rejects(pack(form));
});

test('transport retries only local admission failures on reads',async t=>{
 const {FixtureTransport}=await import('../runtime/bridge/fixture-transport.mjs');
 t.mock.method(globalThis,'fetch');
 const prior=globalThis.location;
 globalThis.location=new URL('http://localhost');
 t.after(()=>{if(prior===undefined)delete globalThis.location;else globalThis.location=prior;});
 const client=new FixtureTransport('a'.repeat(64),{isolated:true});
 const url=new URL('https://example.com/movie');
 const busy=()=>new Response(null,{status:429,headers:{'Retry-After':'1'}});
 const accepted=status=>new Response(null,{headers:{'X-Poxey-Upstream-Response':btoa(JSON.stringify({status,headers:[]}))}});
 const replies=[busy(),accepted(206),accepted(429),busy()];
 globalThis.fetch.mock.mockImplementation(async()=>replies.shift());
 assert.equal((await client.request(url,'GET',null,[])).status,206);
 assert.equal((await client.request(url,'GET',null,[])).status,429);
 await assert.rejects(client.request(url,'POST',null,[]));
 assert.equal(globalThis.fetch.mock.callCount(),4);
});

test('cancelling one DNS waiter preserves the shared lookup for its peer',async()=>{
 const route={workspace:'w',id:'r',upstream:'https://example.com'};
 const controller=new AbortController();
 let lookups=0,finish;
 const broker=createUpstreamHTTP({registry:{authorize:()=>route},resolve:()=>{lookups++;return new Promise(done=>{finish=done;});},
  dial:(_,options,reply)=>{const req=new EventEmitter();req.end=()=>reply({statusCode:200,headers:{},rawHeaders:[]});return req;}});
 const args={workspace:'w',routeID:'r',url:route.upstream};
 const cancelled=broker.request({...args,signal:controller.signal}),other=broker.request(args);
 await Promise.resolve();
 controller.abort();
 await assert.rejects(cancelled,{name:'AbortError'});
 finish('93.184.215.14');
 assert.equal((await other).status,200);
 assert.equal(lookups,1);
 broker.releaseWorkspace('w');
});

test('public CDN redirects require CORS on every same-origin hop',async()=>{
 const route={workspace:'w',id:'r',upstream:'https://example.com'};
 let location='/final',allowFinal=true;
 const paths=[];
 const broker=createUpstreamHTTP({registry:{authorize:()=>route},resolve:async()=>'93.184.215.14',
  dial:(_,options,reply)=>{
   paths.push(options.path);
   assert.equal(options.headers.cookie,undefined);
   const first=options.path==='/start';
   const headers=first?{'access-control-allow-origin':'*',location}:allowFinal?{'access-control-allow-origin':'*'}:{};
   const req=new EventEmitter();req.end=()=>reply({statusCode:first?302:200,headers,rawHeaders:[],destroy(){}});return req;
  }});
 const opts={workspace:'w',routeID:'r',url:'https://cdn.example.com/start',publicCORS:true};
 assert.equal((await broker.request(opts)).status,200);
 assert.deepEqual(paths,['/start','/final']);
 allowFinal=false;await assert.rejects(broker.request(opts),/Cross-origin response denied/);
 location='https://other.example.com/final';await assert.rejects(broker.request(opts),/Cross-origin response denied/);
 assert.equal(paths.at(-1),'/start');
 broker.releaseWorkspace('w');
});

test('CORP same-origin blocks a foreign classic script even with wildcard ACAO',async()=>{
 const route={workspace:'w',id:'r',upstream:'https://page.example'};
 const broker=createUpstreamHTTP({registry:{authorize:()=>route},resolve:async()=>'93.184.215.14',
  dial:(_,options,reply)=>{
   const req=new EventEmitter();
   req.end=()=>reply({statusCode:200,headers:{'access-control-allow-origin':'*','cross-origin-resource-policy':'same-origin'},rawHeaders:[],destroy(){}});
   return req;
  }});
 try{
  await assert.rejects(broker.request({workspace:'w',routeID:'r',url:'https://cdn.example/test.js',publicCORS:true,policy:{mode:'no-cors',destination:'script'}}),/Cross-origin response denied/);
 }finally{broker.releaseWorkspace('w');}
});
