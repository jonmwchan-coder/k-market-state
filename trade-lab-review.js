/* Review helpers: original decision provenance, export evidence, finite projection styling. */
(function(root){'use strict';
function makeReview(C){
 const decisionDefinitions={
  "version": "jon-thesis-effort-2026-12-06-v1",
  "marketState": {
    "htf": "Higher-timeframe structural context (existing 65m framework).",
    "regime": "5-minute structural trend or state. Bullish trend = meaningful higher highs and higher lows; bearish trend = meaningful lower lows and lower highs. One minor swing does not establish a flip.",
    "leg": "Current 1-minute directional or rotational leg.",
    "transition": "Expected 1m/5m behavior of the prior bullish or bearish regime is no longer holding; buyer/seller control is becoming unclear, often with overlap or chop. Not necessarily an established range or opposite trend.",
    "range": "Recognizable, defended two-sided boundaries; directional progress remains contained. Distinct from unresolved transition."
  },
  "theses": {
    "Trend continuation": "Expect an already established 5m directional trend to continue. A counter-direction 1m pullback or its reversal is compatible with continuation.",
    "Leg reversal": "Expect the current 1m leg to reverse, without requiring reversal of the 5m regime. If the intended move resumes an established 5m trend, classify primarily as Trend continuation.",
    "Regime reversal / transition": "Expect a meaningful change in 5m directional control: bullish to bearish (lower lows/lower highs), or bearish to bullish (higher highs/higher lows). Can be attempted during transition; an established opposite trend is not required at entry.",
    "Range rotation": "Expect a move away from a defended boundary while the established range remains intact.",
    "Range breakout / release": "Expect price to gain acceptance outside an established range/compression and expand. In an already established 5m trend, a release intended to resume it is primarily Trend continuation.",
    "Reaction only": "Expect a bounded response at a relevant level; no sustained 1m leg, 5m trend or range-boundary-to-boundary move required."
  },
  "effort": {
    "Buyers": "Observed attempts to advance or maintain acceptance above a structurally relevant reference are failing.",
    "Sellers": "Observed attempts to decline or maintain acceptance below a structurally relevant reference are failing.",
    "Neutral": "No clear one-sided failure established at the decision time. May include contested or balanced effort; not proof that neither side is active."
  },
  "effortNotes": "Specify reference, observed attempts and lack of progress/acceptance, opposite response, timeframe and whether the evidence is still relevant. Structural level failure and local 1m failed acceptance/retest are distinct possible scales. No fixed candle count, no compulsory sweep, no inference from later candles. An anticipated failure is not observed failure; use Neutral or leave unrecorded and describe the conditional plan.",
  "precedence": "Choose the primary move intended before entry, not the eventual outcome. 5m continuation takes priority over its 1m pullback reversal; select 5m regime reversal only when a new opposite 5m directional sequence is intended. Range rotation versus breakout depends on whether acceptance outside the range is required. Reaction only means a bounded response, not all trades with short holding periods.",
  "legacy": "Historical Continuation, LTF reversal, Regime reversal, Reaction / scalp, Demonstrated, Partial and Not demonstrated are preserved verbatim; never automatically infer a failing side or retroactively relabel a trade. This is Jon's prospective classification, not DK's formal taxonomy or a validated edge."
};
 const effortSide=value=>Object.hasOwn(decisionDefinitions.effort,value)?value:null;
 const effortDescription=value=>value==='Buyers'?'Buyers failing':value==='Sellers'?'Sellers failing':value==='Neutral'?'No clear failing side':({'Demonstrated':'Legacy: demonstrated opposing failure (side unrecorded)','Partial':'Legacy: partial opposing failure (side unrecorded)','Not demonstrated':'Legacy: failure not demonstrated'}[value]||value||null);
 function thesis(r){
  if(!r)return null;
  const entryAt=r.brokerMatch?.trade?.entryAt??r.fills?.entryAt??r.reportedEntryAt??null;
  const hasOriginal=!r.rawBroker&&r.fields&&Object.keys(r.fields).some(k=>!['direction','instrument','account','label','notes','confluence','paReferences'].includes(k)&&r.fields[k])||!!r.fields?.notes;
  if(!r.plan&&!r.marketAtRecord&&!hasOriginal)return {recordId:r.id,basis:'no_journal',title:'No recorded trade idea',strategy:null,direction:r.fields?.direction||null,steps:[],states:[],facts:[],summary:'Broker execution only — no original reasoning recorded.',notes:'',entryAt,preEntryVerified:false};
  const p=r.plan&&Number.isFinite(r.plan.at)&&r.plan.fields?r.plan:null;
  // Do not promote a late plan or a later journal revision to pre-entry evidence.
  const prospective=!!p&&!r.retrospective&&(entryAt===null||p.at<=entryAt);
  const recordedBefore=entryAt!==null&&r.recordedAt<=entryAt&&!r.retrospective;
  const f=prospective?p.fields:r.fields||{},market=prospective?p.market:r.retrospective?null:r.marketAtRecord;
  const at=prospective?p.at:r.recordedAt, s=market?.state||{};
  const basis=prospective?(entryAt===null?'frozen_plan_fill_unverified':'frozen_before_reported_entry'):r.retrospective||entryAt!==null&&!recordedBefore?'retrospective_or_late':r.status==='live'?(recordedBefore?'recorded_before_reported_entry':'at_submission_unverified'):'at_opportunity_decision';
  const dir=f.direction||r.fields?.direction||null;
  const strategy=f.thesis||f.family||null;
  let title=strategy||'Strategy not recorded',strategyBasis=strategy?'selected':'unknown';
  if(strategy==='Continuation'&&((dir==='Long'&&s.leg==='Down')||(dir==='Short'&&s.leg==='Up'))){title='Pullback continuation';strategyBasis='inferred from selected continuation and opposing leg';}
  const states=[['HTF',s.htf],['Regime',s.regime==='TrendBull'?'Trend ↑':s.regime==='TrendBear'?'Trend ↓':s.regime],['Leg',s.leg],['Lean',s.lean],['Pressure',s.pressure]].map(([label,value])=>({label,value:value??null}));
  if(typeof s.noTrade==='boolean')states.push({label:'Filter',value:s.noTrade?'NO TRADE':'CHOP / not blocked'});
  const effort=effortDescription(f.effort);
  const location=[f.location,f.reference].filter(Boolean).join(' · ');
  const spx=f.spx?'SPX: '+f.spx:null;
  const context=s.regime==='TrendBull'?'Bullish trend':s.regime==='TrendBear'?'Bearish trend':s.regime||null;
  const steps=[context,location||null,effort,spx,dir?dir+' idea':null].filter(Boolean);
  const facts=[f.room?'Room: '+f.room:null,f.invalidation?'Invalidation: '+f.invalidation:null,Array.isArray(f.confluence)&&f.confluence.length?'Confluence: '+f.confluence.join(', '):null].filter(Boolean);
  const notes=String(f.notes||'').trim(),excerpt=notes.replace(/\s+/g,' ').slice(0,180);
  const statement=(dir?dir+' · ':'')+title+(location?' at '+location:'')+(effort?' · '+effort:'')+(spx?' · '+spx:'')+'.';
  const summary=excerpt?statement+' Note: “'+excerpt+(notes.replace(/\s+/g,' ').length>180?'…':'')+'”':statement;
  return {recordId:r.id,basis,title,strategy,strategyBasis,direction:dir,decisionDefinitionsVersion:f.decisionDefinitionsVersion||null,effortSide:effortSide(f.effort),effortDescription:effort,at,entryAt,entrySource:r.brokerMatch?'broker-linked':r.fills?'manual':r.reportedEntryAt?'reported':'unavailable',preEntryVerified:prospective&&entryAt!==null&&!!r.brokerMatch,states,steps,facts,summary,notes,originalFields:f,market,gate:prospective?p.gate:r.gateAtRecord||null,warning:'Original user read / rule-based description only, not independent price-action verification.'};
 }
 function candleEvidence(datasets,day){
  const previous=new Date(Date.parse(day+'T12:00:00Z')-3*86400000).toISOString().slice(0,10),next=new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);
  const start=C.fromET(previous+'T00:00:00')/1000,end=C.fromET(next+'T00:00:00')/1000,rthStart=C.fromET(day+'T09:30:00')/1000,rthEnd=C.fromET(day+'T16:00:00')/1000;
  const sources=[];
  for(const d of datasets||[]){
   const seconds=C.frameSeconds(d.timeframe||'1m'),bars=(d.bars||[]).filter(b=>b.time>=start&&b.time<end);
   if(!bars.length)continue;
   const dayBars=bars.filter(b=>C.etDate(b.time*1000)===day),rth=bars.filter(b=>b.time>=rthStart&&b.time+seconds<=rthEnd&&!b.edge);
   const distinct=new Set(rth.map(b=>b.time));
   const expected=seconds===60?390:seconds===5?4680:null;
   sources.push({id:d.id,symbol:d.symbol,source:d.source,sourceClass:d.sourceClass||null,timeframe:d.timeframe||'1m',files:(d.files||[]).filter(f=>f.first<end&&f.last>=start),bars,coverage:{contextBars:bars.length,dayBars:dayBars.length,rthCompleteBars:distinct.size,rthExpectedBars:expected,rthMissingBars:expected===null?null:Math.max(0,expected-distinct.size),edgeBars:bars.filter(b=>b.edge).length,firstUtc:new Date(bars[0].time*1000).toISOString(),lastUtc:new Date(bars.at(-1).time*1000).toISOString()}});
  }
  return {schema:'dk-trade-lab-candle-sources-v1',timeBasis:'UTC epoch seconds at candle open; ET dates America/New_York',scope:{fromET:previous+' 00:00',toETExclusive:next+' 00:00',reviewDate:day,context:'three prior calendar days + review date when available; not guaranteed complete'},sources,missingSymbols:['NQ','SPX'].filter(sym=>!sources.some(s=>s.symbol===sym&&s.coverage.dayBars>0)),note:'Raw stored OHLCV and source provenance; no imputation, cash/CFD and timeframes remain separate; flagged edge bars are not complete evidence. Attach original CSV exports for missing coverage or reconciliation.'};
 }
 function projectionStyle(x,style={}){
  const tag=x.projectionTag??x.label?.match(/^OR model (\S+)/)?.[1]??'';
  const or=tag==='ORH'||tag==='ORL',mid=tag==='mid',n=Number(tag),color=or?'#ffffff':style.color||(mid?'#facc15':Math.abs(n)<=3?'#22d3ee':'#a78bfa');
  return {...x,trade:false,zone:false,projectionTag:tag,color,width:or?2:Math.max(1,Math.min(4,style.width||1.5)),pattern:or?0:style.pattern??0,opacity:Math.max(0,Math.min(1,style.opacity??0.7)),finite:true,priceLabel:x.low.toFixed(2),endAt:x.effectiveAt+6*3600000+20*60000};
 }
 function reviewNote(x,record,now,id){
  const allowed=['htf','regime','leg','lean','pressure','location','effort','spx','strategy'],statuses=['agreement','disagreement','ambiguous','insufficient_evidence'];
  if(!x||x.recordId!==record.id||!Array.isArray(x.findings)||!x.findings.length)throw Error('Review must reference this exact journal record and include findings.');
  const findings=x.findings.map(f=>{if(!allowed.includes(f.dimension)||!statuses.includes(f.status)||typeof f.explanation!=='string'||!f.explanation.trim())throw Error('Invalid review dimension, status or explanation.');return {dimension:f.dimension,status:f.status,assessment:String(f.assessment??''),explanation:f.explanation};});
  if(new Set(findings.map(f=>f.dimension)).size!==findings.length)throw Error('Duplicate review dimensions.');
  return {id,at:now,kind:'independent_review',text:'Imported independent review — '+findings.map(f=>f.dimension+': '+f.status+' — '+f.explanation).join('\n'),review:{schema:'dk-trade-lab-independent-review-v1',recordId:record.id,findings,source:String(x.source||'external reviewer; imported by user'),reviewedAt:x.reviewedAt||null,evidenceCutoff:x.evidenceCutoff||null,importedAt:now}};
 }
 return {thesis,candleEvidence,projectionStyle,reviewNote,decisionDefinitions,effortSide,effortDescription};
}
const C=typeof module!=='undefined'&&module.exports?require('./trade-lab-core.js'):root.DKTradeLabCore;
const api=makeReview(C);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DKTradeLabReview=api;
})(typeof globalThis!=='undefined'?globalThis:this);
