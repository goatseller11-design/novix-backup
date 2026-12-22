// Private single-user reference only. Do not deploy this shell publicly.
export const address = '127.0.0.1:18975';
export const origin = `http://${address}`;
export const allowedHosts = /^(?:[a-z0-9-]+\.)*(?:youtube\.com|youtube-nocookie\.com|youtu\.be|googlevideo\.com|ytimg\.com|google\.com|googleapis\.com|gstatic\.com|googleusercontent\.com|ggpht\.com|youtubei\.googleapis\.com|wikipedia\.org|wikimedia\.org|example\.com|developer\.mozilla\.org|mdn\.mozilla\.net|duckduckgo\.com)$/i;
export function relayOptions() {
  return { hostname_whitelist:[allowedHosts], port_whitelist:[443], allow_direct_ip:false,
    allow_private_ips:false, allow_loopback_ips:false, allow_udp_streams:false,
    allow_tcp_streams:true, stream_limit_per_host:32, stream_limit_total:128,
    parse_real_ip:false };
}
export function validUpgrade(req) {
  return req.headers.host === address && req.headers.origin === origin &&
    req.url === '/wisp/' && req.headers.upgrade?.toLowerCase() === 'websocket';
}
