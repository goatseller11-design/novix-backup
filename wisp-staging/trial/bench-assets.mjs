import assert from 'node:assert/strict';
import {brotliDecompressSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {serveEngine,servePublicTransport,transportPath} from '../engine/adapter.mjs';
function get(url, encoding, tag=''){
  let headers,status,body;
  const req={method:'GET',url,headers:{'accept-encoding':encoding,'if-none-match':tag}};
  serveEngine(req,{writeHead(code,fields){status=code;headers=fields;return this},end(data){body=data}});
  return {status,headers,body};
}
let gzip=0,br=0;
for(const path of ['/controller/controller.api.js','/controller/controller.inject.js','/controller/controller.sw.js','/scramjet/scramjet.wasm','/scramjet/scramjet.js','/transport/index.mjs']){
  const plain=get(path,''), compressed=get(path,'gzip'), preferred=get(path,'gzip, br');
  assert.deepEqual(plain.body,gunzipSync(compressed.body));
  assert.deepEqual(plain.body,brotliDecompressSync(preferred.body));
  assert.equal(get(path,'br;q=0,gzip').headers['Content-Encoding'],'gzip');
  const warm=get(path,'br',preferred.headers.ETag);
  assert.equal(warm.status,304);assert.equal(warm.body,undefined);
  assert.equal(get(path,'br','W/"outdated"').status,200);
  gzip+=compressed.body.length;br+=preferred.body.length;
}
for(const path of ['/','/sw.js','/session-client.js'])assert.equal(get(path,'br').headers['Cache-Control'],'no-store');
console.log({gzip,br,validatedRepeatBodyBytes:0});

const plainTransport=get('/transport/index.mjs','').body;
assert.equal(transportPath,'/transport/'+createHash('sha256').update(plainTransport).digest('hex')+'.mjs');
function publicGet(url){
  const result={headers:{}};
  servePublicTransport({method:'GET',url,headers:{'accept-encoding':'br'}},{
    setHeader(k,v){result.headers[k]=v},
    writeHead(code,headers){result.status=code;Object.assign(result.headers,headers);return this},
    end(body){result.body=body}
  });
  return result;
}
const shared=publicGet(transportPath);
assert.equal(shared.status,200);
assert.deepEqual(brotliDecompressSync(shared.body),plainTransport);
assert.match(shared.headers['Cache-Control'],/immutable/);
assert.equal(shared.headers['Access-Control-Allow-Origin'],'*');
assert.equal(shared.headers['Set-Cookie'],undefined);
for(const path of ['/','/route','/wisp/','/novix-chat/api','/transport/index.mjs','/sw.js'])
  assert.equal(publicGet(path).status,404);
console.log('PASS content hash, decoded module integrity and static-origin allowlist');
