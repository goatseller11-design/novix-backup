const status = document.querySelector('[role=status]');
const timeout = (promise, label) => {
  let id;
  return Promise.race([promise,new Promise((_, reject)=>{id=setTimeout(()=>reject(Error(label+' timed out')),20000)})]).finally(()=>clearTimeout(id));
};
try {
  const {default:LibcurlClient} = await import('/transport/index.mjs');
  await navigator.serviceWorker.register('/sw.js');
  const worker = await timeout(navigator.serviceWorker.ready,'Service worker');
  if (!worker.active) throw Error('No active worker');
  const controller = new $scramjetController.Controller({
    serviceworker:navigator.serviceWorker.controller ?? worker.active,
    transport:new LibcurlClient({wisp:new URL('/wisp/',location.href).href.replace(/^http/,'ws')})
  });
  await timeout(controller.wait(),'Controller');
  const frame=controller.createFrame(undefined,{plugins:[]});
  frame.element.style.cssText='width:100%;height:80vh;border:0';
  frame.element.allow='fullscreen; autoplay';
  document.body.append(frame.element);
  document.querySelector('button').disabled=false;
  status.textContent='Ready';
  document.querySelector('form').onsubmit=event=>{
    event.preventDefault();
    try {
      const url=new URL(document.querySelector('input').value);
      if(url.protocol!=='https:'||url.username||url.password)throw Error('Use an HTTPS test URL without credentials');
      frame.go(url.href);
      status.textContent='Navigating';
    } catch(error){status.textContent=error.message;}
  };
} catch(error){status.textContent='Startup failed: '+error.message;console.error(error);}
