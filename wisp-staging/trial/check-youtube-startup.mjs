// Acceptance probe only; does not change the application, browser trust, or deployment.
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
import {findBrowser} from './browser-path.mjs';
const require=createRequire(new URL('../engine/package.json',import.meta.url));
const {chromium}=require('playwright-core');
const limit=2000;
const attempts=Number(process.env.NOVIX_RUNS||5);
if(!Number.isInteger(attempts)||attempts<1||attempts>10)throw Error('NOVIX_RUNS must be 1–10');
const preview=new URL(process.argv[2]||'http://127.0.0.1:18986/');
if(preview.username||preview.password||
  !(preview.protocol==='https:'||(preview.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(preview.hostname)))){
  throw Error('Use a private HTTPS preview or Mac loopback URL');
}
const video='https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const browser=await chromium.launch({executablePath:findBrowser(chromium),
  args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
const outcomes=[];
const youtubeFrame=frame=>{
  if(!frame.parentFrame()?.parentFrame())return false;
  try{return /(?:^|[./])youtube\.com(?:[/:?#]|$)/i.test(decodeURIComponent(frame.url()));}
  catch{return false;}
};
const state=f=>f.locator('video').first().evaluate(v=>({
  time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,
  audio:v.webkitAudioDecodedByteCount??null,paused:v.paused,error:v.error?.code??null
}),undefined,{timeout:250}).catch(()=>null);
try {
  for(let run=1;run<=attempts;run++){
    const ctx=await browser.newContext();
    const page=await ctx.newPage();
    const row={run,startMs:null,playback:false,pass:false};
    try{
      await page.goto(preview.href,{waitUntil:'domcontentloaded',timeout:15000});
      const bar=page.locator('#topUrlInput');
      await bar.fill(video,{timeout:5000});
      const t=performance.now();
      await bar.press('Enter',{timeout:5000});
      const deadline=t+20000;
      let first,chosen;
      while(performance.now()<deadline&&!first){
        for(const f of page.frames().filter(youtubeFrame)){
          const now=await state(f);
          if(now&&now.frames>0&&now.time>.25&&!now.paused&&!now.error){
            row.startMs=Math.round(performance.now()-t);first=now;chosen=f;break;
          }
        }
        if(!first)await page.waitForTimeout(75);
      }
      if(first){
        await page.waitForTimeout(3500);
        const end=await state(chosen);
        row.playback=Boolean(end&&!end.paused&&!end.error&&end.time-first.time>=2.5&&
          end.frames>first.frames&&end.audio!==null&&end.audio>(first.audio??0));
        row.pass=row.startMs<=limit&&row.playback;
      }
    }catch(error){row.error=error?.name??'Error';}
    finally{await ctx.close();}
    outcomes.push(row);console.log(JSON.stringify(row));
  }
}finally{await browser.close();}
const samples=outcomes.flatMap(row=>row.startMs===null?[]:[row.startMs]).sort((a,b)=>a-b);
const median=samples.length?(samples[(samples.length-1)>>1]+samples[samples.length>>1])/2:null;
const passed=outcomes.filter(row=>row.pass).length;
console.log(JSON.stringify({targetMs:limit,total:attempts,passed,medianMs:median}));
if(passed!==attempts)process.exitCode=1;
