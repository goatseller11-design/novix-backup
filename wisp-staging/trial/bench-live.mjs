// Start a fresh private staging process for each arm; collect no visited URL logs or cookies.
import {createRequire} from 'node:module';
import {findBrowser} from './browser-path.mjs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';
const require=createRequire(new URL('../engine/package.json',import.meta.url));
const {chromium}=require('playwright-core');
const {chromiumSwitches}=require('./node_modules/playwright-core/lib/server/chromium/chromiumSwitches.js');
const disableFeatures=chromiumSwitches(false).find(arg=>arg.startsWith('--disable-features='));
// The shell and route use separate sites. Keep Chromium's normal storage
// partitioning so the embedded route can register its own service worker.
const browserFlags=disableFeatures?.includes('ThirdPartyStoragePartitioning')
  ? {ignoreDefaultArgs:[disableFeatures],args:[disableFeatures.replace(',ThirdPartyStoragePartitioning','')]}
  : {};
const base=process.env.NOVIX_BENCH_ARM==='candidate'?'http://127.0.0.1:19986':'http://127.0.0.1:19876';
const video='https://www.youtube.com/watch?v=YE7VzlLtp-4';
async function arm(browser,enabled,round){
  const env={...process.env,NOVIX_PRIVATE_INGRESS:'1',NOVIX_SHELL_PORT:'19876',NOVIX_CONTENT_PORT:'19877',NOVIX_DNS_COALESCE:String(+enabled)};
  delete env.NOVIX_HTTPS_SHELL; delete env.NOVIX_CONTENT_DOMAIN;
  const external=process.env.NOVIX_EXISTING_STAGE==='1';
  const server=external?null:spawn(process.execPath,['server.mjs'],{cwd:new URL('../',import.meta.url),env,stdio:['ignore','pipe','inherit']});
  const closed=server && once(server,'exit');
  try {
    if(server)await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Staging startup timed out')),10000);
      server.stdout.on('data',s=>{if(String(s).includes('Novix local preview')){clearTimeout(timer);resolve();}});
      closed.then(()=>{clearTimeout(timer);reject(Error('Staging stopped'));});
    });
    for(const [url,selector] of [['https://example.com','body'],['https://en.wikipedia.org/wiki/Internet','h1'],[video,'video']]){
      const ctx=await browser.newContext();
      const startedMs=Date.now();
      const watchdog=setTimeout(()=>ctx.close().catch(()=>{}),220000);
      let result = {};
      try{
        const page=await ctx.newPage();
        const shellStart=performance.now();await page.goto(base);
        const shellLoadMs=Math.round(performance.now()-shellStart);
        const shellTtfbMs=await page.evaluate(()=>{const n=performance.getEntriesByType('navigation')[0];return Math.round(n.responseStart-n.requestStart)});
        const input=page.locator('#topUrlInput');
        await input.fill(url);
        const start=performance.now();await input.press('Enter');
        let found,foundFrame;
        while(!found && performance.now()-start<60000){
          for(const frame of page.frames()){
            if(!frame.parentFrame()?.parentFrame())continue;
            const loc=frame.locator(selector).first();
            if(await loc.isVisible().catch(()=>false)){
              if(url===video || await loc.textContent().then(t=>(url.includes('wikipedia')?t?.includes('Internet'):/documentation examples|Example Domain/i.test(t||''))).catch(()=>false)){found=loc;foundFrame=frame;break;}
            }
          }
          if(!found)await sleep(100);
        }
        if(!found){
          const notice=await page.locator('.notice:visible').first()
            .textContent({timeout:1000}).catch(()=>null);
          throw Error(notice?.trim() || 'Target content did not appear within 60s');
        }
        result={startedMs,shellLoadMs,shellTtfbMs,round,enabled,site:new URL(url).hostname,visibleMs:Math.round(performance.now()-start)};
        if(url===video){
          // Consent can appear after the video element. Use visible player controls
          // and require sustained moving media before starting the acceptance window.
          const locatePlayer=async()=>{
            for(const f of page.frames()){
              if(!f.parentFrame()?.parentFrame())continue;
              const v=f.locator('video').first();
              if(await v.isVisible().catch(()=>false))return {f,v};
            }
          };
          const state=v=>v.evaluate(el=>({
            time:el.currentTime,frames:el.getVideoPlaybackQuality().totalVideoFrames,
            audio:el.webkitAudioDecodedByteCount??null,paused:el.paused,ready:el.readyState,
            muted:el.muted||el.volume===0,ended:el.ended,error:el.error?.code??null,
            connected:el.isConnected
          }));
          let prior,stable=0,lastClick=0,started=false;
          const deadline=performance.now()+35000;
          while(performance.now()<deadline){
            for(const f of page.frames()){
              const decline=f.getByRole('button',{name:/^(Reject all|Tout refuser|Refuser l.utilisation de cookies)/i}).first();
              if(await decline.isVisible().catch(()=>false)){await decline.click({timeout:3000});stable=0;}
            }
            const player=await locatePlayer();
            if(player){
              found=player.v;foundFrame=player.f;
              const now=await state(found).catch(()=>null);
              if(now){
                result.startupState=now;
                if(now.paused&&!now.ended&&performance.now()-lastClick>2000){
                  const play=foundFrame.getByRole('button',{name:/^(?:Play(?:\s*\(k\)| video| keyboard shortcut k)?|Lire(?:\s*\(k\)| Raccourci clavier k)?)$/i}).first();
                  if(await play.isVisible().catch(()=>false)){await play.click({timeout:2000}).catch(()=>{});lastClick=performance.now();}
                }
                if(prior && now.time>prior.time && now.frames>prior.frames && !now.paused && !now.muted && now.ready>=2){
                  result.firstObservedFrameMs??=Math.round(performance.now()-start);
                  if(++stable>=3){started=true;break;}
                }else stable=0;
                prior=now;
              }
            }
            await sleep(500);
          }
          if(!started){console.log(JSON.stringify({...result,pass:false,reason:'No sustained playback before measurement'}));process.exitCode=1;continue;}
          const measured=await found.elementHandle();
          await measured.evaluate(v=>{
            const started=performance.now();
            const events=[];
            v.__novixVerification={waits:0,events};
            for(const type of ['waiting','pause','playing','seeking','seeked','stalled','abort','emptied','ended','error']){
              v.addEventListener(type,()=>{
                if(type==='waiting')v.__novixVerification.waits++;
                if(events.length<40)events.push({
                  type,elapsedMs:Math.round(performance.now()-started),time:v.currentTime,ready:v.readyState
                });
              });
            }
          });
          const baseline=await state(measured);
          const samples=[baseline];
          for(let i=0;i<12;i++){await sleep(5000);samples.push(await state(measured));}
          const end=samples.at(-1);
          result.counterReset=samples.some((sample,i)=>i>0&&(
            sample.time<samples[i-1].time || sample.frames<samples[i-1].frames ||
            (sample.audio!==null && samples[i-1].audio!==null && sample.audio<samples[i-1].audio)
          ));
          ({waits:result.waits,events:result.mediaEvents}=await measured.evaluate(v=>v.__novixVerification));
          result.samples=samples;
          result.mediaSeconds=result.counterReset?null:end.time-baseline.time;
          result.frames=result.counterReset?null:end.frames-baseline.frames;
          result.decodedAudioBytes=result.counterReset||end.audio===null||baseline.audio===null?null:end.audio-baseline.audio;
          result.unmuted=samples.every(s=>!s.muted);
          result.continuous=samples.every((s,i)=>s.connected&&!s.paused&&!s.error&&s.ready>=2&&(!i||s.time>samples[i-1].time));

          if(result.counterReset || !end.connected || end.ready<2 || end.error){
            console.log(JSON.stringify({...result,endedMs:Date.now(),pass:false,reason:'Player reset or lost media before controls verification'}));
            process.exitCode=1;
            continue;
          }
          result.beforeSeek = await measured.evaluate(v => {
            const ranges = r => Array.from({length: Math.min(r.length, 12)}, (_, i) => [r.start(i), r.end(i)]);
            return {time: v.currentTime, ready: v.readyState, buffered: ranges(v.buffered), seekable: ranges(v.seekable), error: v.error?.code};
          });
          result.controls=await measured.evaluate(async v=>{
            v.pause();const paused=v.paused;const target=Math.max(0,v.currentTime-8);
            const sought=new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('Seek timed out')),10000);v.addEventListener('seeked',()=>{clearTimeout(t);resolve()},{once:true})});
            v.currentTime=target;await sought;const seek=Math.abs(v.currentTime-target)<2;
            await v.play();const t=v.currentTime;await new Promise(r=>setTimeout(r,1200));return {paused,seek,resumed:!v.paused&&v.currentTime>t};
          });
          result.pass=result.frames>0&&result.decodedAudioBytes>0&&result.unmuted&&result.mediaSeconds>=58&&result.continuous&&result.waits===0&&Object.values(result.controls).every(Boolean);
          if(!result.pass)process.exitCode=1;
        }
        console.log(JSON.stringify({...result,endedMs:Date.now()}));
      }catch(error){console.log(JSON.stringify({...result,pass:false,endedMs:Date.now(),round,enabled,site:new URL(url).hostname,error:error.name,detail:error.message.split('\n')[0].slice(0,160)}));process.exitCode=1;}
      finally{clearTimeout(watchdog);await ctx.close();}
    }
  }finally{if(server && server.exitCode===null&&server.signalCode===null)server.kill();await closed;}
}
const browser=await chromium.launch({executablePath:findBrowser(chromium),headless:true,...browserFlags});
try{if(process.env.NOVIX_EXISTING_STAGE==='1')await arm(browser,false,0);else for(let round=0;round<3;round++)for(const enabled of (round%2?[true,false]:[false,true]))await arm(browser,enabled,round);}
finally{await browser.close();}
