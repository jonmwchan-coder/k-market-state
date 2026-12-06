/* Review helpers: original decision provenance, export evidence, finite projection styling. */
(function(root){'use strict';
function makeReview(C){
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
  const effort=f.effort?({'Demonstrated':'Failed opposing effort','Partial':'Partial failed effort','Not demonstrated':'Failed effort not demonstrated'}[f.effort]||f.effort):null;
  const location=[f.location,f.reference].filter(Boolean).join(' · ');
  const spx=f.spx?'SPX: '+f.spx:null;
  const context=s.regime==='TrendBull'?'Bullish trend':s.regime==='TrendBear'?'Bearish trend':s.regime||null;
  const steps=[context,location||null,effort,spx,dir?dir+' idea':null].filter(Boolean);
  const facts=[f.room?'Room: '+f.room:null,f.invalidation?'Invalidation: '+f.invalidation:null,Array.isArray(f.confluence)&&f.confluence.length?'Confluence: '+f.confluence.join(', '):null].filter(Boolean);
  const notes=String(f.notes||'').trim(),excerpt=notes.replace(/\s+/g,' ').slice(0,180);
  const statement=(dir?dir+' · ':'')+title+(location?' at '+location:'')+(effort?' · '+effort:'')+(spx?' · '+spx:'')+'.';
  const summary=excerpt?statement+' Note: “'+excerpt+(notes.replace(/\s+/g,' ').length>180?'…':'')+'”':statement;
  return {recordId:r.id,basis,title,strategy,strategyBasis,direction:dir,at,entryAt,entrySource:r.brokerMatch?'broker-linked':r.fills?'manual':r.reportedEntryAt?'reported':'unavailable',preEntryVerified:prospective&&entryAt!==null&&!!r.brokerMatch,states,steps,facts,summary,notes,originalFields:f,market,gate:prospective?p.gate:r.gateAtRecord||null,warning:'Original user read / rule-based description only, not independent price-action verification.'};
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
 return {thesis,candleEvidence,projectionStyle,reviewNote};
}
const C=typeof module!=='undefined'&&module.exports?require('./trade-lab-core.js'):root.DKTradeLabCore;
const api=makeReview(C);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DKTradeLabReview=api;
})(typeof globalThis!=='undefined'?globalThis:this);
