import test from 'node:test';
import assert from 'node:assert/strict';
import {allowedHosts,relayOptions,validUpgrade,address,origin} from '../policy.mjs';
test('public test hosts only',()=>{
  for(const host of ['www.youtube.com','rr1.googlevideo.com','en.wikipedia.org','example.com'])assert.ok(allowedHosts.test(host));
  for(const host of ['localhost','127.0.0.1','169.254.169.254','metadata.google.internal','youtube.com.evil.test','notyoutube.com','evil.test'])assert.ok(!allowedHosts.test(host));
});
test('relay limits are explicit',()=>{
  const p=relayOptions();assert.deepEqual(p.port_whitelist,[443]);
  for(const k of ['allow_direct_ip','allow_private_ips','allow_loopback_ips','allow_udp_streams','parse_real_ip'])assert.equal(p[k],false);
  assert.ok(p.stream_limit_total>0 && p.stream_limit_per_host>0);
});
test('reject cross-origin, wrong host and wrong path upgrades',()=>{
  const req={url:'/wisp/',headers:{host:address,origin,upgrade:'websocket'}};
  assert.equal(validUpgrade(req),true);
  assert.equal(validUpgrade({...req,url:'/else'}),false);
  for(const [k,v] of [['host','other.test'],['origin','https://other.test'],['upgrade','h2c']])assert.equal(validUpgrade({...req,headers:{...req.headers,[k]:v}}),false);
});
