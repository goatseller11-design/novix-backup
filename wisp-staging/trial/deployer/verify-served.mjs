import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const expected=JSON.parse(readFileSync(process.argv[2],'utf8'));
const shell='127.0.0.1:19876';
function request(authority,path,method='GET',headers={}){
  const {port}=new URL('http://'+authority);
  return new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port,path,method,headers:{...headers,Host:authority}},res=>{
      const chunks=[];
      res.on('error',reject);
      res.on('data',c=>chunks.push(c));
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,bytes:Buffer.concat(chunks)}));
    });
    req.setTimeout(15000,()=>req.destroy(Error('Staging request timed out')));
    req.on('error',reject);req.end();
  });
}
function match(file,response){
  assert.equal(response.status,200);
  assert.equal(createHash('sha256').update(response.bytes).digest('hex'),expected[file],file+' differs from the selected update');
}
const home=await request(shell,'/');
match('public/index.html',home);
match('public/novix.js',await request(shell,'/novix.js'));
const headers={cookie:home.headers['set-cookie'][0].split(';')[0],origin:'http://'+shell,'x-novix-shell':'1'};
const route=await request(shell,'/route','POST',{...headers,'x-destination':'https://example.com'});
assert.equal(route.status,200);
const {origin,cap}=JSON.parse(route.bytes);
try{
  assert.match(origin,/^http:\/\/r-[0-9a-f-]+\.novix\.localhost:19877$/);
  match('engine/session-client.js',await request(new URL(origin).host,'/session-client.js'));
}finally{
  const release=await request(shell,'/release','POST',{...headers,'x-route':cap});
  assert.equal(release.status,204);
}
console.log('All three live file hashes matched the selected update.');
