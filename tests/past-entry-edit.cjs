// Run from repository root with node tests/past-entry-edit.cjs.
const assert=require('node:assert/strict'),vm=require('node:vm');
const C=require('../trade-lab-core.js'),src=require('node:fs').readFileSync('trade-lab.js','utf8');
const nodes={},$=id=>nodes[id]??={value:'',dataset:{},style:{},append(){}};
const draft={},ctx={C,$,draft,el:()=>({}),pastTimeDialog:{open:true},pastPicker:{reset:x=>ctx.reset=x},exitPicker:{reset:x=>{ctx.reset=x; $('dkPastExitPickerDate').value=x.date;$('dkPastExitPickerTime').value=x.time;$('dkPastExitPickerSeconds').value=x.seconds;}},tell:(id,msg)=>$(id).message=msg};
vm.runInNewContext(src.slice(src.indexOf('let pastPickerSession='),src.indexOf('function renderCombinedPastState'))+
 '\nthis.copy=(kind,exitLocked=false)=>{pastPickerSession={kind,exitLocked,timeLocked:kind==="exit"};sameTime.onclick();};this.read=pickerTimestamp;',ctx);
$('dkPastPickerDate').value='2025-12-15';
$('dkPastPickerTime').value='10:32';
$('dkPastPickerSeconds').value='';
ctx.copy('entry');
assert.equal(ctx.read('dkPastExitPicker'),'2025-12-15T10:32:00');
$('dkPastPickerSeconds').value='37';ctx.copy('entry');
const at=ctx.read(),exit=ctx.read('dkPastExitPicker');
assert.equal(exit,'2025-12-15T10:32:37');
const pair=C.pastTradeTimes(at,exit);
assert.equal(pair.entryAt,pair.exitAt);
assert.throws(()=>C.pastTradeTimes(at,at.slice(0,17)+'36'),/precede/);
assert.throws(()=>C.pastTradeTimes(at,exit,pair.entryAt-1),/future/);
assert.equal(C.pastTradeTimes(at,'').exitAt,null);
draft.retro={time:at};$('dkPastPickerSeconds').value='01';
ctx.copy('exit');assert.equal(ctx.reset.time,'10:32');assert.equal(ctx.read('dkPastExitPicker'),at);
$('dkPastExitPickerSeconds').value='42';
ctx.copy('entry',true);assert.equal($('dkPastExitPickerSeconds').value,'42');
$('dkPastStillOpen').checked=true;
ctx.copy('entry');assert.equal($('dkPastExitPickerSeconds').value,'42');
const banner=src.slice(src.indexOf('function refreshCaptureModeBanner()'),src.indexOf(" $('dkCaptureCard').dataset.captureMode=mode;"));
vm.runInNewContext(banner+'}\nthis.refresh=refreshCaptureModeBanner;',ctx);
$('dkTradeNoteDraft').value='retained';
for(const id of ['journalId',null]){
 draft.editRecordId=id;ctx.refresh();
 assert.equal($('dkTradeNoteEditor').hidden,!!id);
 assert.equal($('dkTradeNoteDraft').readOnly,!!id);
 assert.equal($('dkTradeNoteDraft').value,'retained');
}
console.log('Past trade timing and journal edit checks passed');
