// Count reservations before asynchronous listener setup so concurrent opens share the limit.
export function createAdmission(total, perOwner) {
  const counts=new Map();
  let used=0;
  return function reserve(owner) {
    const count=counts.get(owner)||0;
    if(count>=perOwner||used>=total)return null;
    counts.set(owner,count+1);
    used++;
    let held=true;
    return ()=>{
      if(!held)return;
      held=false;
      used--;
      const remaining=counts.get(owner)-1;
      if(remaining)counts.set(owner,remaining);
      else counts.delete(owner);
    };
  };
}
