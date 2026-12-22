// Run from the extracted package after both npm installs. No network, no user state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
import {distinctSites} from '../runtime/isolation/sites.mjs';
import {isPublicIP} from '../runtime/security.mjs';
import {publicDestination} from '../engine/browsing-policy.mjs';
import {transportPath,wasmPath} from '../engine/adapter.mjs';
import {DatabaseSync} from 'node:sqlite';
const root=fileURLToPath(new URL('../',import.meta.url));
const source=relative=>fs.readFileSync(path.join(root,relative),'utf8');
const exists=relative=>assert(fs.statSync(path.join(root,relative)).isFile(),relative);
assert(Number(process.versions.node.split('.')[0])>=24);
const db=new DatabaseSync(':memory:');db.exec('SELECT 1');db.close();
assert(transportPath.endsWith('.mjs')&&wasmPath.endsWith('.wasm'));
assert.equal((await sharp(path.join(root,'public/wallpaper.jpeg')).metadata()).format,'jpeg');
for(const file of ['welcome.html','index.html','novix-access.css','novix-information.html','novix-access.js','novix-chat.js','novix.js','inter-latin.woff2'])exists('public/'+file);
const games=JSON.parse(source('public/catalog.json'));
assert.equal(games.length,843);
assert.equal(new Set(games.map(g=>g.id)).size,843);
for(const game of games){
  assert.match(game.id,/^upload-[0-9]+$/);assert.match(game.cover,/^\/game-covers\/[a-zA-Z0-9_.-]+$/);
  assert.match(game.url,/^\/uploads\/[^/]+\/[^/]+\.html(-a)?$/);assert(!game.url.includes('..'));
  exists('public'+game.cover);exists('games'+game.url);
}
for(const id of [0,112,114])exists('games/hosted/upload-'+id+'/index.html');
for(const ip of ['127.0.0.1','::1','10.0.0.1','172.16.0.1','192.168.0.1','169.254.169.254','::ffff:127.0.0.1'])assert(!isPublicIP(ip));
for(const host of ['localhost','local.test','x.internal','x.local','127.0.0.1'])assert(!publicDestination(host));
assert(!distinctSites('one.example.org','two.example.org'));
assert(!distinctSites('one.example.co.uk','two.example.co.uk'));
assert(distinctSites('one.example.org','two.example.net'));
console.log('PASS Node '+process.versions.node+', SQLite, image decoder, engine, 843 games and covers, destination checks and origin separation.');
