// In-memory lease for one isolated route. No browsing data is persisted.
export function createRouteLease({onExpire, now=Date.now, schedule=setTimeout, unschedule=clearTimeout, idleMs=60_000, hardDeadline=Infinity}) {
  let closed=false, timer, deadline;
  function close() {
    if(closed)return false;
    closed=true;unschedule(timer);onExpire();return true;
  }
  function check() {
    if(closed)return false;
    if(now()>=deadline){close();return false;}
    return true;
  }
  function renew() {
    if(closed || (deadline!==undefined&&!check()))return false;
    deadline=Math.min(now()+idleMs,hardDeadline);
    if(now()>=deadline){close();return false;}
    unschedule(timer);
    timer=schedule(close,Math.max(1,deadline-now()));timer?.unref?.();
    return true;
  }
  renew();
  return {renew,close,check};
}
