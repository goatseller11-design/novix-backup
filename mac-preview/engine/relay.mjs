import {server as wisp, packet} from '@mercuryworkshop/wisp-js/server';

const {DataPayload,ContinuePayload,stream_types,close_reasons,WispBuffer,WispPacket}=packet;
const current=s=>s.conn.streams[s.stream_id]===s;

// Reserve header space immediately in front of the next read. Node hands
// us a fresh buffer on every read, so ws can safely finish an asynchronous
// send without a copy or the risk that new TCP data overwrites it.
function packetReader(stream){
  const header=WispPacket.min_size;
  const ws=stream.conn.ws.ws;
  let size=16384;
  return {
    buffer:()=>Buffer.allocUnsafeSlow(size+header).subarray(header),
    callback(count,bytes){
      if(count<=0||!current(stream)||ws.readyState!==ws.OPEN)return false;
      if(count===size&&size<131072)size*=2;
      const frame=Buffer.from(bytes.buffer,bytes.byteOffset-header,count+header);
      frame[0]=DataPayload.type;
      frame.writeUInt32LE(stream.stream_id,1);
      if(ws.bufferedAmount+frame.length<=1048576){
        ws.send(frame);
        return true;
      }
      // Pause TCP until this write drains. At most one paused write per
      // stream, with a single shared waterline for the entire WebSocket.
      ws.send(frame,error=>{
        if(!current(stream))return;
        if(error)void stream.close(close_reasons.NetworkError);
        else stream.socket.socket.resume();
      });
      return false;
    }
  };
}
async function forwardTCP(){
  const socket=this.socket.socket;
  const finish=reason=>{if(current(this))void this.close(reason)};
  socket.once('end',()=>finish(close_reasons.Voluntary));
  socket.once('error',()=>finish(close_reasons.NetworkError));
  socket.once('close',()=>finish(close_reasons.NetworkError));
  socket.resume();
}

async function forwardUpload(){
  const queue=this.send_buffer;
  const window=wisp.options.send_buffer_size;
  const step=window/2;
  try{
    while(current(this)){
      const data=queue.size?queue.get_now():await queue.get();
      if(!current(this)||data==null)return;
      const drain=this.socket.send(data);
      if(drain)await drain;
      if(!current(this))return;
      if(++this.packets_sent%step===0){
        // CONTINUE replaces the client's remaining allowance. At most half
        // a window was consumed since the last update. Leave room for data
        // still in flight when the client receives this credit.
        const remaining=Math.min(step,window-queue.size);
        await this.conn.ws.send(new WispPacket({
          type:ContinuePayload.type,stream_id:this.stream_id,
          payload:new ContinuePayload({buffer_remaining:remaining})
        }));
      }
    }
  }catch{
    if(current(this))await this.close(close_reasons.NetworkError);
  }
}

// Preserve Wisp's handshake, validated DNS + CONNECT, per-stream queues,
// throttling and teardown. All control packets use the stock parser.
export class NovixRelay extends wisp.ServerConnection {
  create_stream(id,type,hostname,port){
    super.create_stream(id,type,hostname,port);
    const stream=this.streams[id];
    if(type===stream_types.TCP && stream instanceof wisp.ServerStream){
      stream.socket.onread=packetReader(stream);
      stream.tcp_to_ws=forwardTCP;
      stream.ws_to_tcp=forwardUpload;
    }
  }
  async run(){
    const raw=this.ws.ws;
    // Leave early queued messages with their original consumer. Otherwise
    // use Node buffers directly, avoiding ArrayBuffer conversion + a second
    // async queue before Wisp's bounded per-stream queue.
    if(this.ws.data_queue.size||raw.readyState!==raw.OPEN)return super.run();
    const dispatch=(frame,binary)=>{
      if(!binary||frame.length<WispPacket.min_size)return;
      if(frame[0]===DataPayload.type){
        const id=frame.readUInt32LE(1),stream=this.streams[id];
        if(id!==0 && stream?.stream_type===stream_types.TCP){
          return void stream.put_data(frame.subarray(WispPacket.min_size));
        }
      }
      try{super.route_packet(new WispBuffer(frame))}catch{raw.close(1002,'Invalid relay frame')}
    };
    raw.binaryType='nodebuffer';
    raw.onmessage=null;
    raw.on('message',dispatch);
    try{
      await new Promise(resolve=>raw.once('close',resolve));
    }finally{
      raw.off('message',dispatch);
      await this.cleanup();
    }
  }
}
