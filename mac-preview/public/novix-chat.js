(() => {
  const $ = id => document.getElementById(id);
  const view = $('novixChat');
  const sheet = $('nc-sheet');
  const panel = $('nc-sheet-body');
  const messages = $('nc-messages');
  let state, active, detail, reply, socket, retry, statusTimer, typingAt = 0;
  let queued = false, refreshing = false, registration = false, epoch = 0;
  const drafts=new Map();
  const history=new Map();
  const events=new Set();
  const rows=new Map();
  let sidebarItems=new Map();
  let syncRequested=false, deltaRequested=false, runningDelta=false, deltaTimer, retryDelay=600;
  let readSent=0, unreadTimer;
  const nearBottom=()=>messages.scrollHeight-messages.scrollTop-messages.clientHeight<90;

  function element(tag, content, className) {
    const node = document.createElement(tag);
    if (content != null) node.textContent = content;
    if (className) node.className = className;
    return node;
  }
  function button(label, handler, style) {
    const node = element('button',label,style);
    node.type = 'button';
    node.addEventListener('click',()=>run(handler));
    return node;
  }
  async function api(action, data = {}) {
    const {photo,...fields}=data;
    const headers={'X-Novix-Chat':'1'};
    let body=JSON.stringify({action,...fields});
    if(photo){
      // Let the browser stream the original bytes and choose the multipart
      // boundary. Never include a local filename in the request.
      const upload=new FormData();
      upload.append('payload',body);
      upload.append('photo',photo,'photo');
      headers['X-Novix-Photo']='1';
      body=upload;
    }else headers['Content-Type']='application/json';
    const response = await fetch('/novix-chat/api', {
      method:'POST', cache:'no-store',headers,body
    });
    const result = await response.json();
    if (!response.ok) throw Object.assign(Error(result.error),{status:response.status});
    return result;
  }
  function status(message) {
    const node = $('nc-status');
    node.textContent = message;
    node.hidden = !message;
    clearTimeout(statusTimer);
    if (message) statusTimer = setTimeout(()=>{node.hidden=true;},5000);
  }
  async function run(work) {
    try { await work(); }
    catch (error) {
      if (sheet.open) {
        panel.querySelector('.nc-sheet-error')?.remove();
        panel.prepend(element('p',error.message,'nc-sheet-error'));
      } else status(error.message);
    }
  }
  function avatarMark(person, label) {
    if (person?.avatar && person.avatar!=='👤') return person.avatar;
    const name=(person?.display||person?.username||label||'').trim();
    return name ? name.split(/\s+/).slice(0,2).map(word=>[...word][0].toUpperCase()).join('') : '◎';
  }
  function avatar(person, label) {
    const badge=element('span',avatarMark(person,label),'nc-avatar');
    badge.setAttribute('aria-hidden','true');
    return badge;
  }
  function account(person, subtitle) {
    const row=element('div',null,'nc-account-line');
    const name=element('div');
    name.append(element('strong',person.display),element('small',subtitle??'@'+person.username));
    row.append(avatar(person),name);
    return row;
  }
  function current() { return state?.conversations?.find(room=>room.id===active); }
  function list() {
    if (!state?.me) return;
    const box=$('nc-list');
    const query=$('nc-search').value.trim().toLowerCase();
    const visible=new Set();
    const focused=document.activeElement;
    let anchor=box.firstElementChild;
    for (const room of state.conversations) {
      if (![room.name,room.partner?.username].some(value=>value?.toLowerCase().includes(query))) continue;
      visible.add(room.id);
      let item=sidebarItems.get(room.id);
      if (!item) {
        item=button('',()=>choose(room.id),'nc-list-item');
        const labels=element('span',null,'nc-list-copy');
        labels.append(element('strong',room.name),element('small'));
        item.append(avatar(room.partner,room.name),labels,element('span',null,'nc-badge'));
        sidebarItems.set(room.id,item);
      }
      const mark=avatarMark(room.partner,room.name);
      if (item.firstChild.textContent!==mark) item.firstChild.textContent=mark;
      const [title, subtitle]=item.children[1].children;
      if (title.textContent!==room.name) title.textContent=room.name;
      const context=room.group?'Group chat':room.partner?.username?'@'+room.partner.username:'';
      subtitle.hidden=!context;
      if (subtitle.textContent!==context) subtitle.textContent=context;
      item.setAttribute('aria-current',String(room.id===active));
      const badge=item.lastChild;
      badge.hidden=!room.unread;
      if (room.unread&&badge.textContent!==String(room.unread)) {
        badge.textContent=room.unread;
        badge.setAttribute('aria-label',room.unread+' unread');
      }
      if (item!==anchor) box.insertBefore(item,anchor);
      anchor=item.nextElementSibling;
    }
    for (const [id,item] of sidebarItems) if (!visible.has(id)) {item.remove();sidebarItems.delete(id);}
    if (box.contains(focused)&&document.activeElement!==focused) focused.focus({preventScroll:true});
    box.querySelector(':scope > .nc-list-empty')?.remove();
    if (!visible.size) box.append(element('small',query?'No matching chats':'No conversations yet.','nc-list-empty'));
    const requests=state.links.filter(link=>link.state==='received').length;
    const total=state.conversations.reduce((count,room)=>count+room.unread,0);
    $('nc-friends').textContent=requests?'Friends · '+requests:'Friends';
    const launcher=$('navChatBtn')||document.querySelector('[onclick="novixOpenChat()"]');
    if (launcher) {
      launcher.dataset.unread=total>99?'99+':total?String(total):'';
      launcher.setAttribute('aria-label',total?'Chat, '+total+' unread':'Chat');
    }
  }

  function choose(thread) {
    if (active!==thread) {
      if (active&&state?.me) {
        const value=$('nc-input').value;
        const file=$('nc-photo').files[0];
        if (value||file||reply) drafts.set(active,{value,reply,file});
        else drafts.delete(active);
        if (drafts.size>24) drafts.delete(drafts.keys().next().value);
        if (detail?.messages.length) {
          history.delete(active);
          history.set(active,{first:detail.messages[0].id,before:detail.before,top:nearBottom()?null:messages.scrollTop});
          if (history.size>8) history.delete(history.keys().next().value);
        }
      }
      epoch++;
      active=thread;
      detail=null;
      readSent=0;
      typingAt=0;
      events.clear();
      deltaRequested=false;
      rows.clear();
      messages.replaceChildren();
      messages.classList.remove('nc-switch');
      $('nc-input').value=drafts.get(thread)?.value||'';
      $('nc-typing').textContent='';
      $('nc-jump').hidden=true;
      $('nc-announcement').textContent='';
      setReply(drafts.get(thread)?.reply??null);
      clearPhoto();
      const file=drafts.get(thread)?.file;
      if (file) {
        const transfer=new DataTransfer();
        transfer.items.add(file);
        $('nc-photo').files=transfer.files;
        $('nc-photo').onchange();
      }
    }
    sheet.close();
    $('nc-app').classList.toggle('nc-open-thread',!!thread);
    $('nc-active').hidden=!thread;
    $('nc-empty').hidden=!!thread;
    if (thread&&!detail) {
      $('nc-room').textContent=current()?.name??'Conversation';
      $('nc-detail').textContent='Loading…';
    }
    if (state?.me) list();
    refresh(false);
  }
  function setReply(message) {
    reply=message;
    const strip=$('nc-reply');
    strip.replaceChildren();
    strip.hidden=!message;
    if (message) strip.append(element('span','Replying to '+(message.author?.display||'a message')+' · '+(message.body||'Photo').slice(0,70)),button('Cancel',()=>setReply(null),'nc-quiet'));
  }
  function clearPhoto() {
    $('nc-photo').value='';
    $('nc-attachment').replaceChildren();
    $('nc-attachment').hidden=true;
  }
  function form(fields, title, work) {
    const form=element('form');
    for (const field of fields) form.append(field);
    const submit=element('button',title,'nc-primary');
    form.append(submit);
    form.onsubmit=event=>{
      event.preventDefault();
      submit.disabled=true;
      run(work).finally(()=>{submit.disabled=false;});
    };
    return form;
  }
  function field(label, config = {}) {
    const wrap=element('label',label);
    const input=Object.assign(element(config.tag||'input'),config.props);
    wrap.append(input);
    return [wrap,input];
  }
  function openPanel(title,...contents) {
    $('nc-sheet-title').textContent=title;
    panel.replaceChildren(...contents);
    if (!sheet.open) sheet.showModal();
  }
  async function mutate(action, data) {
    const response=await api(action,data);
    if (['send','edit','delete','react'].includes(action)&&data.thread===active) queueDelta(response.id??data.id);
    else if(action!=='report') refresh(true);
    return response;
  }
  function messageMenu(message) {
    const thread=active;
    const fields=[
      button('Reply',()=>{setReply(message);sheet.close();$('nc-input').focus();}),
      element('p','Reactions')
    ];
    const reactions=element('div',null,'nc-sheet-row');
    for (const emoji of ['❤️','👍','😂','😮','🎉']) {
      const mine=message.reactions.some(item=>item.user===state.me.id&&item.emoji===emoji);
      const option=button(emoji,async()=>{
        await mutate('react',{thread,id:message.id,emoji:mine?null:emoji});
        sheet.close();
      });
      option.setAttribute('aria-pressed',String(mine));
      reactions.append(option);
    }
    fields.push(reactions);
    if (message.sender===state.me.id) {
      const [label,input]=field('Edit message',{tag:'textarea',props:{value:message.body,maxLength:2000,required:true}});
      fields.push(form([label],'Save edit',async()=>{
        await mutate('edit',{thread,id:message.id,message:input.value}); sheet.close();
      }),button('Delete message',()=>{
        openPanel('Delete message?',element('p','This removes the message for everyone in the conversation.'),
          button('Delete for everyone',async()=>{await mutate('delete',{thread,id:message.id});sheet.close();}));
      }));
    } else {
      const [label,input]=field('Reason for reporting',{tag:'textarea',props:{maxLength:300,required:true}});
      fields.push(form([label],'Report message',async()=>{
        await mutate('report',{thread,id:message.id,reason:input.value});sheet.close();status('Report sent.');
      }));
    }
    openPanel('Message actions',...fields);
  }
  function messageNode(room,message,byId) {
    const own=message.sender===state.me.id;
    const row=element('article',null,'nc-message'+(own?' nc-own':''));
    row.dataset.message=message.id;
    const time=new Date(message.created).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
    const meta=element('div',null,'nc-meta');
    meta.append(element('small',(own?'You':message.author?.display||'Deleted account')+' · '+time+(message.edited?' · edited':'')),
      button('···',()=>messageMenu(detail?.messages.find(item=>item.id===message.id)??message),'nc-message-menu'));
    meta.lastChild.setAttribute('aria-label','Message actions');
    const bubble=element('div',null,'nc-bubble');
    if (message.reply) bubble.append(element('span',(byId.get(message.reply)?.body||'Earlier message').slice(0,90),'nc-quote'));
    if (message.photo) {
      const open=button('View photo',async()=>{
        const {photo}=await api('photo',{thread:room.id,id:message.id});
        if (active!==room.id||!view.open) return;
        const image=element('img',null,'nc-photo-display');
        image.alt='Photo shared by '+(message.author?.display||'a participant');
        image.src='data:image/webp;base64,'+photo;
        openPanel('Photo',image);
      },'nc-photo-link');
      bubble.append(open);
    }
    if (message.body) bubble.append(element('span',message.body));
    row.append(meta,bubble,element('small',null,'nc-reactions'),element('small',null,'nc-receipt'));
    return row;
  }

  const older=button('Load earlier messages',async()=>{
    const version=epoch;
    if (!detail?.before||older.disabled) return;
    older.disabled=true;
    try {
      const page=await api('thread',{thread:active,before:detail.before});
      if (version!==epoch||!view.open) return;
      const combined=new Map(page.messages.map(message=>[message.id,message]));
      for (const message of detail.messages) combined.set(message.id,message);
      detail={...detail,messages:[...combined.values()].sort((a,b)=>a.id-b.id),before:page.before};
      renderThread(current(),detail,{prepend:true});
    } finally { older.disabled=false; }
  },'nc-quiet');
  const empty=element('p','Start the conversation.');

  function renderThread(room,data,{prepend=false,initial=false,announce=false}={}) {
    if (!room) return;
    const pinned=nearBottom();
    const offset=messages.getBoundingClientRect().top;
    const scrollAnchor=[...messages.children].find(node=>node.dataset.message&&node.getBoundingClientRect().bottom>offset);
    const anchorTop=scrollAnchor?.getBoundingClientRect().top;
    const focused=document.activeElement;
    const previousLast=Number(messages.lastElementChild?.dataset.message)||0;
    $('nc-room').textContent=room.name;
    if ($('nc-room-avatar').textContent!==avatarMark(room.partner,room.name)) {
      $('nc-room-avatar').replaceChildren(avatar(room.partner,room.name));
    }
    $('nc-detail').textContent=room.group?data.members.length+' members':room.partner?.online?'Online':'Offline';
    $('nc-typing').textContent=data.typing.length?data.typing.join(', ')+' typing…':'';
    older.hidden=!data.before;
    empty.hidden=!!data.messages.length;
    if (!messages.contains(older)) messages.append(older,empty);
    const byId=new Map(data.messages.map(message=>[message.id,message]));
    for (const [id,{row}] of rows) if (!byId.has(id)) {row.remove();rows.delete(id);}
    let position=empty.nextElementSibling;
    for (const message of data.messages) {
      const signature=JSON.stringify([message.body,message.edited,message.photo,message.author?.display,message.reply,byId.get(message.reply)?.body]);
      let entry=rows.get(message.id);
      if (entry?.signature!==signature) {
        const row=messageNode(room,message,byId);
        if (entry) {
          const focusIndex=[...entry.row.querySelectorAll('button')].indexOf(focused);
          if (position===entry.row) position=row;
          entry.row.replaceWith(row);
          if (focusIndex>=0) row.querySelectorAll('button')[focusIndex]?.focus({preventScroll:true});
        } else if (announce&&message.id>previousLast) {
          row.classList.add('nc-arrive');
        }
        entry={row,signature};
        rows.set(message.id,entry);
      }
      const {row}=entry;
      if (row!==position) messages.insertBefore(row,position);
      position=row.nextElementSibling;
      const reactions=row.querySelector('.nc-reactions');
      const text=message.reactions.map(r=>r.emoji).join(' ');
      if (reactions.textContent!==text) reactions.textContent=text;
      reactions.hidden=!text;
      const receipt=row.querySelector('.nc-receipt');
      const count=data.receipts.filter(member=>member.user!==message.sender&&member.joined_after<message.id&&member.seen>=message.id).length;
      receipt.hidden=message.sender!==state.me.id||!count;
      const label=room.group?'Read by '+count:'Read';
      if (receipt.textContent!==label) receipt.textContent=label;
    }
    if (initial) messages.classList.add('nc-switch');
    if (initial||pinned&&!prepend) messages.scrollTop=messages.scrollHeight;
    else if (scrollAnchor) {
      const replacement=rows.get(Number(scrollAnchor.dataset.message))?.row;
      if (replacement) messages.scrollTop+=replacement.getBoundingClientRect().top-anchorTop;
    }
    const incoming=announce&&data.messages.filter(message=>message.id>previousLast&&message.sender!==state.me.id);
    if (incoming?.length) {
      $('nc-announcement').textContent=incoming.length===1?'New message from '+(incoming[0].author?.display||'a participant'):incoming.length+' new messages';
      if (!pinned) $('nc-jump').hidden=false;
    }
  }
  function updateRead() {
    if (!view.open||!detail||!current()?.unread||document.hidden||!document.hasFocus()||!nearBottom()) return;
    const id=detail.messages.at(-1)?.id;
    if (!id||id<=readSent) return;
    const thread=active;
    readSent=id;
    api('read',{thread,id}).catch(()=>{if(active===thread&&readSent===id) readSent=0;});
  }
  function setConnection(text) {
    const label=$('nc-connection');
    label.hidden=!text;
    label.textContent=text;
  }
  function stopEvents() {
    clearTimeout(retry);
    const old=socket;
    socket=null;
    old?.close();
    retryDelay=600;
    setConnection('');
  }
  function connect() {
    if (!state?.me || socket || !navigator.onLine) return;
    const address=new URL('/novix-chat/events',location.href);
    address.protocol=location.protocol==='https:'?'wss:':'ws:';
    const connection=new WebSocket(address);
    socket=connection;
    connection.onopen=()=>{
      if(socket!==connection) return;
      retryDelay=600;
      setConnection('');
      refresh(true);
    };
    connection.onmessage=message=>{
      if(socket!==connection) return;
      let event;
      try {event=JSON.parse(message.data);} catch {scheduleSummary(true);return;}
      if(event.type==='delta'&&event.thread===active&&view.open&&detail) queueDelta(event.id);
      else if (event.type==='presence') {if(view.open) scheduleSummary(false);}
      else scheduleSummary(event.type==='refresh');
    };
    connection.onclose=()=>{
      if (socket!==connection) return;
      socket=null;
      setConnection(navigator.onLine?'Reconnecting…':'Offline');
      retry=setTimeout(()=>refresh(true),retryDelay);
      retryDelay=Math.min(retryDelay*2,12000);
    };
  }
  function scheduleSummary(sync) {
    syncRequested ||= sync;
    clearTimeout(unreadTimer);
    unreadTimer=setTimeout(()=>refresh(syncRequested),100);
  }
  function queueDelta(id) {
    if(id) events.add(id);
    deltaRequested=true;
    clearTimeout(deltaTimer);
    deltaTimer=setTimeout(flushDeltas,20);
  }
  async function flushDeltas() {
    if (runningDelta||refreshing||!deltaRequested||!detail||!view.open) return;
    const version=epoch;
    const ids=[...events].slice(0,80);
    for(const id of ids) events.delete(id);
    deltaRequested=events.size>0;
    runningDelta=true;
    try {
      const patch=await api('thread-delta',{thread:active,ids});
      if(version!==epoch||!view.open||!detail) return;
      const combined=new Map(detail.messages.map(message=>[message.id,message]));
      for(const id of patch.removed) combined.delete(id);
      const first=detail.messages[0]?.id;
      for(const message of patch.messages) if(!detail.before||!first||message.id>=first) combined.set(message.id,message);
      detail={...detail,messages:[...combined.values()].sort((a,b)=>a.id-b.id),typing:patch.typing,receipts:patch.receipts};
      const room=current();
      if (room) {
        room.unread=patch.unread;
        list();
        renderThread(room,detail,{announce:!!ids.length});
        updateRead();
      }
    } catch {
      if(version===epoch) scheduleSummary(true);
    } finally {
      runningDelta=false;
      if(queued) {queued=false;refresh(syncRequested);}
      else if(deltaRequested) flushDeltas();
    }
  }
  async function refresh(sync=false) {
    if (!view.open&&!state?.me) return;
    syncRequested ||= sync;
    if (refreshing||runningDelta) { queued=true; return; }
    const recheck=syncRequested;
    syncRequested=false;
    refreshing=true;
    const version=epoch;
    try {
      const snapshot=await api('snapshot');
      if (version!==epoch) return;
      if(state?.me?.id!==snapshot.me?.id) {
        drafts.clear();
        history.clear();
        detail=null;
        active=null;
        readSent=0;
        events.clear();
        deltaRequested=false;
        rows.clear();
        messages.replaceChildren();
        $('nc-input').value='';
        $('nc-typing').textContent='';
        $('nc-announcement').textContent='';
        $('nc-jump').hidden=true;
        $('nc-app').classList.remove('nc-open-thread');
        $('nc-empty').hidden=false;
        $('nc-active').hidden=true;
        setReply(null);
        clearPhoto();
        sheet.close();
      }
      state=snapshot;
      $('nc-auth').hidden=!!state.me;
      $('nc-app').hidden=!state.me;
      $('nc-settings').hidden=!state.me;
      if (!state.me) {
        stopEvents();
        const launcher=document.querySelector('[onclick="novixOpenChat()"]');
        if (launcher) {launcher.dataset.unread='';launcher.setAttribute('aria-label','Chat');}
        return;
      }
      list();
      const profile=JSON.stringify(state.me);
      if ($('nc-self').dataset.profile!==profile) {
        $('nc-self').dataset.profile=profile;
        $('nc-self').replaceChildren(account(state.me));
      }
      connect();
      if (!active||!view.open) return;
      const room=current();
      if (!room) {history.delete(active);choose(null);return;}
      if (detail&&!recheck) {
        renderThread(room,detail);
        updateRead();
        return;
      }
      const initial=!detail;
      const saved=initial?history.get(active):null;
      const earliest=detail?.messages[0]?.id??saved?.first;
      let data;
      if (earliest) {
        let after=earliest-1;
        const recovered=[];
        do {
          data=await api('thread',{thread:active,after});
          if (version!==epoch||!view.open) return;
          recovered.push(...data.messages);
          after=data.after;
        } while (after!==null);
        data={...data,messages:recovered,before:initial?saved.before:detail.before};
      } else {
        data=await api('thread',{thread:active});
      }
      if (version!==epoch||!view.open) return;
      detail=data;
      room.unread=data.unread;
      list();
      renderThread(room,data,{initial});
      if (saved?.top!=null) messages.scrollTop=saved.top;
      updateRead();
    } catch (error) {
      if (version===epoch) {
        if (error.status===404&&active) choose(null);
        else {
          if(view.open) status(error.message);
          if (!socket&&state?.me) {
            clearTimeout(retry);
            retry=setTimeout(()=>refresh(true),retryDelay);
            retryDelay=Math.min(retryDelay*2,12000);
          }
        }
      }
    } finally {
      refreshing=false;
      if (queued) {queued=false;refresh(syncRequested);}
      else if(deltaRequested) flushDeltas();
    }
  }
  function friendRow(person, ...actions) {
    const row=element('div',null,'nc-sheet-row');
    row.append(account(person),...actions);
    return row;
  }
  function friendPanel() {
    const [label,input]=field('Find by username',{props:{type:'search',maxLength:24,required:true}});
    const results=element('div');
    results.id='nc-user-results';
    results.setAttribute('aria-live','polite');
    let timer, revision=0;
    const linked=state.links.map(person=>{
      if (person.state==='friend') return friendRow(person,
        button('Message',async()=>choose((await mutate('direct',{user:person.id})).thread)),
        button('Remove',async()=>{await api('unfriend',{user:person.id});state=await api('snapshot');friendPanel();}));
      if (person.state==='received') return friendRow(person,
        button('Accept',async()=>{await api('friend',{user:person.id});state=await api('snapshot');friendPanel();}),
        button('Decline',async()=>{await api('unfriend',{user:person.id});state=await api('snapshot');friendPanel();}));
      return friendRow(person,element('small','Request sent'),
        button('Cancel',async()=>{await api('unfriend',{user:person.id});state=await api('snapshot');friendPanel();}));
    });
    async function lookup() {
      clearTimeout(timer);
      const version=++revision;
      const query=input.value.trim();
      if (query.length<2) {results.replaceChildren();return;}
      try {
        const {users}=await api('search',{query});
        if (version!==revision||!sheet.open||!results.isConnected) return;
        results.replaceChildren(...users.map(person=>{
          const actions=[];
          if (person.match!=='exact') actions.push(element('small',person.match==='close'?'Close match':'Suggested'));
          actions.push(state.links.some(p=>p.id===person.id)?element('small','Already listed'):
            button('Add friend',async()=>{await api('friend',{user:person.id});state=await api('snapshot');friendPanel();}));
          return friendRow(person,...actions);
        }));
        if (!users.length) results.append(element('p','No matching users.'));
      } catch (error) {
        if (version===revision&&sheet.open&&results.isConnected) results.replaceChildren(element('p',error.message,'nc-sheet-error'));
      }
    }
    input.addEventListener('input',()=>{
      revision++;
      clearTimeout(timer);
      results.replaceChildren();
      timer=setTimeout(lookup,275);
    });
    openPanel('Friends',form([label],'Search',lookup),results,...linked);
  }
  function newChat() {
    const friends=state.links.filter(person=>person.state==='friend');
    const [label,name]=field('Group name',{props:{maxLength:60,required:true}});
    const members=friends.map(person=>field(person.display,{props:{type:'checkbox',value:person.id}}));
    openPanel('New chat',button('Find friends',friendPanel),...friends.map(person=>friendRow(person,
      button('Message',async()=>choose((await mutate('direct',{user:person.id})).thread)))),
      ...(members.length<2?[]:[element('h2','Create group'),form([label,...members.map(pair=>pair[0])],'Create group',async()=>{
        const users=members.filter(pair=>pair[1].checked).map(pair=>Number(pair[1].value));
        choose((await mutate('group',{name:name.value,users})).thread);
      })]));
  }
  function info() {
    const room=current();
    if (!room||!detail) return;
    const thread=active;
    if (!room.group) {
      const person=room.partner;
      openPanel('Profile',account(person),element('p',person.bio||''),button('Block user',()=>{
        openPanel('Block '+person.display+'?',button('Block',async()=>{await mutate('block',{user:person.id});choose(null);}));
      }));
      return;
    }
    const owner=room.owner===state.me.id;
    const roster=detail.members.map(person=>friendRow(person,...(owner&&person.id!==state.me.id?[
      button('Remove',async()=>{await mutate('remove',{thread,user:person.id});sheet.close();})
    ]:[])));
    const extras=[];
    if (owner) {
      const [label,name]=field('Group name',{props:{value:room.name,maxLength:60,required:true}});
      extras.push(form([label],'Rename',async()=>{await mutate('rename',{thread,name:name.value});sheet.close();}));
      for (const person of state.links.filter(link=>link.state==='friend'&&!detail.members.some(member=>member.id===link.id))) {
        extras.push(friendRow(person,button('Add to group',async()=>{await mutate('add',{thread,user:person.id});sheet.close();})));
      }
    }
    openPanel(room.name,...roster,...extras,button('Leave group',()=>{
      openPanel('Leave '+room.name+'?',button('Leave group',async()=>{await mutate('leave',{thread});choose(null);}));
    }));
  }
  function settings() {
    const me=state.me;
    const [nameLabel,name]=field('Display name',{props:{value:me.display,maxLength:40,required:true}});
    const [bioLabel,bio]=field('Bio',{tag:'textarea',props:{value:me.bio||'',maxLength:160}});
    const [avatarLabel,select]=field('Avatar',{tag:'select'});
    for (const icon of ['👤','😎','🚀','🎮','🐱','🌙','⚡','🦊']) select.append(new Option(icon,icon,icon===me.avatar,icon===me.avatar));
    const [visibilityLabel,visibility]=field('Allow people to find me by username',{props:{type:'checkbox',checked:!!me.discoverable}});
    openPanel('Account & privacy',account(me),form([nameLabel,bioLabel,avatarLabel,visibilityLabel],'Save profile',async()=>{
      await mutate('profile',{display:name.value,bio:bio.value,avatar:select.value,discoverable:visibility.checked});
      sheet.close();
    }),...state.blocks.map(person=>friendRow(person,button('Unblock',async()=>{
      await api('unblock',{user:person.id});state=await api('snapshot');settings();
    }))),element('p','Messages are encrypted at rest. The Novix server can read and deliver them.'),
      button('Change password',()=>passwordPanel(false)),button('Delete account',()=>passwordPanel(true)),
      button('Sign out',async()=>{await api('logout');stopEvents();choose(null);}));
  }
  function passwordPanel(deleting) {
    const [currentLabel,current]=field('Current password',{props:{type:'password',autocomplete:'current-password',required:true,maxLength:128}});
    const [newLabel,replacement]=field('New password',{props:{type:'password',autocomplete:'new-password',required:true,minLength:12,maxLength:128}});
    openPanel(deleting?'Delete account?':'Change password',
      element('p',deleting?'This removes your account and messages. Abuse reports may be retained.':'Changing your password signs out your other sessions.'),
      form(deleting?[currentLabel]:[currentLabel,newLabel],deleting?'Permanently delete account':'Save password',async()=>{
        await api(deleting?'account-delete':'password',{password:current.value,replacement:replacement.value});
        stopEvents();choose(null);status(deleting?'Account deleted.':'Password updated.');
      }));
  }
  $('nc-login').onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const submit=$('nc-auth-submit');
      submit.disabled=true;
      try {
        await api(registration?'register':'login',{email:$('nc-email').value,password:$('nc-password').value,username:$('nc-username').value});
        $('nc-password').value='';status('');refresh();
      } finally {submit.disabled=false;}
    });
  };
  $('nc-auth-mode').onclick=()=>{
    registration=!registration;
    $('nc-username-label').hidden=!registration;
    $('nc-username').required=registration;
    $('nc-password').autocomplete=registration?'new-password':'current-password';
    $('nc-auth-submit').textContent=registration?'Create account':'Sign in';
    $('nc-auth-mode').textContent=registration?'Use an existing account':'Create an account';
  };
  $('nc-compose').onsubmit=event=>{
    event.preventDefault();
    const input=$('nc-input');
    const thread=active;
    const value=input.value;
    const file=$('nc-photo').files[0];
    const quoted=reply?.id;
    if ((!value.trim()&&!file)||$('nc-send').disabled) return;
    $('nc-send').disabled=true;
    run(async()=>{
      try {
        await mutate('send',{thread,message:value,reply:quoted,photo:file});
        if (active===thread) {
          if(input.value===value) input.value='';
          if(reply?.id===quoted) setReply(null);
          if($('nc-photo').files[0]===file) clearPhoto();
        }
      } finally {$('nc-send').disabled=false;}
    });
  };
  $('nc-input').oninput=()=>{
    if (Date.now()-typingAt<2600||!$('nc-input').value.trim()||!active) return;
    typingAt=Date.now();
    api('typing',{thread:active}).catch(()=>{});
  };
  $('nc-attach').onclick=()=>$('nc-photo').click();
  $('nc-photo').onchange=()=>{
    const file=$('nc-photo').files[0];
    if (!file) return;
    if (file.size>3_000_000) {clearPhoto();status('Choose a photo under 3 MB.');return;}
    const strip=$('nc-attachment');
    strip.hidden=false;
    strip.replaceChildren(element('span',file.name),button('Remove photo',clearPhoto,'nc-quiet'));
  };
  $('nc-search').oninput=list;
  $('nc-new').onclick=newChat;
  $('nc-friends').onclick=friendPanel;
  $('nc-info').onclick=info;
  $('nc-settings').onclick=settings;
  $('nc-back').onclick=()=>choose(null);
  $('nc-close').onclick=()=>view.close();
  $('nc-sheet-close').onclick=()=>sheet.close();
  $('nc-jump').onclick=()=>{messages.scrollTop=messages.scrollHeight;};
  messages.addEventListener('scroll',()=>{
    if(nearBottom()) {$('nc-jump').hidden=true;updateRead();}
  },{passive:true});
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) updateRead();});
  window.addEventListener('focus',updateRead);
  window.addEventListener('online',()=>refresh(true));
  window.addEventListener('offline',()=>{if(state?.me) setConnection('Offline');});
  view.addEventListener('close',()=>{epoch++;sheet.close();});
  window.addEventListener('pagehide',stopEvents);
  window.novixOpenChat=()=>{
    if (typeof closeSidebar==='function') closeSidebar();
    if (!view.open) view.showModal();
    refresh(true);
  };
})();
