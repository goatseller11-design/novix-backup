// Run after upgrading a bundled dependency. No secrets or network inputs.
import {mkdirSync,writeFileSync} from 'node:fs';
import {brotliCompressSync,constants} from 'node:zlib';
import {serveEngine} from './adapter.mjs';
import {packedFile} from './packed-assets.mjs';
mkdirSync(new URL('./precompressed/',import.meta.url),{recursive:true});
for(const url of ['/transport/index.mjs','/scramjet/scramjet.wasm','/scramjet/scramjet.js','/controller/controller.api.js','/controller/controller.sw.js','/controller/controller.inject.js']){
  serveEngine({url,method:'GET',headers:{}},{
    writeHead(status){if(status!==200)throw Error('Missing package '+url);return this},
    end(bytes){const packed=brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:11}});writeFileSync(packedFile(bytes),packed);console.log(url,packed.length)}
  });
}
