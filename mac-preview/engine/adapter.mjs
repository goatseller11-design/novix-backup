import {NovixRelay} from './relay.mjs';
import {WebSocketServer} from 'ws';
import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {server as wisp, logging} from '@mercuryworkshop/wisp-js/server';
import {browsingOptions} from './browsing-policy.mjs';
import {WispTCPSocket} from './wisp-tcp.mjs';
import {gzipSync} from 'node:zlib';
import {packagedBrotli} from './packed-assets.mjs';
import {createHash} from 'node:crypto';
const root=dirname(fileURLToPath(import.meta.url));
const options=browsingOptions();
for(const key of Object.keys(options)) {
  if (!(key in wisp.options)) throw new Error(`Unsupported Wisp policy option: ${key}`);
}
Object.assign(wisp.options,options);
// Wisp diagnostic logs can include destination hostnames.
logging.set_level(logging.NONE);
const assets=new Map();
function add(url,file,type){
  let source=readFileSync(join(root,file));
  // Controller 0.1.0 decodes every injected copy of the rewriter one byte
  // at a time. Keep its exact expression for older engines. An upstream
  // change automatically falls back to the installed bundle, left intact.
  if(url==='/controller/controller.inject.js'){
    const fallback='Uint8Array.from(atob(self.WASM),e=>e.charCodeAt(0))';
    const native='(typeof Uint8Array.fromBase64==="function"?Uint8Array.fromBase64(self.WASM):'+fallback+')';
    source=Buffer.from(source.toString('utf8').replace(fallback,native));
  }
  const bytes=url==='/transport/index.mjs'
    ? Buffer.concat([readFileSync(join(root,'relay-client-prefix.js')),source])
    : source;
  const packaged=/^\/(scramjet|controller|transport)\//.test(url);
  // Compress the route bootstrap without caching it across sessions.
  const compressible=packaged||url==='/session-client.js';
  const gzip=compressible?gzipSync(bytes,{level:4}):null;
  const br=compressible?packagedBrotli(bytes):null;
  const etag=packaged?'W/"'+createHash('sha256').update(bytes).digest('base64url')+'"':null;
  assets.set(url,{bytes,type,gzip,br,etag});}
for(const file of ['index.html','client.js','sw.js'])
  add(file==='index.html'?'/':'/'+file,'public/'+file,file.endsWith('html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8');
for(const [prefix,pkg,files] of [
  ['scramjet','scramjet',['scramjet.js','scramjet.wasm']],
  ['controller','scramjet-controller',['controller.api.js','controller.inject.js','controller.sw.js']],
  ['transport','libcurl-transport',['index.mjs']]
]) for(const file of files)add('/'+prefix+'/'+file,'node_modules/@mercuryworkshop/'+pkg+'/dist/'+file,file.endsWith('.wasm')?'application/wasm':'text/javascript; charset=utf-8');

add('/session-client.js','session-client.js','text/javascript');
add('/','session.html','text/html; charset=utf-8');
// This origin serves only two content-addressed public engine assets. Credentials, relay
// capabilities and destination responses never enter the shared browser cache.
const transport = assets.get('/transport/index.mjs');
export const transportPath = '/transport/' + createHash('sha256').update(transport.bytes).digest('hex') + '.mjs';
const wasm=assets.get('/scramjet/scramjet.wasm');
export const wasmPath='/transport/'+createHash('sha256').update(wasm.bytes).digest('hex')+'.wasm';
export function servePublicTransport(req, res) {
 const asset=req.url===transportPath?transport:req.url===wasmPath?wasm:null;
 if (req.method !== 'GET' || !asset) return res.writeHead(404).end();
 res.setHeader('Access-Control-Allow-Origin', '*');
 res.setHeader('Timing-Allow-Origin', '*');
 res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
 return serveAsset(req, res, asset, 'public, max-age=31536000, immutable');
}

export function serveEngine(req,res,transportURL,wasmURL){
 const asset=assets.get(new URL(req.url,'http://localhost').pathname);
 if(req.method!=='GET'||!asset)return res.writeHead(404).end();
 if (transportURL && asset === assets.get('/')) {
   let html = asset.bytes.toString('utf8').replace('/transport/index.mjs', transportURL);
   if(wasmURL)html=html.replace('<title>', '<meta name="novix-wasm" content="'+wasmURL+'"><title>');
   return res.writeHead(200, {'Content-Type':asset.type, 'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}).end(html);
 }
 return serveAsset(req,res,asset,'private, max-age=0, must-revalidate');
}
function serveAsset(req,res,asset,cachePolicy){
 const headers={'Content-Type':asset.type,'Referrer-Policy':'no-referrer','Cache-Control':'no-store'};
 if(!asset.gzip)return res.writeHead(200,headers).end(asset.bytes);
 headers.Vary='Accept-Encoding';
 if(asset.etag){
   headers['Cache-Control']=cachePolicy;
   headers.ETag=asset.etag;
   if((req.headers['if-none-match']||'').split(',').some(tag=>tag.trim()===asset.etag))
     return res.writeHead(304,headers).end();
 }
 const weights=new Map();
 for(const token of (req.headers['accept-encoding']||'').toLowerCase().split(',')){
   const match=token.trim().match(/^(br|gzip|identity)(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/);
   if(match)weights.set(match[1],Number(match[2]??1));
 }
 const encoding=['br','gzip','identity'].sort((a,b)=>(weights.get(b)??(b==='identity'?1:0))-(weights.get(a)??(a==='identity'?1:0)))[0];
 if((weights.get(encoding)??(encoding==='identity'?1:0))===0)return res.writeHead(406,headers).end();
 if(encoding!=='identity')headers['Content-Encoding']=encoding;
 return res.writeHead(200,headers).end(encoding==='identity'?asset.bytes:asset[encoding]);
}
// Select the public protocol name only. The second offered token proves
// possession of the shell grant and must never be echoed in the response.
const relayServer=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:2*1024*1024,
  handleProtocols:offered=>offered.has('novix-wisp-v1') && 'novix-wisp-v1'});
export function openRelay(req,socket,head){
  relayServer.handleUpgrade(req,socket,head,async ws=>{
    ws.binaryType='arraybuffer';
    try {
      const connection=new NovixRelay(ws,'/wisp/',{
        TCPSocket:WispTCPSocket,wisp_version:1
      });
      await connection.setup();
      await connection.run();
    } catch { ws.close(); }
  });
}
