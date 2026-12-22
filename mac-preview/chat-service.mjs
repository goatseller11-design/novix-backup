import {isIP} from 'node:net';
import {WebSocketServer} from 'ws';
import {conversationActions} from './chat-conversations.mjs';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createHash,scrypt,timingSafeEqual,createCipheriv,createDecipheriv} from 'node:crypto';
import {promisify} from 'node:util';
import {mkdirSync,chmodSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const derive=promisify(scrypt);

export function createNovixChat({origin, directory=fileURLToPath(new URL('./data/novix-chat/',import.meta.url))}) {
  origin=new URL(origin).origin;
  const secure=origin.startsWith('https:');

  if(!secure&&!['127.0.0.1','localhost'].includes(new URL(origin).hostname))
    throw Error('Chat requires HTTPS outside local preview');

  mkdirSync(directory,{recursive:true,mode:0o700});
  chmodSync(directory,0o700);

  const database=path.join(directory,'chat.sqlite');
  const db=new DatabaseSync(database);
  chmodSync(database,0o600);

  db.exec([
    'PRAGMA journal_mode=WAL;',
    'PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;',
    'CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,username TEXT COLLATE NOCASE UNIQUE NOT NULL,salt TEXT NOT NULL,password TEXT NOT NULL,bio TEXT DEFAULT "",avatar TEXT DEFAULT "👤",dm INTEGER DEFAULT 0,seen INTEGER DEFAULT 0);',
    'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user INTEGER REFERENCES users(id) ON DELETE CASCADE,expires INTEGER);',
    'CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,sender INTEGER REFERENCES users(id),recipient INTEGER REFERENCES users(id),body TEXT NOT NULL,created INTEGER NOT NULL,edited INTEGER DEFAULT 0);',
    'CREATE TABLE IF NOT EXISTS blocks(owner INTEGER REFERENCES users(id),target INTEGER REFERENCES users(id),PRIMARY KEY(owner,target));',
    'CREATE TABLE IF NOT EXISTS reports(reporter INTEGER,message INTEGER,target INTEGER,body TEXT,reason TEXT,created INTEGER,PRIMARY KEY(reporter,message));',
    'CREATE INDEX IF NOT EXISTS message_recipient ON messages(recipient,id);',
    'CREATE TABLE IF NOT EXISTS chat_user_ids(id INTEGER PRIMARY KEY AUTOINCREMENT);',
    'INSERT OR IGNORE INTO chat_user_ids(id) SELECT MAX(id) FROM users HAVING MAX(id) IS NOT NULL;'
  ].join('\n'));


  /* NOVIX CHAT ENCRYPTION V2 */

  db.exec('PRAGMA secure_delete=ON');
  db.exec('CREATE TABLE IF NOT EXISTS chat_crypto(version INTEGER PRIMARY KEY,check_value TEXT NOT NULL)');

  const keyFile=path.join(directory,'message-key.bin');
  const installed=db.prepare(
    'SELECT check_value FROM chat_crypto WHERE version=1'
  ).get();

  if(!existsSync(keyFile)){
    if(installed)
      throw Error('Chat encryption key missing. Restore the original key.');

    writeFileSync(keyFile,randomBytes(32),{
      mode:0o600,flag:'wx'
    });
  }

  chmodSync(keyFile,0o600);

  const messageKey=readFileSync(keyFile);

  if(messageKey.length!==32)
    throw Error('Invalid chat encryption key');

  function seal(value,context){
    const nonce=randomBytes(12);
    const cipher=createCipheriv('aes-256-gcm',messageKey,nonce);
    cipher.setAAD(Buffer.from(context));

    const encrypted=Buffer.concat([
      cipher.update(value,'utf8'),cipher.final()
    ]);

    return [
      'nv1',
      nonce.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      encrypted.toString('base64')
    ].join(':');
  }

  function unseal(value,context){
    const parts=value.split(':');

    if(parts.length!==4||parts[0]!=='nv1')
      throw Error('Invalid encrypted record');

    const nonce=Buffer.from(parts[1],'base64');
    const tag=Buffer.from(parts[2],'base64');

    if(nonce.length!==12||tag.length!==16)
      throw Error('Invalid encryption metadata');

    const decipher=createDecipheriv(
      'aes-256-gcm',messageKey,nonce
    );

    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(tag);

    return Buffer.concat([
      decipher.update(Buffer.from(parts[3],'base64')),
      decipher.final()
    ]).toString('utf8');
  }

  if(installed){
    if(unseal(installed.check_value,'key-check')!=='novix-chat')
      throw Error('Incorrect encryption key');
  }else{
    db.exec('BEGIN IMMEDIATE');

    try{
      const update=db.prepare(
        'UPDATE messages SET body=? WHERE id=?'
      );

      for(const row of db.prepare(
        'SELECT id,body FROM messages'
      ).all()){
        update.run(seal(row.body,'message'),row.id);
      }

      const reportUpdate=db.prepare(
        'UPDATE reports SET body=?,reason=? WHERE reporter=? AND message=?'
      );

      for(const row of db.prepare(
        'SELECT reporter,message,body,reason FROM reports'
      ).all()){
        reportUpdate.run(
          seal(row.body,'report-body'),
          seal(row.reason,'report-reason'),
          row.reporter,row.message
        );
      }

      db.prepare(
        'INSERT INTO chat_crypto VALUES(1,?)'
      ).run(seal('novix-chat','key-check'));

      db.exec('COMMIT');
    }catch(error){
      db.exec('ROLLBACK');
      throw error;
    }

    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  const localPort=new URL(origin).port;
  const cookie=secure?'__Host-novixchat':localPort==='18976'?'novixchat':'novixchat-'+(localPort||'80');
  const digest=value=>createHash('sha256').update(value).digest('hex');
  const limits=new Map();
  let hashing=0;
  let decoding=0;

  function fail(status,message){
    throw Object.assign(new Error(message),{status});
  }

  function limit(key,max,windowMs){
    const now=Date.now();
    if(limits.size>1000){
      for(const [k,v] of limits)if(v.until<now)limits.delete(k);
    }
    if(limits.size>10000&&!limits.has(key))
      fail(429,'Try again shortly.');

    let entry=limits.get(key);
    if(!entry||entry.until<now){
      entry={count:0,until:now+windowMs};
      limits.set(key,entry);
    }
    if(++entry.count>max)fail(429,'Slow down and try again.');
  }

  function session(req){
    const raw=(req.headers.cookie||'').split(';')
      .map(v=>v.trim()).filter(v=>v.startsWith(cookie+'='));

    if(raw.length!==1)return null;

    const token=raw[0].slice(cookie.length+1);
    if(!/^[a-f0-9]{64}$/.test(token))return null;

    return db.prepare(
      'SELECT u.id,u.username,u.bio,u.avatar,u.dm FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=? AND s.expires>? AND NOT EXISTS (SELECT 1 FROM chat_bans WHERE user=u.id)'
    ).get(digest(token),Date.now())||null;
  }

  function setCookie(res,token,age){
    res.setHeader('Set-Cookie',
      cookie+'='+token+'; Path='+(secure?'/':'/novix-chat/')+'; HttpOnly; SameSite=Strict; Max-Age='+age+
      (secure?'; Secure':''));
  }

  function login(res,id){
    const token=randomBytes(32).toString('hex');

    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());

    db.prepare('INSERT INTO sessions VALUES(?,?,?)')
      .run(digest(token),id,Date.now()+604800000);

    setCookie(res,token,604800);
  }

  async function passwordHash(password,salt){
    if(hashing>=4)fail(429,'Authentication busy. Try again.');
    hashing++;
    try{
      return await derive(password,Buffer.from(salt,'hex'),64);
    }finally{
      hashing--;
    }
  }

  function blocked(a,b){
    return !!db.prepare(
      'SELECT 1 FROM blocks WHERE (owner=? AND target=?) OR (owner=? AND target=?)'
    ).get(a,b,b,a);
  }

  function userId(value){
    const id=Number(value);
    if(!Number.isSafeInteger(id)||id<1)
      fail(400,'Invalid user.');
    return id;
  }

  function text(value,max){
    if(typeof value!=='string'||value.length>max)
      fail(400,'Invalid text.');
    return value.trim();
  }

  async function read(req,maxBytes,multipart){
    if(Number(req.headers['content-length'])>maxBytes)fail(413,'Request too large.');
    let size=0;
    const chunks=[];

    for await(const chunk of req){
      size+=chunk.length;
      if(size>maxBytes)fail(413,'Request too large.');
      chunks.push(chunk);
    }

    try{
      const bytes=Buffer.concat(chunks,size);
      if(!multipart)return JSON.parse(bytes.toString('utf8'));
      const data=await new Response(bytes,{
        headers:{'Content-Type':req.headers['content-type']}
      }).formData();
      const fields=data.get('payload'),file=data.get('photo');
      if([...data.keys()].length!==2||typeof fields!=='string'||Buffer.byteLength(fields)>12_000||
         !(file instanceof Blob)||!file.size||file.size>3_000_000)throw Error();
      const body=JSON.parse(fields);
      if(!body||Array.isArray(body)||body.action!=='send'||Object.hasOwn(body,'photo'))throw Error();
      body.photo=Buffer.from(await file.arrayBuffer());
      return body;
    }catch{
      fail(400,'Invalid request.');
    }
  }

  async function photo(value){
    // Older tabs may still send the original JSON/base64 format.
    if(typeof value==='string'&&value.length<=4_000_000&&/^[A-Za-z0-9+/]+={0,2}$/.test(value))
      value=Buffer.from(value,'base64');
    if(!Buffer.isBuffer(value)||!value.length||value.length>3_000_000)
      fail(400,'Choose a JPEG, PNG or WebP photo under 3 MB.');
    if(decoding>=2) fail(429,'Photo processing is busy. Try again.');
    decoding++;
    try {
      const {default:sharp}=await import('sharp');
      const input=sharp(value,{limitInputPixels:20_000_000,failOn:'warning'});
      const info=await input.metadata();
      if(!['jpeg','png','webp'].includes(info.format)||(info.pages??1)>1) throw Error('Unsupported image.');
      return (await input.rotate().resize(1600,1600,{fit:'inside',withoutEnlargement:true})
        .webp({quality:82}).timeout({seconds:5}).toBuffer()).toString('base64');
    } catch {
      fail(400,'Choose a readable JPEG, PNG or WebP photo up to 20 megapixels.');
    } finally { decoding--; }
  }

  const sockets=new WebSocketServer({noServer:true, maxPayload:128, perMessageDeflate:false});
  const online=id=>[...sockets.clients].some(client=>client.user===id && client.readyState===1 && !!session(client.request));
  function notify(users,event={type:'refresh'}){
    const payload=JSON.stringify(event);
    for(const client of sockets.clients){
      if(users&&!users.includes(client.user)) continue;
      if(!session(client.request)) client.close(1008,'Session ended');
      else if(client.readyState===1){
        if(client.bufferedAmount>16384) client.terminate();
        else client.send(payload);
      }
    }
  }
  const act=conversationActions({db,seal,unseal,fail,limit,blocked,text,userId,notify,online});
  const heartbeat=setInterval(()=>{
    for(const client of sockets.clients){
      if(!client.alive || !session(client.request)) client.terminate();
      else if(client.readyState===1){
        client.alive=false;
        client.ping();
      }
    }
  },20000);
  heartbeat.unref();

  async function handle(req,res){
    function send(status,data){
      res.writeHead(status,{
        'Content-Type':'application/json; charset=utf-8',
        'Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff'
      });
      res.end(JSON.stringify(data));
    }

    try{
      if(req.url!=='/novix-chat/api'||req.method!=='POST')
        return send(404,{error:'Not found'});

      const large=req.headers['x-novix-photo']==='1';
      const type=String(req.headers['content-type']).split(';',1)[0].trim().toLowerCase();
      const multipart=large && type==='multipart/form-data';
      if(req.headers.origin!==origin||req.headers['x-novix-chat']!=='1'||
         (!multipart&&type!=='application/json'))fail(403,'Unauthorized origin.');

      if(large&&!session(req)) fail(401,'Please sign in.');
      // 3 MB of original bytes, 12 kB for text and 1 kB of form headers.
      const body=await read(req,multipart?3_013_024:large?4_012_000:12_000,multipart);
      if(!body || typeof body!=='object' || Array.isArray(body)) fail(400,'Invalid request.');
      const action=body.action;
      if(large&&action!=='send') fail(400,'Invalid photo request.');

      if(action==='register'||action==='login'){
        // The supplied HTTPS edge overwrites X-Real-IP. Direct local clients
        // and other configurations cannot opt into a forwarded address.
        const ip=req.headers['x-real-ip'];
        const trusted=secure&&process.env.NOVIX_TRUST_EDGE==='1'&&req.socket.remoteAddress==='127.0.0.1';
        const source=trusted&&typeof ip==='string'&&isIP(ip)?ip:req.socket.remoteAddress;
        limit('auth:'+digest(source),20,600000);

        const email=text(body.email,254).toLowerCase();
        const password=body.password;
        limit('auth-email:'+digest(email),10,600000);

        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||
           typeof password!=='string'||password.length<12||password.length>128)
          fail(400,'Enter a valid email and a password of 12–128 characters.');

        if(action==='register'){
          const username=text(body.username,24);

          if(!/^[a-zA-Z0-9_]{3,24}$/.test(username))
            fail(400,'Username must have 3–24 letters, numbers or underscores.');

          const salt=randomBytes(16).toString('hex');
          const hashed=(await passwordHash(password,salt)).toString('hex');

          let id;
          try{
            id=Number(db.prepare('INSERT INTO chat_user_ids DEFAULT VALUES').run().lastInsertRowid);
            db.prepare('DELETE FROM chat_user_ids').run();
            db.prepare('INSERT INTO users(id,email,username,salt,password) VALUES(?,?,?,?,?)')
              .run(id,email,username,salt,hashed);
          }catch{
            fail(409,'Email or username unavailable.');
          }

          login(res,id);
          return send(200,{ok:true});
        }

        const user=db.prepare('SELECT * FROM users WHERE email=?').get(email);
        const calculated=await passwordHash(password,user?.salt||'00'.repeat(16));

        if(!user||!timingSafeEqual(calculated,Buffer.from(user.password,'hex'))||db.prepare('SELECT 1 FROM chat_bans WHERE user=?').get(user.id))
          fail(401,'Invalid email or password.');

        login(res,user.id);
        return send(200,{ok:true});
      }

      const me=session(req);

      if(action==='snapshot'&&!me)
        return send(200,{me:null});

      if(!me)fail(401,'Please sign in.');

      limit('user:'+me.id,180,60000);

      if(action==='logout'){
        const raw=(req.headers.cookie||'').split(';')
          .map(v=>v.trim()).find(v=>v.startsWith(cookie+'='));

        if(raw)db.prepare('DELETE FROM sessions WHERE token=?')
          .run(digest(raw.slice(cookie.length+1)));

        setCookie(res,'',0);
        notify([me.id]);
        return send(200,{ok:true});
      }

      if(action==='password'||action==='account-delete'){
        limit('account:'+me.id,6,600000);
        const credentials=db.prepare('SELECT salt,password FROM users WHERE id=?').get(me.id);
        if(!credentials) fail(401,'Please sign in again.');
        const current=body.password;
        if(typeof current!=='string'||current.length>128) fail(400,'Enter your current password.');
        const hash=await passwordHash(current,credentials.salt);
        if(!timingSafeEqual(hash,Buffer.from(credentials.password,'hex'))) fail(403,'Incorrect password.');
        let replacement;
        if(action==='password'){
          const value=body.replacement;
          if(typeof value!=='string'||value.length<12||value.length>128) fail(400,'Use a password of 12–128 characters.');
          const salt=randomBytes(16).toString('hex');
          replacement=[salt,(await passwordHash(value,salt)).toString('hex')];
        }
        if(!session(req)||db.prepare('SELECT password FROM users WHERE id=?').get(me.id)?.password!==credentials.password)
          fail(401,'Please sign in again.');
        db.exec('BEGIN IMMEDIATE');
        try {
          if(replacement) db.prepare('UPDATE users SET salt=?,password=? WHERE id=?').run(...replacement,me.id);
          else {
            db.prepare('DELETE FROM chat_threads WHERE pair IS NOT NULL AND id IN (SELECT thread FROM chat_members WHERE user=?)').run(me.id);
            db.prepare('DELETE FROM chat_posts WHERE sender=?').run(me.id);
            db.prepare('DELETE FROM messages WHERE sender=? OR recipient=?').run(me.id,me.id);
            db.prepare('DELETE FROM blocks WHERE owner=? OR target=?').run(me.id,me.id);
            db.prepare('DELETE FROM users WHERE id=?').run(me.id);
            db.exec('UPDATE chat_threads SET owner=(SELECT MIN(user) FROM chat_members WHERE thread=chat_threads.id) WHERE system=0 AND pair IS NULL AND owner IS NULL');
            db.exec('DELETE FROM chat_threads WHERE system=0 AND NOT EXISTS (SELECT 1 FROM chat_members WHERE thread=chat_threads.id)');
          }
          db.prepare('DELETE FROM sessions WHERE user=?').run(me.id);
          db.exec('COMMIT');
        } catch(error){
          db.exec('ROLLBACK');
          throw error;
        }
        if(replacement) login(res,me.id);
        else setCookie(res,'',0);
        notify();
        return send(200,{ok:true});
      }

      let media;
      if(body.photo!==undefined){
        if(action!=='send'||!large) fail(400,'Invalid photo request.');
        act(me,{action:'authorize-photo',thread:body.thread});
        limit('photo:'+me.id,12,600000);
        media=await photo(body.photo);
        if(!session(req)) fail(401,'Please sign in.');
      }
      return send(200,act(me,body,media));
    }catch(error){
      if(!error.status) console.error('Novix chat request failed');
      if(!res.headersSent)
        send(error.status||500,{error:error.status?error.message:'Chat service error.'});
    }
  }
  handle.upgrade=(req,socket,head)=>{
    const user=req.url==='/novix-chat/events' && req.headers.origin===origin && session(req);
    if(!user || sockets.clients.size>=128 || [...sockets.clients].filter(client=>client.user===user.id).length>=6){
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(req,socket,head,client=>{
      client.request=req;
      client.user=user.id;
      client.alive=true;
      client.on('error',()=>{});
      client.on('pong',()=>{client.alive=true;});
      client.on('message',()=>client.close(1008,'Unexpected message'));
      client.on('close',()=>notify(undefined,{type:'presence'}));
      notify(undefined,{type:'presence'});
    });
  };
  return handle;
}
