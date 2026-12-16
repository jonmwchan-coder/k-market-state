// node tests/voice-note.cjs — run the actual composer handlers against an isolated clock.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync('trade-lab.js','utf8');
const voice=fs.readFileSync('trade-lab-dictation.js','utf8');
assert.match(voice,/if\(append\(job,text\)\)\{[^}]*job.field.id==='dkTradeNoteDraft'[^}]*dk-voice-added/);
assert.match(voice,/dk-voice-start[\s\S]*active=job/);
const field=Object.assign(new EventTarget(),{value:'',dataset:{dkTradeNoteCapture:'a'},isConnected:true});
const status={},button={},win=new EventTarget();
let now=0,id=0,busy=false,fail=false;
const timers=new Map();
function tick(ms){
 now+=ms;
 for(const [key,{at,fn}] of timers)if(now>=at){timers.delete(key);fn();}
}
win.DKTradeLabDictation={isBusy:()=>busy};
const ctx={window:win,draft:{handoffId:'a',fields:{}},C:require('../trade-lab-core.js'),
 $:key=>({dkTradeNoteDraft:field,dkTradeNoteStatus:status,dkTradeNoteSubmit:button})[key],
 setTimeout:(fn,ms)=>{timers.set(++id,{fn,at:now+ms});return id;},clearTimeout:key=>timers.delete(key),
 readFields:()=>({...ctx.draft.fields,tradeNoteDraft:field.value}),saveDraft:()=>!fail,uid:()=>String(++id),refreshGate(){}};
vm.runInNewContext(code.slice(code.indexOf('// Only a successfully inserted'),code.indexOf('function renderCaptureNotes()'))+
 'function renderCaptureNotes(){cancelVoiceNote();}\n'+code.slice(code.indexOf('function submitCaptureNote()'),code.indexOf('// Clear only editable capture notes')),ctx);
const emit=name=>field.dispatchEvent(new Event(name));
function type(s){field.value=s;emit('input');}
function dictate(s){type(s);emit('dk-voice-added');}
const notes=()=>ctx.draft.fields.tradeNotes||[];
type('keyboard');tick(6000);assert.equal(notes().length,0);
dictate('voice');tick(4999);type('corrected');tick(4999);assert.equal(notes().length,0);
tick(1);assert.equal(notes()[0].text,'corrected');assert.equal(field.value,'');
dictate('second');tick(4000);emit('dk-voice-start');busy=true;tick(9000);busy=false;
assert.equal(notes().length,1);dictate('second and third');tick(5000);assert.equal(notes().length,2);
dictate('manual');button.onclick();type('new typed');tick(6000);assert.equal(notes().length,3);
dictate('clear');type('');type('typed');tick(5000);assert.equal(notes().length,3);
dictate('composition');emit('compositionstart');tick(7000);assert.equal(notes().length,3);
emit('compositionend');tick(5000);assert.equal(notes().length,4);
dictate('retry');fail=true;tick(5000);assert.equal(notes().length,4);assert.equal(field.value,'retry');
assert.match(status.textContent,/retained/);fail=false;
dictate('away');win.dispatchEvent(new Event('pagehide'));tick(5000);assert.equal(notes().length,4);
dictate('old');ctx.draft.handoffId='b';tick(5000);assert.equal(notes().length,4);
console.log('Order Entry voice idle checks passed');
