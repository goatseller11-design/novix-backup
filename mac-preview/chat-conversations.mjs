function searchRank(name, query) {
  name=name.toLowerCase();
  if (name===query) return 0;
  if (name.startsWith(query)) return 1;
  if (name.includes(query)) return 2;
  const tolerance=query.length>=6?2:query.length>=3?1:0;
  if (!tolerance || Math.abs(name.length-query.length)>tolerance) return Infinity;
  let previous=Array.from({length:query.length+1},(_,i)=>i);
  for (let i=0;i<name.length;i++) {
    const row=[i+1];
    for (let j=0;j<query.length;j++) {
      row.push(Math.min(previous[j+1]+1,row[j]+1,previous[j]+Number(name[i]!==query[j])));
    }
    previous=row;
  }
  const distance=previous[query.length];
  return distance<=tolerance?2+distance:Infinity;
}

export function conversationActions({db, seal, unseal, fail, limit, blocked, text, userId, notify, online}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_friends(a INTEGER REFERENCES users(id) ON DELETE CASCADE,
      b INTEGER REFERENCES users(id) ON DELETE CASCADE, accepted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(a,b));
    CREATE TABLE IF NOT EXISTS chat_threads(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, pair TEXT UNIQUE,
      owner INTEGER REFERENCES users(id) ON DELETE SET NULL);
    CREATE TABLE IF NOT EXISTS chat_members(thread INTEGER REFERENCES chat_threads(id) ON DELETE CASCADE,
      user INTEGER REFERENCES users(id) ON DELETE CASCADE, seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(thread,user));
    CREATE TABLE IF NOT EXISTS chat_posts(id INTEGER PRIMARY KEY AUTOINCREMENT,
      thread INTEGER REFERENCES chat_threads(id) ON DELETE CASCADE, sender INTEGER REFERENCES users(id) ON DELETE SET NULL,
      body TEXT, created INTEGER NOT NULL, edited INTEGER NOT NULL DEFAULT 0,
      reply INTEGER REFERENCES chat_posts(id) ON DELETE SET NULL, legacy INTEGER UNIQUE);
    CREATE INDEX IF NOT EXISTS chat_posts_thread ON chat_posts(thread,id);
    CREATE TABLE IF NOT EXISTS chat_photos(post INTEGER PRIMARY KEY REFERENCES chat_posts(id) ON DELETE CASCADE,
      data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS chat_reactions(post INTEGER REFERENCES chat_posts(id) ON DELETE CASCADE,
      user INTEGER REFERENCES users(id) ON DELETE CASCADE, emoji TEXT NOT NULL, PRIMARY KEY(post,user));
    CREATE TABLE IF NOT EXISTS chat_abuse(reporter INTEGER NOT NULL, post INTEGER NOT NULL, target INTEGER,
      evidence TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(reporter,post));
    CREATE TABLE IF NOT EXISTS chat_profiles(user INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      display TEXT NOT NULL, discoverable INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS chat_bans(user INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS chat_migrations(name TEXT PRIMARY KEY);
  `);
  if (!db.prepare('PRAGMA table_info(chat_members)').all().some(column=>column.name==='joined_after')) {
    db.exec('ALTER TABLE chat_members ADD COLUMN joined_after INTEGER NOT NULL DEFAULT 0');
  }
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = work();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  transaction(()=>{
    if (!all('PRAGMA table_info(chat_threads)').some(column=>column.name==='system')) {
      db.exec('ALTER TABLE chat_threads ADD COLUMN system INTEGER NOT NULL DEFAULT 0');
    }
  });
  function direct(a, b) {
    const pair = [a,b].sort((x,y)=>x-y).join(':');
    run('INSERT OR IGNORE INTO chat_threads(pair) VALUES(?)', pair);
    const {id} = one('SELECT id FROM chat_threads WHERE pair=?', pair);
    for (const user of [a,b]) run('INSERT OR IGNORE INTO chat_members(thread,user) VALUES(?,?)', id,user);
    return id;
  }
  if (!one("SELECT 1 FROM chat_migrations WHERE name='private-v1'")) transaction(() => {
    for (const row of all('SELECT * FROM messages WHERE recipient IS NOT NULL AND sender!=recipient ORDER BY id')) {
      const thread = direct(row.sender,row.recipient);
      run('INSERT INTO chat_posts(thread,sender,body,created,edited,legacy) VALUES(?,?,?,?,?,?)',
        thread,row.sender,row.body,row.created,row.edited,row.id);
    }
    run("INSERT INTO chat_migrations VALUES('private-v1')");
  });
  const profiles = `SELECT u.id,u.username,u.avatar,u.bio,COALESCE(p.display,u.username) AS display,
    COALESCE(p.discoverable,1) AS discoverable FROM users u LEFT JOIN chat_profiles p ON p.user=u.id`;
  const person = id => one(profiles+' WHERE u.id=?',id);
  const members = id => all('SELECT user,seen,joined_after FROM chat_members WHERE thread=? ORDER BY user',id);
  const banned = id => !!one('SELECT 1 FROM chat_bans WHERE user=?',id);
  function eligible(id, target) {
    if (id === target || !person(target) || banned(target) || blocked(id,target)) fail(404,'User unavailable.');
  }
  function friends(id,target) {
    return !!one('SELECT 1 FROM chat_friends WHERE accepted=1 AND ((a=? AND b=?) OR (b=? AND a=?))',id,target,id,target);
  }
  function requireFriend(id,target) {
    eligible(id,target);
    if (!friends(id,target)) fail(403,'Add this person as a friend first.');
  }
  const typing = new Map();
  function access(id,user) {
    const thread = one('SELECT t.* FROM chat_threads t JOIN chat_members m ON m.thread=t.id WHERE t.id=? AND m.user=? AND t.system=0',id,user);
    if (!thread || (thread.pair && members(id).some(row=>blocked(user,row.user)))) fail(404,'Conversation unavailable.');
    return thread;
  }
  function changed(id, previous=[], event={type:'refresh'}, actor) {
    const recipients=members(id).map(row=>row.user).filter(user=>actor==null||!blocked(user,actor));
    notify([...new Set([...previous,...recipients])],{...event,thread:id});
  }
  function post(thread,id,floor) {
    const row = one('SELECT * FROM chat_posts WHERE thread=? AND id=? AND id>?',thread,userId(id),floor);
    if (!row) fail(404,'Message unavailable.');
    return row;
  }
  function present(id) { return {...person(id),online:online(id)}; }

  return function act(me, body, media) {
    const id=me.id;
    const action=body.action;
    if (action==='snapshot') {
      const links=all('SELECT * FROM chat_friends WHERE a=? OR b=?',id,id).flatMap(row=>{
        const target=row.a===id?row.b:row.a;
        return banned(target)||blocked(id,target)?[]:[{...present(target),state:row.accepted?'friend':row.a===id?'sent':'received'}];
      });
      const conversations=all(`SELECT t.*, m.seen, COALESCE((SELECT MAX(id) FROM chat_posts WHERE thread=t.id),0) recent
        FROM chat_threads t JOIN chat_members m ON m.thread=t.id WHERE m.user=? AND t.system=0 ORDER BY recent DESC,t.id DESC`,id)
        .flatMap(t=>{
          const peer=t.pair ? members(t.id).find(row=>row.user!==id)?.user : null;
          if (t.pair && (!peer||blocked(id,peer))) return [];
          const partner=peer?present(peer):null;
          const {unread}=one(`SELECT count(*) AS unread FROM chat_posts p WHERE thread=? AND id>? AND sender!=?
            AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner=? AND target=p.sender) OR (owner=p.sender AND target=?))`,
          t.id,t.seen,id,id,id);
          return [{id:t.id,name:partner?.display??t.name,group:!t.pair,partner,unread,owner:t.owner}];
        });
      return {me:person(id),links,conversations,blocks:all('SELECT target FROM blocks WHERE owner=?',id).map(row=>person(row.target)).filter(Boolean)};
    }
    if (action==='search') {
      const query=text(body.query,24).toLowerCase();
      if (!/^[a-z0-9_]{2,24}$/.test(query)) return {users:[]};
      limit('search:'+id,60,60000);
      const candidates=all(profiles+` WHERE u.id!=? AND COALESCE(p.discoverable,1)=1
        AND NOT EXISTS (SELECT 1 FROM chat_bans WHERE user=u.id)
        AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner=? AND target=u.id) OR (owner=u.id AND target=?))`,id,id,id);
      const users=candidates.map(person=>({...person,rank:searchRank(person.username,query)}))
        .filter(person=>Number.isFinite(person.rank))
        .sort((a,b)=>a.rank-b.rank || Math.abs(a.username.length-query.length)-Math.abs(b.username.length-query.length)
          || a.username.localeCompare(b.username))
        .slice(0,12).map(({rank,...person})=>({...person,match:['exact','prefix','contains'][rank]??'close'}));
      return {users};
    }
    if (action==='profile') {
      const display=text(body.display,40);
      const bio=text(body.bio,160);
      if (!display || !['👤','😎','🚀','🎮','🐱','🌙','⚡','🦊'].includes(body.avatar)) fail(400,'Enter a display name and select an avatar.');
      transaction(()=>{
        run('UPDATE users SET bio=?,avatar=? WHERE id=?',bio,body.avatar,id);
        run('INSERT INTO chat_profiles VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET display=excluded.display,discoverable=excluded.discoverable',id,display,body.discoverable===false?0:1);
      });
      notify();
      return {};
    }
    if (['friend','unfriend','block','unblock','direct'].includes(action)) {
      const target=userId(body.user);
      if (target===id || !person(target)) fail(404,'User unavailable.');
      if (action==='direct') {
        requireFriend(id,target);
        const thread=transaction(()=>direct(id,target));
        changed(thread);
        return {thread};
      }
      if (action==='friend') {
        eligible(id,target);
        limit('friend:'+id,30,3600000);
        transaction(()=>{
          if (one('SELECT 1 FROM chat_friends WHERE a=? AND b=?',target,id))
            run('UPDATE chat_friends SET accepted=1 WHERE a=? AND b=?',target,id);
          else run('INSERT OR IGNORE INTO chat_friends VALUES(?,?,0)',id,target);
        });
      } else if (action==='unblock') {
        run('DELETE FROM blocks WHERE owner=? AND target=?',id,target);
      } else {
        transaction(()=>{
          if (action==='block') run('INSERT OR IGNORE INTO blocks VALUES(?,?)',id,target);
          run('DELETE FROM chat_friends WHERE (a=? AND b=?) OR (a=? AND b=?)',id,target,target,id);
        });
      }
      notify([id,target]);
      return {};
    }
    if (action==='group') {
      const name=text(body.name,60);
      if (!name || !Array.isArray(body.users) || body.users.length<2 || body.users.length>15)
        fail(400,'Name the group and select 2–15 friends.');
      const users=[...new Set(body.users.map(userId))];
      if (users.length!==body.users.length) fail(400,'Select different friends.');
      users.forEach(user=>requireFriend(id,user));
      limit('group:'+id,10,3600000);
      const thread=transaction(()=>{
        const group=Number(run('INSERT INTO chat_threads(name,owner) VALUES(?,?)',name,id).lastInsertRowid);
        for (const user of [id,...users]) run('INSERT INTO chat_members(thread,user) VALUES(?,?)',group,user);
        return group;
      });
      changed(thread);
      return {thread};
    }

    const thread=userId(body.thread);
    const room=access(thread,id);
    const roster=members(thread);
    const floor=roster.find(member=>member.user===id).joined_after;
    if (action==='authorize-photo') {
      if (room.pair) requireFriend(id,roster.find(row=>row.user!==id)?.user);
      return {};
    }
    if (action==='photo') {
      const row=post(thread,body.id,floor);
      const attachment=one('SELECT data FROM chat_photos WHERE post=?',row.id);
      if (!attachment||(row.sender&&blocked(id,row.sender))) fail(404,'Photo unavailable.');
      return {photo:unseal(attachment.data,'photo')};
    }
    if (action==='thread'||action==='thread-delta') {
      const visibleRoster=roster.filter(member=>!blocked(id,member.user));
      const people=new Map();
      function author(user) {
        if (!people.has(user)) people.set(user,person(user));
        return people.get(user);
      }
      let requested=null;
      if (action==='thread-delta') {
        if (!Array.isArray(body.ids)||body.ids.length>80) fail(400,'Invalid message update.');
        requested=[...new Set(body.ids.map(userId))];
      }
      let rows;
      if (requested!==null) {
        rows=requested.map(value=>one('SELECT * FROM chat_posts WHERE thread=? AND id=? AND id>?',thread,value,floor)).filter(Boolean);
      } else if (body.after!=null) {
        rows=all('SELECT * FROM chat_posts WHERE thread=? AND id>? ORDER BY id LIMIT 80',thread,Math.max(body.after===0?0:userId(body.after),floor));
      } else {
        const before=body.before==null?Number.MAX_SAFE_INTEGER:userId(body.before);
        rows=all('SELECT * FROM chat_posts WHERE thread=? AND id<? AND id>? ORDER BY id DESC LIMIT 80',thread,before,floor).reverse();
      }
      const messages=rows.filter(row=>!row.sender||!blocked(id,row.sender)).map(row=>({
        id:row.id,sender:row.sender,author:row.sender?author(row.sender):null,
        body:unseal(row.body,'message'),photo:!!one('SELECT 1 FROM chat_photos WHERE post=?',row.id),created:row.created,edited:!!row.edited,reply:row.reply>floor?row.reply:null,
        reactions:all('SELECT user,emoji FROM chat_reactions WHERE post=?',row.id).filter(r=>!blocked(id,r.user)),
        read:visibleRoster.filter(member=>member.user!==row.sender&&member.joined_after<row.id&&member.seen>=row.id).length
      }));
      const {unread}=one(`SELECT count(*) AS unread FROM chat_posts p WHERE thread=? AND id>? AND sender!=?
        AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner=? AND target=p.sender) OR (owner=p.sender AND target=?))`,
      thread,roster.find(member=>member.user===id).seen,id,id,id);
      return {messages, unread, removed:requested?.filter(value=>!messages.some(message=>message.id===value))??[],
        before:rows.length===80&&requested===null&&body.after==null?rows[0].id:null,
        after:rows.length===80&&body.after!=null?rows.at(-1).id:null,
        receipts:visibleRoster,
        members:action==='thread'?visibleRoster.map(row=>present(row.user)):undefined,
        typing:[...(typing.get(thread)??[])].filter(([user,expires])=>user!==id&&expires>Date.now()
          && visibleRoster.some(member=>member.user===user)).map(([user])=>author(user)?.display).filter(Boolean).slice(0,3)};
    }
    if (action==='typing') {
      if (!typing.has(thread)) typing.set(thread,new Map());
      const active=typing.get(thread);
      const expires=Date.now()+4500;
      active.set(id,expires);
      const expiry=setTimeout(()=>{
        if (active.get(id)!==expires) return;
        active.delete(id);
        if (!active.size) typing.delete(thread);
        changed(thread,[],{type:'delta'},id);
      },4500);
      expiry.unref();
      changed(thread,[],{type:'delta'},id);
      return {};
    }
    if (action==='read') {
      const row=post(thread,body.id,floor);
      if (run('UPDATE chat_members SET seen=? WHERE thread=? AND user=? AND seen<?',row.id,thread,id,row.id).changes) {
        changed(thread,[],{type:'delta'},id);
      }
      return {};
    }
    if (['rename','add','remove','leave'].includes(action)) {
      if (room.pair || (action!=='leave' && room.owner!==id)) fail(403,'Only the group owner can manage members or rename the group.');
      transaction(()=>{
        if (action==='rename') {
          const name=text(body.name,60);
          if (!name) fail(400,'Enter a group name.');
          run('UPDATE chat_threads SET name=? WHERE id=?',name,thread);
        } else if (action==='add') {
          const target=userId(body.user);
          requireFriend(id,target);
          if (roster.length>=16) fail(400,'Group is full.');
          const latest=one('SELECT COALESCE(MAX(id),0) AS id FROM chat_posts WHERE thread=?',thread).id;
          run('INSERT OR IGNORE INTO chat_members(thread,user,seen,joined_after) VALUES(?,?,?,?)',thread,target,latest,latest);
        } else {
          const target=action==='leave'?id:userId(body.user);
          if (action==='remove'&&target===id) fail(400,'Use Leave group.');
          run('DELETE FROM chat_members WHERE thread=? AND user=?',thread,target);
          if (target===room.owner) {
            const successor=members(thread)[0];
            if (successor) run('UPDATE chat_threads SET owner=? WHERE id=?',successor.user,thread);
            else run('DELETE FROM chat_threads WHERE id=?',thread);
          }
        }
      });
      changed(thread,roster.map(row=>row.user));
      return {};
    }
    if (action==='send') {
      limit('send:'+id,25,30000);
      const message=text(body.message,2000);
      if (!message&&!media) fail(400,'Enter a message or attach a photo.');
      const reply=body.reply==null?null:post(thread,body.reply,floor);
      if (reply?.sender && blocked(id,reply.sender)) fail(404,'Message unavailable.');
      if (room.pair) requireFriend(id,roster.find(row=>row.user!==id)?.user);
      const sent=transaction(()=>{
        const postId=Number(run('INSERT INTO chat_posts(thread,sender,body,created,reply) VALUES(?,?,?,?,?)',
          thread,id,seal(message,'message'),Date.now(),reply?.id??null).lastInsertRowid);
        if(media) run('INSERT INTO chat_photos VALUES(?,?)',postId,seal(media,'photo'));
        return postId;
      });
      const active=typing.get(thread);
      active?.delete(id);
      if(active&&!active.size) typing.delete(thread);
      changed(thread,[],{type:'delta',id:sent},id);
      return {id:sent};
    }
    if (!['edit','delete','react','report'].includes(action)) fail(400,'Unknown action.');
    const row=post(thread,body.id,floor);
    if (row.sender && blocked(id,row.sender)) fail(404,'Message unavailable.');
    if (action==='edit'||action==='delete') {
      if (row.sender!==id) fail(403,'Only the sender can change this message.');
      if (action==='delete') run('DELETE FROM chat_posts WHERE id=?',row.id);
      else {
        const message=text(body.message,2000);
        if (!message) fail(400,'Enter a message.');
        run('UPDATE chat_posts SET body=?,edited=1 WHERE id=?',seal(message,'message'),row.id);
      }
    } else if (action==='react') {
      if (body.emoji===null) run('DELETE FROM chat_reactions WHERE post=? AND user=?',row.id,id);
      else {
        if (!['❤️','👍','😂','😮','🎉'].includes(body.emoji)) fail(400,'Invalid reaction.');
        run('INSERT INTO chat_reactions VALUES(?,?,?) ON CONFLICT(post,user) DO UPDATE SET emoji=excluded.emoji',row.id,id,body.emoji);
      }
    } else {
      limit('report:'+id,10,3600000);
      const reason=text(body.reason,300);
      if (!reason) fail(400,'Enter a reason.');
      run('INSERT OR IGNORE INTO chat_abuse VALUES(?,?,?,?,?)',id,row.id,row.sender,
        seal(JSON.stringify({reason,message:unseal(row.body,'message'),photo:!!one('SELECT 1 FROM chat_photos WHERE post=?',row.id)}),'report-body'),Date.now());
    }
    if(action!=='report') changed(thread,[],{type:'delta',id:row.id},row.sender);
    return {};
  };
}
