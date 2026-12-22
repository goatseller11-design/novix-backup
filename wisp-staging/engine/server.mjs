import http from 'node:http';
import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {server as wisp, logging} from '@mercuryworkshop/wisp-js/server';
import {address,origin,relayOptions,validUpgrade} from './policy.mjs';
const root=dirname(fileURLToPath(import.meta.url));
const options=relayOptions();
for(const key of Object.keys(options)) {
  if (!(key in wisp.options)) throw new Error(`Unsupported Wisp policy option: ${key}`);
}
Object.assign(wisp.options,options);
logging.set_level(logging.WARN);
const assets=new Map();
function add(url,file,type){assets.set(url,{bytes:readFileSync(join(root,file)),type});}
for(const file of ['index.html','client.js','sw.js'])
  add(file==='index.html'?'/':'/'+file,'public/'+file,file.endsWith('html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8');
for(const [prefix,pkg,files] of [
  ['scramjet','scramjet',['scramjet.js','scramjet.wasm']],
  ['controller','scramjet-controller',['controller.api.js','controller.inject.js','controller.sw.js']],
  ['transport','libcurl-transport',['index.mjs']]
]) for(const file of files)add('/'+prefix+'/'+file,'node_modules/@mercuryworkshop/'+pkg+'/dist/'+file,file.endsWith('.wasm')?'application/wasm':'text/javascript; charset=utf-8');
const server=http.createServer((req,res)=>{
  if(req.headers.host!==address||req.method!=='GET')return res.writeHead(404).end();
  if(req.url==='/health')return res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'}).end('ok');
  const asset=assets.get(req.url);
  if(!asset)return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':asset.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin'}).end(asset.bytes);
});
let connections=0;
server.on('upgrade',(req,socket,head)=>{
  if(!validUpgrade(req)||connections>=8)return socket.destroy();
  connections++;socket.once('close',()=>connections--);
  socket.on('error',()=>socket.destroy());
  try{wisp.routeRequest(req,socket,head);}catch{socket.destroy();}
});
server.on('error',e=>{console.error('Preview failed:',e.message);process.exitCode=1;});
server.listen(18975,'127.0.0.1',()=>console.log(`Private reference: ${origin}/`));
