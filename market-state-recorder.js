/* Origin-only Market State recording. Device preferences and unfinished cycles stay local. */
(function(root){'use strict';
function create({storage,now=()=>Date.now(),uuid,owner=()=>null,sink,onError=()=>{}}){
 const prefix='dk-market-state-recorder-v1:',pref=prefix+'enabled',deviceKey=prefix+'device',pendingKey=prefix+'pending',gapKey=prefix+'gap',out=prefix+'out:';
 const dimensions=['htf','regime','leg','lean','pressure','noTrade'];
 function protect(fn){try{return fn();}catch(e){onError(e);return false;}}
 function enabled(){return protect(()=>{const v=storage.getItem(pref);return v===null||v==='on';});}
 function parse(key){const raw=storage.getItem(key);return raw===null?null:JSON.parse(raw);}
 function device(){let id=storage.getItem(deviceKey);if(!id){id=uuid();storage.setItem(deviceKey,id);}return id;}
 function belongs(row){return !row.owner||row.owner===owner();}
 function row(type,at,fields={}){return {id:uuid(),at,type,recordingVersion:1,deviceId:device(),source:'local_user_action',...fields};}
 function snapshot(state){return Object.fromEntries(dimensions.map(k=>[k,state[k]??null]));}
 function enqueue(event){const key=out+event.id,prior=parse(key);if(prior){if(JSON.stringify(prior.event)!==JSON.stringify(event))throw Error('Conflicting recorder event retained: '+event.id);return;}storage.setItem(key,JSON.stringify({owner:owner(),event}));}
 function pending(){const p=parse(pendingKey);if(p&&!belongs(p))throw Error('Recorder decision belongs to a different local account; retained for recovery.');return p;}
 function put(p){storage.setItem(pendingKey,JSON.stringify(p));}
 function keys(){const a=[];for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k?.startsWith(out))a.push(k);}return a;}
 function drain(){let ok=true;for(const key of keys()){const e=parse(key);if(!e||!belongs(e)){ok=false;continue;}if(sink(e.event)===true)storage.removeItem(key);else ok=false;}return ok;}
 function settle(at=now()){
  return protect(()=>{const p=pending();if(!p||p.deadline>at)return true;
   if(enabled())enqueue({id:p.id,at:p.deadline,type:'market_state_locked',recordingVersion:1,deviceId:p.deviceId,source:'local_decision_window',lockTimeBasis:'absolute_edit_deadline',cycleStartedAt:p.startedAt,lastInputAt:p.lastInputAt,editUntil:p.deadline,lockUntil:p.lockUntil,changedFields:p.changedFields,state:p.state});
   storage.removeItem(pendingKey);return drain();
  });
 }
 function gap(at){if(storage.getItem(gapKey)==='1')return true;enqueue(row('unrecorded_change',at));storage.setItem(gapKey,'1');return drain();}
 function selection({state,deadline,lockUntil,started,field,at=now()}){
  return protect(()=>{settle(at);if(!enabled())return gap(at);
   let p=pending();
   if(started){if(!Number.isFinite(deadline)||deadline<=at)throw Error('Invalid recorder decision deadline');p={owner:owner(),id:uuid(),deviceId:device(),deadline,lockUntil,startedAt:at,lastInputAt:at,changedFields:[],state:snapshot(state)};storage.removeItem(gapKey);}
   if(!p||p.deadline!==deadline||at>=deadline)return gap(at);
   p={...p,lastInputAt:at,changedFields:[...new Set([...p.changedFields,field])],state:snapshot(state)};put(p);return true;
  });
 }
 function independent(type,state,at=now()){
  return protect(()=>{settle(at);if(!enabled())return gap(at);
   const field=type==='pressure_change'?'pressure':type==='filter_change'?'noTrade':null;
   if(!field&&type!=='reset')throw Error('Unknown recorder observation');
   const p=pending();
   if(p&&at<p.deadline)put({...p,lastInputAt:at,changedFields:[...new Set([...p.changedFields,...(field?[field]:dimensions)])],state:snapshot(state)});
   enqueue(row(type,at,field?{observation:{field,value:state[field]},duringEdit:!!(p&&at<p.deadline)}:{state:snapshot(state),duringEdit:!!(p&&at<p.deadline)}));return drain();
  });
 }
 function toggle(){return protect(()=>{const at=now(),was=enabled();settle(at);const p=pending(),next=!was;storage.setItem(pref,next?'on':'off');if(p)storage.removeItem(pendingKey);storage.removeItem(gapKey);enqueue(row(next?'recording_resumed':'recording_paused',at));return drain();});}
 function flush(){return protect(()=>{const settled=settle();return drain()&&settled!==false;});}
 function rawRecovery(){return protect(()=>Object.fromEntries([pendingKey,...keys()].map(k=>[k,storage.getItem(k)]).filter(([,v])=>v!==null)))||{};}
 function recoveryEvents(){return protect(()=>keys().map(parse).filter(x=>x&&belongs(x)).map(x=>x.event))||[];}
 return {enabled,device,selection,independent,toggle,settle,flush,rawRecovery,recoveryEvents,preferenceKey:pref};
}
function evaluationStates(states){
 const exclusions=new Set(states.filter(x=>x.type==='market_state_capture_removed').map(x=>x.captureId));
 return states.filter(x=>x.type!=='market_state_capture_removed'&&!(x.type==='market_state_locked'&&exclusions.has(x.id)));
}
function session(states,start,end){
 const rows=evaluationStates(states).filter(x=>x.recordingVersion===1&&typeof x.deviceId==='string'&&Number.isFinite(x.at)).slice().sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
 const carry=new Map();for(const e of rows){if(e.at>=start)break;carry.set(e.deviceId,e);}
 return {schema:'dk-market-state-history-v1',events:rows.filter(x=>x.at>=start&&x.at<end),priorEventByDevice:[...carry.values()],instructions:'Only market_state_locked is a confirmed decision-window snapshot. at is its absolute lock deadline in UTC epoch milliseconds; cycleStartedAt and lastInputAt identify interaction timing. changedFields lists actual inputs; inherited values are not separately reconfirmed. Pressure and filter events contain only their changed field. Reset is explicit, not a trade. Pause/resume and unrecorded_change contain no test classifications; never carry a prior state through a gap or infer inactivity from missing events. History is per device; other devices can continue recording. Legacy states are not verified locks. Use only candles closed by the observation timestamp; 1m or coarser bars cannot reconstruct intrabar seconds. No trades does not mean no observations; do not infer intent or forgotten updates from age alone.'};
}
const api={create,session,evaluationStates};if(typeof module==='object'&&module.exports)module.exports=api;else root.DKMarketStateRecorder=api;
})(typeof window!=='undefined'?window:globalThis);
