import {readFileSync} from 'node:fs';
const rows=readFileSync(process.argv[2],'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));
if(rows.length<2)throw Error('Insufficient VPS samples');
const first=rows[0],last=rows.at(-1);
const seconds=(last.epochMs-first.epochMs)/1000;
const rx=last.upstreamReceivedBytes-first.upstreamReceivedBytes,tx=last.upstreamSentBytes-first.upstreamSentBytes;
console.log(JSON.stringify({samples:rows.length,seconds,peakRssMiB:Math.max(...rows.map(r=>r.rssBytes))/2**20,peakCpuPctOneCore:Math.max(...rows.map(r=>r.cpuPctOneCore)),upstreamRxBytes:rx,upstreamTxBytes:tx,meanUpstreamMbps:(rx+tx)*8/seconds/1e6}));
