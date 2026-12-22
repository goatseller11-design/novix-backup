import {createHash} from 'node:crypto';
import test from 'node:test';
import {readContent} from './read-content.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const shell='http://127.0.0.1:'+(process.env.NOVIX_SHELL_PORT||8780);
test('shell and disabled provider',async()=>{
  assert.match(await (await fetch(shell)).text(),/Cloud AI is disabled/);
  assert.equal((await fetch(shell+'/api/assistant/chat',{method:'POST'})).status,403);
});
test('allocation requires a shell-origin request',async()=>{
  for(const origin of ['', 'http://localhost:8781']){
    const r=await fetch(shell+'/route',{method:'POST',headers:{Origin:origin,'X-Novix-Shell':'1','X-Destination':'https://example.com'}});
    assert.equal(r.status,403);
  }
});
test('catalog serves unique uploaded games with matching entry files and cover art',async()=>{
  const games=await (await fetch(shell+'/catalog.json')).json();
  const inventory=JSON.parse(await readFile(new URL('../evidence/uploaded-games.json',import.meta.url)));
  const accepted=inventory.filter(entry=>!entry.excluded);
  assert.equal(games.length,accepted.length);
  assert.equal(new Set(games.map(game=>game.title.toLowerCase())).size,games.length);
  const entries=new Map(accepted.map(entry=>['upload-'+entry.id,entry]));
  for(const game of games){
    const entry=entries.get(game.id);
    assert.equal('games'+game.url,entry.selected);
    const bytes=await readFile(new URL('../'+entry.selected,import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
    if(game.cover){
      const image=await readFile(new URL('../public'+game.cover,import.meta.url));
      assert.equal(image.toString('ascii',8,12),'WEBP');
    }
  }
  const config=await (await fetch(shell+'/preview-config.json')).json();
  const target=await fetch(config.gameOrigin+games[0].url,{redirect:'manual'});
  const player=new URL(target.headers.get('location'));
  const launch=await readContent(player.href);
  assert.equal(launch.status,200);
  const hosted=await readFile(new URL('../games/hosted/'+games[0].id+'/index.html',import.meta.url));
  assert.deepEqual(Buffer.from(await launch.arrayBuffer()),hosted);
});
test('uploaded and active reference HTML are retained',async()=>{
  const r=await fetch(shell+'/reference');
  const bytes=Buffer.from(await r.arrayBuffer());
  assert.deepEqual(bytes,await readFile(new URL('../reference/Novix_Browser_UI.html',import.meta.url)));
});
