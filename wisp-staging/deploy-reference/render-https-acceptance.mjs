import {X509Certificate} from 'node:crypto';
import {readFileSync} from 'node:fs';
import ipaddr from 'ipaddr.js';
import {getDomain} from 'tldts';

const fields = [
  'SHELL_HOST', 'CONTENT_BASE', 'SHELL_CERT_PATH', 'SHELL_KEY_PATH',
  'CONTENT_CERT_PATH', 'CONTENT_KEY_PATH', 'TESTER_CIDR', 'SHELL_PORT', 'CONTENT_PORT'
];
const config = Object.fromEntries(fields.map(name => [name, process.env[name]]));
for (const name of fields) {
  if (!config[name]) throw Error('Missing '+name);
}

config.EDGE_PORT=process.env.EDGE_PORT||'443';
if(!/^[1-9]\d{0,4}$/.test(config.EDGE_PORT)||Number(config.EDGE_PORT)>65535||
   [config.SHELL_PORT,config.CONTENT_PORT].includes(config.EDGE_PORT))throw Error('Invalid HTTPS listener port');
fields.push('EDGE_PORT');

const hostname = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const registrable = [config.SHELL_HOST, config.CONTENT_BASE].map(host => {
  if (!hostname.test(host) || host.length > 210) throw Error('Invalid public hostname');
  const domain = getDomain(host, {allowPrivateDomains:true});
  if (!domain) throw Error('A registrable shell and content site is required');
  return domain;
});
if (registrable[0] === registrable[1]) throw Error('Shell and content must be separate sites');

for (const name of ['SHELL_CERT_PATH','SHELL_KEY_PATH','CONTENT_CERT_PATH','CONTENT_KEY_PATH']) {
  if (!/^\/[A-Za-z0-9_./+-]+$/.test(config[name])) throw Error('Invalid nginx path for '+name);
}
const ports = [config.SHELL_PORT, config.CONTENT_PORT].map(port => {
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535) throw Error('Invalid loopback port');
  return Number(port);
});
if (ports[0] === ports[1]) throw Error('Shell and content ports must be distinct');
if (!/^[\da-fA-F:.]+\/\d{1,3}$/.test(config.TESTER_CIDR) || ipaddr.parseCIDR(config.TESTER_CIDR)[1] === 0) {
  throw Error('A restricted tester CIDR is required');
}
function certificate(path) {
  const cert = new X509Certificate(readFileSync(path));
  const now = Date.now();
  if (now < Date.parse(cert.validFrom) || now >= Date.parse(cert.validTo)) throw Error('Certificate is outside its validity period');
  return cert;
}
const shell = certificate(config.SHELL_CERT_PATH);
const content = certificate(config.CONTENT_CERT_PATH);
if (!shell.checkHost(config.SHELL_HOST, {subject:'never'})) throw Error('Certificate does not cover the shell');
const probe = 'novix-hostname-probe.'+config.CONTENT_BASE;
const wildcard = '*.'+config.CONTENT_BASE;
if (content.checkHost(probe, {subject:'never',partialWildcards:false}) !== wildcard) {
  throw Error('Certificate must cover the wildcard content namespace');
}
const template = readFileSync(new URL('./https-acceptance.nginx.template', import.meta.url), 'utf8');
process.stdout.write(template.replace(new RegExp('\\b('+fields.join('|')+')\\b','g'), name => config[name]));
