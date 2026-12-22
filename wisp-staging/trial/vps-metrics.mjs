// Loaded only in the private benchmark service. Count TCP bytes once per outbound socket.
import net from 'node:net';
const sockets=new Set();
let closedRx=0,closedTx=0;
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
  const result=connect.apply(this,args);
  if(!sockets.has(this)){
    sockets.add(this);
    this.once('close',()=>{
      closedRx+=this.bytesRead;closedTx+=this.bytesWritten;sockets.delete(this);
    });
  }
  return result;
};
let prior=process.cpuUsage(),time=performance.now();
const sampler=setInterval(()=>{
  let rx=closedRx,tx=closedTx;
  for(const s of sockets){rx+=s.bytesRead;tx+=s.bytesWritten;}
  const now=performance.now(),cpu=process.cpuUsage();
  console.log('NOVIX_METRIC '+JSON.stringify({epochMs:Date.now(),cpuPctOneCore:(cpu.user-prior.user+cpu.system-prior.system)/((now-time)*10),rssBytes:process.memoryUsage.rss(),upstreamReceivedBytes:rx,upstreamSentBytes:tx}));
  prior=cpu;time=now;
},1000).unref();
setTimeout(()=>clearInterval(sampler),10*60_000).unref();
