import {chromium} from 'playwright-core';
import {writeFile} from 'node:fs/promises';
const base='http://127.0.0.1:18975/';
const video='https://www.youtube.com/watch?v=YE7VzlLtp-4';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const report={date:new Date().toISOString(),note:'Local same-egress direct and stock reference. No real login; decoded audio is not physical audible output. Ads/consent/challenges may prevent a valid trial.',runs:{}};
async function locate(page){
  for(const frame of page.frames()){
    const loc=frame.locator('video').first();
    if(await loc.isVisible().catch(()=>false))return loc;
  }
}
async function sample(loc){return loc.evaluate(v=>({time:v.currentTime,ready:v.readyState,paused:v.paused,muted:v.muted,volume:v.volume,frames:v.getVideoPlaybackQuality?.().totalVideoFrames??null,audio:v.webkitAudioDecodedByteCount??null,error:v.error?.code??null}),undefined,{timeout:3000});}
async function run(browser,mode){
  const context=await browser.newContext();const page=await context.newPage();
  const out={samples:[],errors:[],pass:false};
  page.on('pageerror',e=>{if(out.errors.length<20)out.errors.push(e.name);});
  try{
    await page.goto(mode==='direct'?video:base,{waitUntil:'domcontentloaded',timeout:45000});
    if(mode==='reference'){
      await page.getByRole('button',{name:'Open'}).waitFor({timeout:25000});
      await page.locator('input').fill(video);
      await page.getByRole('button',{name:'Open'}).click({timeout:25000});
    }
    let loc;
    const deadline=Date.now()+45000;
    while(Date.now()<deadline && !loc){loc=await locate(page);if(!loc)await sleep(1000);}
    if(!loc)throw Error('No visible video (consent, challenge, or navigation may be blocking playback)');
    if((await sample(loc)).paused)await loc.click({timeout:5000}).catch(()=>{});
    // Do not suppress provider challenges or automatically submit consent choices.
    let first;
    const startup=Date.now()+25000;
    while(Date.now()<startup){first=await sample(loc);if(first.ready>=2&&!first.paused&&first.time>0)break;await sleep(1000);}
    if(!first || first.ready<2 || first.paused || first.time<=0){out.samples.push(first);throw Error('Video did not start');}
    for(let i=0;i<=60;i++){out.samples.push(await sample(loc));if(i<60)await sleep(1000);}
    const a=out.samples[0],b=out.samples.at(-1);
    const advances=out.samples.slice(1).map((s,i)=>s.time-out.samples[i].time);
    out.mediaProgress=b.time-a.time;
    out.videoDecoded=a.frames!==null&&b.frames>a.frames;
    out.audioDecoded=a.audio!==null&&b.audio>a.audio;
    out.unmuted=out.samples.every(s=>!s.muted&&s.volume>0);
    out.continuous=out.mediaProgress>=58&&advances.every(d=>d>0&&d<5)&&out.samples.every(s=>!s.paused&&!s.error&&s.ready>=2);
    out.adsUnverified=true;
    // Exercise media controls without counting them as UI or fullscreen validation.
    await loc.evaluate(v=>v.pause());out.pause=(await sample(loc)).paused;
    await loc.evaluate(v=>v.play(),undefined,{timeout:5000});await sleep(1500);out.resume=!(await sample(loc)).paused;
    const before=(await sample(loc)).time;await loc.evaluate(v=>{v.currentTime=Math.max(0,v.currentTime-10)});await sleep(1500);out.seek=(await sample(loc)).time<before-2;
    out.measurementPass=out.continuous&&out.videoDecoded&&out.audioDecoded&&out.unmuted&&out.pause&&out.resume&&out.seek;
    out.pass=false; // Content identity, actual audible output, and fullscreen still require verification.
  }catch(e){out.failure=e.message.split('\n')[0];}finally{await context.close();}
  return out;
}
let browser;
try{
  browser=await chromium.launch({headless:false,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'})});
  for(const mode of ['direct','reference']){console.log('Testing',mode);report.runs[mode]=await run(browser,mode);console.log(mode,report.runs[mode].failure??`media measurement: ${report.runs[mode].measurementPass}`);}
}catch(e){report.launchError=e.message.split('\n')[0];}finally{if(browser)await browser.close();await writeFile('browser-results.json',JSON.stringify(report,null,2)+'\n');console.log('Saved browser-results.json. Preview remains running.');}
