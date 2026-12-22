// The filename changes with the exact bytes of the installed dependency.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {brotliCompressSync,brotliDecompressSync,constants} from 'node:zlib';
export function packedFile(bytes){
  const digest=createHash('sha256').update(bytes).digest('hex');
  return new URL('./precompressed/'+digest+'.br',import.meta.url);
}
export function packagedBrotli(bytes){
  try {
    const packed=readFileSync(packedFile(bytes));
    if(brotliDecompressSync(packed,{maxOutputLength:bytes.length}).equals(bytes))return packed;
  } catch { /* Missing, outdated or invalid artifact. Serve the installed bytes. */ }
  return brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:5}});
}
