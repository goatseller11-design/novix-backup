# A loopback-only DNS responder for the private Novix SSH preview on this Mac.
require 'socket'
require 'resolv'
dns = Resolv::DNS
socket = UDPSocket.new
socket.bind('127.0.0.1', 18953)
loop do
  packet, peer = socket.recvfrom(4096)
  begin
    query = dns::Message.decode(packet)
    next unless query.qr == 0 && query.opcode == 0 && query.question.length == 1
    name, type = query.question.first
    reply = dns::Message.new(query.id)
    reply.qr = 1
    reply.aa = 1
    reply.add_question(name, type)
    if /\A(?:g-upload-\d+|r-[a-f0-9-]{36})\.novix\.localhost\z/i.match?(name.to_s)
      if type == dns::Resource::IN::A
        reply.add_answer(name, 30, dns::Resource::IN::A.new('127.0.0.1'))
      end
    else
      reply.rcode = 3
    end
    socket.send(reply.encode, 0, peer[3], peer[1])
  rescue Resolv::DNS::DecodeError, ArgumentError
    next
  end
end
