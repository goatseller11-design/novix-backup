import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {distinctSites} from '../runtime/isolation/sites.mjs';
const [shell,base,output,...extra]=process.argv.slice(2);
if(!output||extra.length||!distinctSites(shell,base)||shell!==shell.toLowerCase()||base!==base.toLowerCase()||base.length>216)
  throw Error('Pass a lowercase shell host, a separate registrable content domain and a new output directory.');
const folder=resolve(output);
const template=readFileSync(new URL('./edge.template',import.meta.url),'utf8');
const nginx=template.replaceAll('SHELL_HOST',shell).replaceAll('CONTENT_BASE',base);
const env=[
  'NODE_ENV=production',
  'NOVIX_SHELL_PORT=18976',
  'NOVIX_CONTENT_PORT=18977',
  'NOVIX_HTTPS_SHELL=https://'+shell,
  'NOVIX_CONTENT_DOMAIN='+base,
  'NOVIX_CHAT_DATA_DIR=/var/lib/novix-private',
  'NOVIX_TRUST_EDGE=1',''
].join('\n');
mkdirSync(folder,{mode:0o700});
for(const [filename,body] of [['novix.conf',nginx],['novix.env',env]]) {
  writeFileSync(join(folder,filename),body,{mode:0o600,flag:'wx'});
}
console.log('Created the local configuration. No services were started.');
