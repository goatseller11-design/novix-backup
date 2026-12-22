import {accessSync,constants,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {execFileSync} from 'node:child_process';

export function findBrowser(chromium) {
  const candidates=[process.env.CHROME_PATH,chromium.executablePath()];
  const names=['google-chrome-stable','google-chrome','chromium','chromium-browser','brave-browser','microsoft-edge','chrome-headless-shell'];
  for(const dir of (process.env.PATH||'').split(':').filter(Boolean))
    for(const name of names)candidates.push(join(dir,name));
  const apps=['Google Chrome','Google Chrome Canary','Chromium','Brave Browser','Microsoft Edge'];
  if(process.platform==='darwin'){
    const bundles=[];
    for(const dir of ['/Applications',join(homedir(),'Applications')])
      for(const name of apps)bundles.push(join(dir,name+'.app'));
    try {
      bundles.push(...execFileSync('/usr/bin/mdfind',['kMDItemCFBundleIdentifier == "com.google.Chrome*" || kMDItemCFBundleIdentifier == "org.chromium.Chromium" || kMDItemCFBundleIdentifier == "com.brave.Browser" || kMDItemCFBundleIdentifier == "com.microsoft.edgemac"'],{encoding:'utf8',timeout:4000}).trim().split('\n').filter(Boolean));
    }catch{}
    for(const bundle of bundles)for(const name of apps)candidates.push(join(bundle,'Contents/MacOS',name));
  }
  for(const cache of [process.env.PLAYWRIGHT_BROWSERS_PATH,join(homedir(),'Library/Caches/ms-playwright'),join(homedir(),'.cache/ms-playwright')].filter(Boolean)){
    let entries=[];try{entries=readdirSync(cache).sort().reverse()}catch{}
    for(const entry of entries.filter(x=>x.startsWith('chromium')))for(const binary of ['chrome-linux/chrome','chrome-linux64/chrome','chrome-mac/Chromium.app/Contents/MacOS/Chromium','chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing','chrome-headless-shell-linux64/chrome-headless-shell'])candidates.push(join(cache,entry,binary));
  }
  for(const file of candidates.filter(Boolean))try{accessSync(file,constants.X_OK);return file}catch{}
  throw Error('No executable Chromium-family browser found in applications, Spotlight, PATH or Playwright caches.');
}
