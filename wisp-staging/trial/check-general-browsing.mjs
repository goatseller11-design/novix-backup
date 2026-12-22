import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {publicDestination,browsingOptions} from '../engine/browsing-policy.mjs';
import {resolvePublicHost} from '../runtime/security.mjs';
const sites='youtube.com google.com tiktok.com wikipedia.org reddit.com bing.com duckduckgo.com ebay.com github.com archive.org mozilla.org nasa.gov bbc.com apple.com microsoft.com python.org npmjs.com stackoverflow.com weather.gov w3.org'.split(' ');
const ui=readFileSync(new URL('../public/novix.js',import.meta.url),'utf8');
const context=vm.createContext({URL,prefs:{search:'DuckDuckGo'}});
vm.runInContext(ui.slice(ui.indexOf('function httpUrl('),ui.indexOf('function current(')),context);
for(const host of sites){
  assert(publicDestination(host));
  assert.equal(context.address(host),'https://'+host+'/');
}
assert.equal(context.address('github.com:443/topics'),'https://github.com/topics');
assert.equal(new URL(context.address('github.com issues')).searchParams.get('q'),'github.com issues');
for(const host of ['localhost','127.0.0.1','work.internal','home.arpa','a.local','hidden.onion']) assert(!publicDestination(host));
for(const ip of ['::1','::ffff:10.0.0.1','169.254.169.254','fc00::1']){
  await assert.rejects(resolvePublicHost('mixed.example.net',async()=>[{address:'1.1.1.1'},{address:ip}]));
}
assert.equal(await resolvePublicHost('public.example.net',async()=>[{address:'1.1.1.1'}]),'1.1.1.1');
assert.deepEqual(browsingOptions().port_whitelist,[443]);
await assert.rejects(browsingOptions().dns_method('a.internal'));
console.log('PASS: 20 address/policy cases, default port, search, reserved hosts and mixed DNS answers. Offline only.');
