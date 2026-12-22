import {SafeTCPSocket,isPublicIP} from '../runtime/security.mjs';

// Wisp checks the hostname, stream limits and resolved IP before calling connect.
// Keep that exact IP and let Node's readable stream drain before reporting EOF.
export class WispTCPSocket extends SafeTCPSocket {
  async connect(verifiedAddress) {
    if(this.port!==443 || !isPublicIP(verifiedAddress))throw Error('Relay destination denied');
    this.resolve=()=>verifiedAddress;
    await super.connect(this.onread);
  }
  // A successful write already queues the data in order. Wait for drain
  // only when Node reports backpressure, without losing a close or error.
  send(data){
    const socket=this.socket;
    if(!socket?.writable)throw Error('Connection closed');
    if(socket.write(data))return;
    return new Promise((resolve,reject)=>{
      const clean=()=>{
        socket.off('drain',drain);
        socket.off('close',close);
        socket.off('error',close);
      };
      const drain=()=>{clean();resolve()};
      const close=error=>{clean();reject(error instanceof Error?error:Error('Connection closed'))};
      socket.once('drain',drain);
      socket.once('error',close);
      socket.once('close',close);
    });
  }
}
