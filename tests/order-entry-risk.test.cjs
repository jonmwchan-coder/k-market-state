// Reproducible isolated tests: node tests/order-entry-risk.test.cjs
require('../trade-lab-plan.js');
const P=globalThis.DKTradePlan,C=require('../trade-lab-core.js');
let count=0;
const assert=(v,m)=>{if(!v)throw Error('FAIL: '+m);count++;};
const f={plannedPremiumEntry:'1.20',stressedStopPct:'25',maxLossUsd:'120'};
let r=P.optionRisk(f);
assert(r.recommended===4&&r.quantity===4&&r.plannedLoss===120&&r.extraForNext===30,'base sizing');
r=P.optionRisk({...f,lottoMode:'true'});
assert(r.recommended===1&&r.perContract===120&&r.extraForNext===120,'lotto');
r=P.optionRisk({...f,tradeQuantity:'5'});
assert(r.quantity===5&&r.plannedLoss===150&&r.overBudget,'over budget override');
r=P.optionRisk({...f,tradeQuantity:'2'});
assert(r.quantity===2&&r.plannedLoss===60&&!r.overBudget,'under budget override');
r=P.optionRisk({...f,maxLossUsd:'89.99'});
assert(r.recommended===2&&r.extraForNext===.01,'cent boundary');
r=P.optionRisk({...f,plannedPremiumEntry:'0.01',stressedStopPct:'25.25',maxLossUsd:'0.76'});
assert(r.recommended===3&&r.extraForNext===.25,'fractional cent');
r=P.optionRisk({...f,maxLossUsd:'29'});
assert(r.recommended===0&&r.extraForNext===1,'below one contract');
assert(!P.optionRisk({...f,tradeQuantity:'1.5'}).validOverride,'fractional qty');
assert(!P.optionRisk({...f,tradeQuantity:'-1'}).validOverride,'negative qty');
assert(P.optionRisk({...f,maxLossUsd:''})===null,'no assumed budget');
assert(P.optionRisk({...f,plannedPremiumEntry:'0'})===null,'zero premium');
assert(P.optionRisk({...f,stressedStopPct:'101'})===null,'over 100 percent');
assert(P.optionRisk({...f,plannedPremiumEntry:'100.00'})===null,'premium limit');
assert(P.supportIndex('0DTE','SPX')==='NQ'&&P.supportIndex('0DTE','SPXW')==='NQ','SPX support');
assert(P.supportIndex('0DTE','QQQ')==='SPX'&&P.supportIndex('Futures','NQ')==='SPX','QQQ/futures support');
const clone=C.cloneTradeDraft({id:'fixture',fields:f},{...f,lottoMode:'true',lottoPreviousStressPct:'25',tradeQuantity:'2',confluenceIndex:'NQ'},{handoffId:'fixture-clone',label:'B',now:1});
assert(clone.fields.maxLossUsd==='120'&&clone.fields.tradeQuantity==='2'&&clone.fields.lottoMode==='true'&&clone.fields.lottoPreviousStressPct==='25'&&clone.fields.confluenceIndex==='NQ','clone');
const restored=C.restoreDraftTemplate({id:'fixture-archive',draft:{fields:clone.fields},savedAt:1},{},'fixture-restore',null,2);
assert(restored.fields.tradeQuantity==='2'&&restored.fields.lottoPreviousStressPct==='25','restore');
console.log(count+' Order Entry assertions passed');

// Presets apply only when a user selects a setup; historical legacy 2B is unchanged.
for(const direction of ['Long','Short']){
 const a=C.patternSelectionChange({direction,entryBasis:'Developing PA'},'Anticipatory 2B');
 assert(a.values.entryBasis==='Anticipatory entry'&&a.autoFields.entryBasis==='Anticipatory entry','anticipatory 2B entry basis');
 const selected={direction,pattern:'Anticipatory 2B',...a.values,patternAutoFields:a.autoFields};
 const b=C.patternSelectionChange(selected,'Confirmed 2B');
 assert(b.values.entryBasis==='Qualified retest'&&b.values.thesis==='Leg reversal','confirmed 2B entry basis and existing thesis');
 const confirmed={...selected,pattern:'Confirmed 2B',...b.values,patternAutoFields:b.autoFields};
 assert(C.patternSelectionChange(confirmed,'').values.entryBasis==='','deselect clears untouched automatic basis');
 assert(!Object.hasOwn(C.patternSelectionChange({...confirmed,entryBasis:'Developing PA'},'').values,'entryBasis'),'deselect preserves manually overridden basis');
 assert(!Object.hasOwn(C.patternDirectionChange(confirmed,direction==='Long'?'Short':'Long').values,'entryBasis'),'direction change preserves 2B basis');
 assert(!Object.hasOwn(C.patternPreset('2B',direction),'entryBasis'),'historical legacy 2B preserved');
}
console.log('2B setup preset assertions passed');
