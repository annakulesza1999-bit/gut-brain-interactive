// Optional participant recovery only. No names, answers, presenter credentials,
// invitation tokens or URLs are stored here. Storage errors fail safely.
const PREFIX='gm_participant_recovery_';
const SIX_HOURS=6*60*60*1000;
const validCode=code=>typeof code==='string'&&/^[A-Z0-9-]{4,12}$/.test(code);
const validToken=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
const storage=()=>{try{return globalThis.localStorage;}catch{return null;}};
export function readRecovery(code,now=Date.now(),store=storage()){
 if(!validCode(code)||!store)return null;
 try{const item=JSON.parse(store.getItem(PREFIX+code)||'null');
 if(item&&validToken(item.token)&&Number.isFinite(item.expiresAt)&&item.expiresAt>now&&item.expiresAt<=now+SIX_HOURS)return item;
 if(item)store.removeItem(PREFIX+code);
 }catch{}
 return null;
}
export function saveRecovery(code,token,expiresAt,now=Date.now(),store=storage()){
 if(!store||!validCode(code)||!validToken(token)||!Number.isFinite(expiresAt)||expiresAt<=now)return false;
 try{store.setItem(PREFIX+code,JSON.stringify({token,expiresAt:Math.min(expiresAt,now+SIX_HOURS)}));return true;}catch{return false;}
}
export function forgetRecovery(code,store=storage()){
 if(!validCode(code)||!store)return;try{store.removeItem(PREFIX+code);}catch{}
}
export function pruneRecoveries(now=Date.now(),store=storage()){
 if(!store)return;try{const keys=Array.from({length:store.length},(_,i)=>store.key(i));for(const key of keys)if(key?.startsWith(PREFIX))readRecovery(key.slice(PREFIX.length),now,store);}catch{}
}
