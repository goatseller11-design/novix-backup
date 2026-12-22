import http from 'node:http';
import {gunzipSync} from 'node:zlib';

// Browser engines resolve *.localhost to loopback. Node's OS resolver may not.
export async function readContent(url,encoding='identity'){
 const target=new URL(url);
 if(target.protocol!=='http:'||!(target.hostname==='localhost'||target.hostname.endsWith('.localhost')))throw Error('Expected local content origin');
 const response=await new Promise((resolve,reject)=>{
  http.get(url,{family:4,lookup:(_name,_options,done)=>done(null,'127.0.0.1',4),headers:{'accept-encoding':encoding}},resolve).once('error',reject);
 });
 const chunks=[];for await(const chunk of response)chunks.push(chunk);
 const body=Buffer.concat(chunks);
 return new Response(response.headers['content-encoding']==='gzip'?gunzipSync(body):body,{status:response.statusCode,headers:response.headers});
}
