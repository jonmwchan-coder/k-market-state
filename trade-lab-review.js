/* Review helpers: original decision provenance, export evidence, finite projection styling. */
(function(root){'use strict';
function makeReview(C){
 const previousDecisionDefinitions={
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
 const v2DecisionDefinitions={
  "version": "jon-thesis-effort-2026-12-06-v2",
  "marketState": {
    "htf": "Higher-timeframe structural context (existing 65m framework).",
    "regime": "5-minute structural trend or state. Bullish trend = meaningful higher highs and higher lows; bearish trend = meaningful lower lows and lower highs. One minor swing does not establish a flip.",
    "leg": "Current 1-minute directional or rotational leg.",
    "transition": "Expected 1m/5m behavior of the prior bullish or bearish regime is no longer holding; buyer/seller control is becoming unclear, often with overlap or chop. Not necessarily an established range or opposite trend.",
    "range": "Recognizable, defended two-sided boundaries; directional progress remains contained. Distinct from unresolved transition."
  },
  "theses": {
    "Trend continuation": "Expect an already established 5m directional trend to continue. A counter-direction 1m pullback or its reversal is compatible with continuation.",
    "Regime reversal / transition": "Expect a meaningful change in 5m directional control: bullish to bearish (lower lows/lower highs), or bearish to bullish (higher highs/higher lows). Can be attempted during transition; an established opposite trend is not required at entry.",
    "Leg reversal": "Expect the existing 1m leg to reverse, without requiring a reversal of the 5m regime. If the intended move resumes an established 5m trend, use Trend continuation instead.",
    "Leg continuation": "Expect an already established 1m directional leg to continue without requiring continuation or reversal of a 5m trend. Particularly useful for a counter-regime recovery/decline or a directional leg within transition. If the intended move resumes an established aligned 5m trend, use Trend continuation instead; if the objective is a defined range rotation or release, use that thesis.",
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
  "precedence": "Choose the primary intended move before entry, not the eventual result. Established aligned 5m continuation takes priority over its 1m pullback/reversal/continuation. A new opposite 5m directional sequence is Regime reversal / transition. Otherwise Leg reversal changes current 1m direction; Leg continuation follows it. Use range rotation/release when that boundary behavior is the primary thesis. Reaction only is a bounded response without requiring a sustained leg. Expected move is a separate target/management intention.",
  "legacy": "Historical Continuation, LTF reversal, Regime reversal, Reaction / scalp, Demonstrated, Partial and Not demonstrated are preserved verbatim; never automatically infer a failing side or retroactively relabel a trade. This is Jon's prospective classification, not DK's formal taxonomy or a validated edge.",
  "expectedMove": {
    "Bounded move": "Expect a finite structural move toward a named opposing reference, without relying on sustained directional expansion. Size of move is relative to structure, not a fixed point count.",
    "Directional expansion": "Expect sustained directional progress through intermediate structure toward a larger structural destination. A runner is conditional on subsequent price action; not a guarantee or permission to ignore the first obstruction."
  },
  "effortScope": {
    "Structural battle": "Failed progress or acceptance at a consequential AOI, DK level, original swing or other active structural reference across the relevant battle. Assess meaningful attempts, results and current control; duration alone does not establish failure.",
    "Local PA": "Observed execution-scale 1m failure to advance or maintain acceptance, e.g. sweep/fail/return or failed retest of an original reference, including the first shoulder line. No compulsory sweep or candle count.",
    "Both": "The same failing side is supported by BOTH a relevant structural battle and local PA at the decision time. Do not select merely because both timeframes were viewed; conflicting sides require notes and Neutral if no clear common assessment."
  },
  "entryBasis": {
    "Planned retest": "A relevant response or failed effort has already been observed and remains valid. Plan a limit at a subsequent structural retest; reassess if intervening acceptance/control changes before fill. The retest itself is still prospective.",
    "Anticipatory entry": "Plan to enter in expectation of a response that is not yet established by the relevant price-action evidence. A preplanned price or confluence alone does not make this a demonstrated retest."
  },
  "entryBasisNotes": "These choices describe the evidence basis at the time of arming, not the order type or eventual outcome. Leave unrecorded when neither fits (e.g. direct qualified release without a retest), and explain in notes. Anticipatory is a descriptive tag, not an automatic grade or approval.",
  "reviewStandard": "Record the user's original state and thesis unchanged. Independently reconstruct relevant complete 5m/1m bars, structural swings, references and response before the arm/fill cutoff, without using later candles, P/L or user labels to anchor the independent read. Compare after reconstruction; distinguish user intent from independently supported market structure. Record agreement, disagreement, ambiguous, or insufficient evidence, with exact timestamps/references and rationale. One-minute data cannot establish precise within-minute ordering or every discretionary read. Imported independent reviews and tags never replace original labels."
};
 const v3DecisionDefinitions={...v2DecisionDefinitions,version:'jon-thesis-effort-2026-12-07-v3',entryBasis:{...v2DecisionDefinitions.entryBasis,Reactionary:'Enter in response to developing price action suggesting an imminent move, rather than a previously planned retest. Record the actual observed cue and location, distinguish emerging evidence from expectation, and define invalidation. This describes the decision basis, not confirmation or approval.'},entryBasisNotes:'These choices describe the evidence basis when deciding or arming, not the order type or eventual outcome. Planned retest follows an earlier observed response; anticipatory expects a response not yet established; reactionary acts on a developing price-action cue in real time. Leave unrecorded and explain in notes if none fits. The label is descriptive, not an automatic grade or approval.'};
 const v4DecisionDefinitions={...v3DecisionDefinitions,version:'jon-thesis-effort-2026-12-10-v4',
  effort:{Buyers:'Observe buyers attempting a structural objective; not an assertion of failure.',Sellers:'Observe sellers attempting a structural objective; not an assertion of failure.'},
  effortNotes:'Describe the selected side and what is known now. Pending is anticipated evidence, not observed failure. Progressing, Stalling, Failed and Achieved describe that side, not the intended trade. No compulsory sweep or fixed candle count.',
  effortAttempt:{'Break through':'Overcome a structural reference.','Hold beyond':'Maintain acceptance beyond the reference.','Reclaim':'Recover lost structure.','Continue leg':'Make directional progress in an existing leg.'},
  effortStatus:{Pending:'Expected interaction has not occurred.',Progressing:'The selected side is making progress.',Stalling:'Progress is diminishing; not necessarily failed.',Failed:'The selected objective has been rejected or lost.',Achieved:'The selected objective has already been accomplished.'},
  approachQuality:{'Shallow pullback':'Existing directional control remains intact.','Deepening pullback':'Opposing progress is increasing.','Decelerating':'Opposing effort weakens into structure.','Strong opposing move':'Aggressive movement against the proposed trade.','Rotation / Chop':'Contested overlapping action.','Retest after reaction':'Returning to relevant structure after an observed meaningful response.'},
  entryBasis:{'Anticipatory entry':'Expect a favorable response based on location and context; not yet demonstrated.','Qualified retest':'Earlier relevant structural evidence remains valid; plan a return to structure. The planned retest remains prospective.','Developing PA':'The way the current candle or immediate price action is forming is the entry trigger. Evidence is still developing.','Confirmed Trigger':'A defined PA trigger has already occurred, e.g. completed strong rejection or clear sweep, failed acceptance and reclaim. A candle close is not universally required.'},
  entryBasisNotes:'These are the evidence bases at decision time, not order type or outcome. Do not relabel later.',
  spxContext:{Aligned:'General directional PA supports the trade.','Analogous S/R - anticipated':'Expect corresponding NQ and SPX interactions; response not established.','Analogous S/R - responding':'SPX has demonstrated a supportive reaction.','Divergence (aligned with trade)':'Relative structural divergence supports the trade. Blank means unrecorded, not opposition.'},
  tradePlan:'Manual underlying prices; execution stop distance and structural invalidation are separate. Target R uses execution/underlying stop distance, not realized or net R. No live feed or orders.',
  legacy:'Historical labels retain their original definitions; new observedEffortSide is distinct from the old failing-effort field. Never infer failure from the default side or retroactively relabel historical entries.'};
 const decisionDefinitions={...v4DecisionDefinitions,version:'jon-thesis-effort-2026-12-10-v5',
  effort:{Buyers:'Track the buyers whose structural objective is relevant to the decision, whether anticipated or already observed.',Sellers:'Track the sellers whose structural objective is relevant to the decision, whether anticipated or already observed.'},
  effortNotes:'Choose the side and objective most relevant to your decision, not automatically the opposite side. Pending is a prospective interaction not yet observed. The status describes the selected objective at decision time. A qualified continuation may track the trade-aligned side continuing the leg; do not invent a separate opposing failure. No compulsory sweep or fixed candle count.',
  effortStatus:{...v4DecisionDefinitions.effortStatus,Pending:'The monitored interaction is anticipated and has not yet occurred.'},
  entryBasis:{'Anticipatory entry':v4DecisionDefinitions.entryBasis['Anticipatory entry'],'Qualified retest':v4DecisionDefinitions.entryBasis['Qualified retest'],'Developing 1min Candles':'The formation of the developing 1-minute candle or sequence is the entry trigger. Evidence is developing, not necessarily confirmed.','Confirmed Trigger':v4DecisionDefinitions.entryBasis['Confirmed Trigger']},
  legacy:'Historical labels and definitions are preserved, including Developing PA and the provenance of formerly auto-selected effort sides. Never infer failure or relabel historical entries.'};
 const definitionsCatalog={[previousDecisionDefinitions.version]:previousDecisionDefinitions,[v2DecisionDefinitions.version]:v2DecisionDefinitions,[v3DecisionDefinitions.version]:v3DecisionDefinitions,[v4DecisionDefinitions.version]:v4DecisionDefinitions,[decisionDefinitions.version]:decisionDefinitions};
 const effortSide=value=>Object.hasOwn(v3DecisionDefinitions.effort,value)?value:null;
 const effortDescription=value=>value==='Buyers'?'Buyers failing':value==='Sellers'?'Sellers failing':value==='Neutral'?'No clear failing side':({'Demonstrated':'Legacy: demonstrated opposing failure (side unrecorded)','Partial':'Legacy: partial opposing failure (side unrecorded)','Not demonstrated':'Legacy: failure not demonstrated'}[value]||value||null);
 const effortSummary=f=>f?.observedEffortSide?[f.observedEffortSide+' observed',f.effortAttempt,f.effortStatus].filter(Boolean).join(' · '):effortDescription(f?.effort);
 const retrospectiveStateChoices={htf:['Bullish','Neutral','Bearish','Transition','Range'],regime:['TrendBull','TrendBear','Transition','Range'],leg:['Up','Rotational','Down'],lean:['Long','Neutral','Short'],pressure:['Bullish','Neutral','Bearish'],noTrade:[true,false]};
 function retrospectiveStateValue(fields){
  const x=fields?.retrospectiveMarketState;if(!x||x.retrospective!==true||!x.state||typeof x.state!=='object')return null;
  const state={};for(const [key,values] of Object.entries(retrospectiveStateChoices))if(values.includes(x.state[key]))state[key]=x.state[key];
  const current=x.captureMethod==='current_state_confirmed',automatic=x.captureMethod==='current_state_at_open',custom=x.captureMethod==='custom_state_from_current',reassigned=x.captureMethod==='current_state_copied_unconfirmed',correction=x.captureMethod==='saved_trade_correction';
  return {schema:'dk-retrospective-market-state-v1',state,entryReferenceAt:Number.isFinite(x.entryReferenceAt)?x.entryReferenceAt:null,recordedAt:Number.isFinite(x.recordedAt)?x.recordedAt:null,retrospective:true,...(current||automatic||custom||reassigned||correction?{captureMethod:x.captureMethod}:{}),source:correction?'User corrected a submitted trade after recording; original evidence retained':custom?'Current-state copy with user-customized trade selections; historical applicability unverified':reassigned?'Current state copied retrospectively; original confirmation does not apply to changed entry time':automatic?'Current Market State copied when past-trade editor opened; not confirmed as the historical entry state or contemporaneous evidence':current?'Current Market State explicitly confirmed unchanged at reported entry; copied after trade, not contemporaneous evidence':'User recollection entered after trade; not contemporaneous evidence'};
 }
 function makeRetrospectiveState(state,entryReferenceAt,recordedAt,captureMethod){
  return retrospectiveStateValue({retrospectiveMarketState:{state,entryReferenceAt,recordedAt,retrospective:true,captureMethod}});
 }
 function retrospectiveStateRows(state){
  const s=state||{},rows=[['HTF',s.htf],['Regime',s.regime==='TrendBull'?'Trend ↑':s.regime==='TrendBear'?'Trend ↓':s.regime],['Leg',s.leg],['Lean',s.lean],['Pressure',s.pressure]].map(([label,value])=>({label,value:value??null}));
  if(typeof s.noTrade==='boolean')rows.push({label:'Filter',value:s.noTrade?'NO TRADE':'Not blocked'});return rows;
 }
 function thesis(r){
  if(!r)return null;
  const entryAt=r.brokerMatch?.trade?.entryAt??r.fills?.entryAt??C.manualEntryAt(r)??r.reportedEntryAt??null;
  const hasOriginal=!r.rawBroker&&r.fields&&Object.keys(r.fields).some(k=>!['direction','instrument','account','label','notes','confluence','paReferences'].includes(k)&&r.fields[k])||!!r.fields?.notes;
  if(!r.plan&&!r.marketAtRecord&&!hasOriginal)return {recordId:r.id,basis:'no_journal',title:'No recorded trade idea',strategy:null,direction:r.fields?.direction||null,steps:[],states:[],facts:[],summary:'Broker execution only — no original reasoning recorded.',notes:'',entryAt,preEntryVerified:false};
  const p=r.plan&&Number.isFinite(r.plan.at)&&r.plan.fields?r.plan:null;
  // Do not promote a late plan or a later journal revision to pre-entry evidence.
  const restored=r.restoredDraftContext?.schema==='dk-restored-draft-context-v1'?r.restoredDraftContext:null;
  const prospective=!!p&&!r.retrospective&&!restored&&(entryAt===null||p.at<=entryAt);
  const recordedBefore=entryAt!==null&&r.recordedAt<=entryAt&&!r.retrospective;
  const f=prospective?p.fields:r.fields||{},market=prospective?p.market:restored?restored.selected?.market||null:r.retrospective?null:r.marketAtRecord;
  const at=prospective?p.at:r.recordedAt, recalled=r.retrospective&&!restored?retrospectiveStateValue(f):null, s=market?.state||recalled?.state||{};
  const basis=prospective?(entryAt===null?'frozen_plan_fill_unverified':'frozen_before_reported_entry'):restored||r.retrospective||entryAt!==null&&!recordedBefore?'retrospective_or_late':r.status==='live'?(recordedBefore?'recorded_before_reported_entry':'at_submission_unverified'):'at_opportunity_decision';
  const dir=f.direction||r.fields?.direction||null;
  const strategy=f.thesis||f.family||null;
  let title=strategy||'Strategy not recorded',strategyBasis=strategy?'selected':'unknown';
  if(strategy==='Continuation'&&((dir==='Long'&&s.leg==='Down')||(dir==='Short'&&s.leg==='Up'))){title='Pullback continuation';strategyBasis='inferred from selected continuation and opposing leg';}
  const states=[['HTF',s.htf],['Regime',s.regime==='TrendBull'?'Trend ↑':s.regime==='TrendBear'?'Trend ↓':s.regime],['Leg',s.leg],['Lean',s.lean],['Pressure',s.pressure]].map(([label,value])=>({label,value:value??null}));
  if(typeof s.noTrade==='boolean')states.push({label:'Filter',value:s.noTrade?'NO TRADE':'CHOP / not blocked'});
  const effort=effortSummary(f);
  const location=[f.location,f.reference].filter(Boolean).join(' · ');
  const spxText=C.spxSummary(f),spx=spxText?(f.confluenceIndex||'SPX')+': '+spxText:null;
  const context=s.regime==='TrendBull'?'Bullish trend':s.regime==='TrendBear'?'Bearish trend':s.regime||null;
  const steps=[context,f.pattern?'Setup: '+f.pattern:null,location||null,effort,f.effortScope?'Scope: '+f.effortScope:null,f.entryBasis?'Entry: '+f.entryBasis:null,spx,dir?dir+' idea':null,f.expectedMove?'Expected: '+f.expectedMove:null].filter(Boolean);
  const facts=[f.pattern?'User-selected setup: '+f.pattern:null,f.expectedMove?'Expected: '+f.expectedMove:null,f.room?'Room (legacy): '+f.room:null,f.approachQuality?'Approach: '+f.approachQuality:null,f.plannedEntry?'Planned entry: '+f.plannedEntry:null,f.plannedPremiumEntry?'Planned premium entry: '+f.plannedPremiumEntry:null,f.plannedLossPct?'Planned loss: '+f.plannedLossPct+'%':null,f.stressLossMultiple?'Stress loss multiple: '+f.stressLossMultiple+'×':null,f.stressedStopPct?'Stress loss: '+f.stressedStopPct+'%':null,f.maxLossUsd?'Max loss USD: '+f.maxLossUsd:null,f.lottoMode==='true'?'Lotto: full premium risk':null,f.plannedTradeQuantity!=null?'Planned quantity: '+f.plannedTradeQuantity:null,f.plannedStressLossUsd!=null?'Planned stress loss USD: '+f.plannedStressLossUsd:null,f.executionStopPoints&&f.instrument!=='0DTE'?'Stop points: '+f.executionStopPoints:null,f.structuralInvalidationPrice?'Structural wrong: '+f.structuralInvalidationPrice:null,f.invalidationBasis?'Wrong basis: '+f.invalidationBasis:null,f.tp1?'TP1: '+f.tp1:null,f.tp2?'TP2: '+f.tp2:null,f.entryBasis?'Entry: '+f.entryBasis:null,f.invalidation?'Invalidation: '+f.invalidation:null,Array.isArray(f.confluence)&&f.confluence.length?'Confluence: '+f.confluence.join(', '):null,Array.isArray(f.confluence)&&f.confluence.includes('GEX')&&f.gexWallPrice&&Number.isFinite(Number(f.gexWallPrice))&&Number(f.gexWallPrice)>0?'GEX wall (user recorded): '+(f.gexWallSymbol||'SPX')+' '+f.gexWallPrice:null].filter(Boolean);
  const notes=String(f.notes||'').trim(),excerpt=notes.replace(/\s+/g,' ').slice(0,180);
  const statement=(dir?dir+' · ':'')+title+(f.pattern?' · '+f.pattern:'')+(location?' at '+location:'')+(effort?' · '+effort:'')+(spx?' · '+spx:'')+(f.effortScope?' · '+f.effortScope:'')+(f.entryBasis?' · '+f.entryBasis:'')+(f.expectedMove?' · '+f.expectedMove:'')+'.';
  const summary=excerpt?statement+' Note: “'+excerpt+(notes.replace(/\s+/g,' ').length>180?'…':'')+'”':statement;
  return {recordId:r.id,basis,title,strategy,strategyBasis,direction:dir,pattern:f.pattern||null,decisionDefinitionsVersion:f.decisionDefinitionsVersion||null,effortSide:effortSide(f.effort),observedEffortSide:f.observedEffortSide||null,effortAttempt:f.effortAttempt||null,effortStatus:f.effortStatus||null,approachQuality:f.approachQuality||null,effortDescription:effort,effortScope:f.effortScope||null,entryBasis:f.entryBasis||null,expectedMove:f.expectedMove||null,at,entryAt,entrySource:r.brokerMatch?'broker-linked':r.fills?'manual':r.reportedEntryAt?'reported':'unavailable',preEntryVerified:prospective&&entryAt!==null&&!!r.brokerMatch,states,steps,facts,summary,notes,originalFields:f,market,retrospectiveMarketState:recalled,...(restored?{restoredDraftContext:restored}:{}),stateProvenance:restored?C.draftMarketSourceText(restored.selected?.source)+'; draft checkpoint and restoration times retained; not verified entry evidence':recalled?(recalled.captureMethod==='custom_state_from_current'?'user-customized copy of current state; historical applicability unverified; not contemporaneous evidence':recalled.captureMethod==='current_state_copied_unconfirmed'?'current state copied retrospectively; confirmation does not apply to revised entry time':recalled.captureMethod==='current_state_at_open'?'automatic current-state copy when past-trade editor opened; historical applicability unverified; not contemporaneous evidence':recalled.captureMethod==='current_state_confirmed'?'user-confirmed same as current Market State, copied after entry; not contemporaneous evidence':'user-recalled after entry; hindsight, not a frozen or contemporaneous state'):market?'saved market-state observation; see timing basis':'not recorded',gate:prospective?p.gate:restored?r.restoredDraftGate||null:r.gateAtRecord||null,warning:restored?'Restored draft context, not verified at entry. Original snapshot and any edits are retained separately.':recalled?'Market state copied or recalled retrospectively. Do not treat it as a verified pre-entry snapshot or independent price-action verification.':'Original user read / rule-based description only, not independent price-action verification.'};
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
   sources.push({id:d.id,symbol:d.symbol,source:d.source,sourceClass:d.sourceClass||null,option:C.optionFromKey(d.symbol),timeframe:d.timeframe||'1m',files:(d.files||[]).filter(f=>f.first<end&&f.last>=start),bars,coverage:{contextBars:bars.length,dayBars:dayBars.length,rthCompleteBars:distinct.size,rthExpectedBars:expected,rthMissingBars:expected===null?null:Math.max(0,expected-distinct.size),edgeBars:bars.filter(b=>b.edge).length,firstUtc:new Date(bars[0].time*1000).toISOString(),lastUtc:new Date(bars.at(-1).time*1000).toISOString()}});
  }
  return {schema:'dk-trade-lab-candle-sources-v1',timeBasis:'UTC epoch seconds at candle open; ET dates America/New_York',scope:{fromET:previous+' 00:00',toETExclusive:next+' 00:00',reviewDate:day,context:'three prior calendar days + review date when available; not guaranteed complete'},sources,missingSymbols:['NQ','SPX'].filter(sym=>!sources.some(s=>s.symbol===sym&&s.coverage.dayBars>0)),note:'Raw stored OHLCV and source provenance; no imputation, cash/CFD and timeframes remain separate; flagged edge bars are not complete evidence. Attach original CSV exports for missing coverage or reconciliation.'};
 }
 function exportCoverage(packet){
  const day=packet.calendarDateET,imports=packet.brokerImports||[],trades=packet.brokerTrades||[],reconciliation=packet.reconciliation||{},entries=reconciliation.entries||[],records=packet.records||[];
  const accountKey=x=>C.accountKey(x||''),keys=new Map((packet.accounts||[]).map(a=>[accountKey(a.key),a.label||a.key]));
  for(const imp of imports){const k=accountKey(imp.accountLabel||imp.items?.[0]?.account);if(k&&!keys.has(k))keys.set(k,C.accountLabel(k));}
  for(const t of trades){const k=accountKey(t.accountLabel||t.account);if(k&&!keys.has(k))keys.set(k,C.accountLabel(k));}
  const brokers=[...keys].map(([key,label])=>{
   const saved=imports.filter(x=>accountKey(x.accountLabel||x.items?.[0]?.account)===key),sourceRows=new Set();
   for(const imp of saved)for(const t of imp.items||[]){const at=t.entryAt??t.at;if(Number.isFinite(at)&&C.etDate(at)===day)sourceRows.add(t.id);}
   const groups=trades.filter(t=>accountKey(t.accountLabel||t.account)===key),uncertain=groups.filter(t=>t.uncertainStart||t.unresolved||t.status==='open_or_missing_exit').length;
   return {key,label,imports:saved.length,sourceRows:sourceRows.size,trades:groups.length,uncertain,status:sourceRows.size?'included':groups.length?'execution_only':'not_recorded'};
  });
  const sources=(packet.candleEvidence?.sources||[]).map(s=>({id:s.id,symbol:s.symbol,source:s.source,sourceClass:s.symbol==='SPX'?C.spxSourceSession(s)||'unknown':s.sourceClass||null,timeframe:s.timeframe||'1m',...s.coverage,status:s.coverage?.dayBars?'included':'context_only'}));
  const daySources=sources.filter(s=>s.dayBars>0);
  const expected=[{symbol:'NQ',timeframe:'1m',label:'NQ 1m'},{symbol:'NQ',timeframe:'5s',label:'NQ 5s (optional)'},{symbol:'SPX',timeframe:'1m',sourceClass:'cash',label:'SPX cash 1m'},{symbol:'SPX',timeframe:'1m',sourceClass:'noncash',label:'SPX CFD 1m (when available)'}];
  const missing=expected.filter(x=>!daySources.some(s=>s.symbol===x.symbol&&s.timeframe===x.timeframe&&(!x.sourceClass||s.sourceClass===x.sourceClass))).map(x=>x.label);
  const requirements=(packet.tradeDataCoverage||[]).flatMap(t=>(t.requirements||[]).map(r=>({...r,tradeId:t.tradeId}))),complete=requirements.filter(r=>r.state==='complete').length;
  const warnings=[];
  if(packet.candleEvidence?.storageWarning)warnings.push(packet.candleEvidence.storageWarning);
  if(!daySources.some(s=>s.symbol==='NQ'&&['1m','5s'].includes(s.timeframe)))warnings.push('No NQ 1m or 5s source candles for the selected date.');
  if(!daySources.some(s=>s.symbol==='SPX'&&['1m','5s'].includes(s.timeframe)))warnings.push('No SPX 1m or 5s source candles for the selected date.');
  if(requirements.length>complete)warnings.push((requirements.length-complete)+' trade-data windows are partial, missing or unknown.');
  if(brokers.some(b=>b.status==='not_recorded'))warnings.push('One or more accounts have no execution data recorded for this date; zero trades are not established.');
  if(entries.some(e=>e.status!=='linked')||(reconciliation.unmatchedJournal||[]).length)warnings.push('Unreconciled broker trades or journal records are included separately.');
  if((reconciliation.excluded||[]).length)warnings.push(reconciliation.excluded.length+' unresolved execution allocations or starting positions.');
  if((packet.brokerImportIssues||[]).length)warnings.push('Broker import issues are preserved in the export; review their scope and provenance.');
  if(packet.dailyNoteConflicts)warnings.push('Multiple daily journal versions exist; all saved versions are included.');
  return {date:day,brokers,sources,missing,tradeWindows:{complete,total:requirements.length},journal:{records:records.length,executed:records.filter(r=>r.status==='live').length,linked:entries.filter(e=>e.status==='linked').length,unmatchedJournal:(reconciliation.unmatchedJournal||[]).length,unmatchedBroker:entries.filter(e=>e.status!=='linked').length,reviewNotes:(packet.postTradeReviewNotes||[]).length,dailyNotes:(packet.dailyNotes||[]).length},warnings,scope:packet.candleEvidence?.scope||null};
 }
 function projectionStyle(x,style={}){
  const tag=x.projectionTag??x.label?.match(/^OR model (\S+)/)?.[1]??'';
  const or=tag==='ORH'||tag==='ORL',mid=tag==='mid',n=Number(tag),color=or?'#ffffff':style.color||(mid?'#facc15':Math.abs(n)<=3?'#22d3ee':'#a78bfa');
  return {...x,trade:false,zone:false,projectionTag:tag,color,width:or?2:Math.max(1,Math.min(4,style.width||1.5)),pattern:or?0:style.pattern??0,opacity:Math.max(0,Math.min(1,style.opacity??0.4)),finite:true,priceLabel:x.low.toFixed(2),endAt:x.effectiveAt+6*3600000+20*60000};
 }
 function tagsForFindings(findings){
  const tags=[];
  for(const f of findings||[]){
   if(f.status==='disagreement'){
    const tag=f.dimension==='strategy'?'thesis_mismatch':['htf','regime','leg','lean','pressure'].includes(f.dimension)?'market_state_mismatch':f.dimension==='effortScope'?'effort_scope_mismatch':f.dimension==='expectedMove'?'expected_move_mismatch':f.dimension==='entryBasis'?'entry_basis_mismatch':f.dimension+'_mismatch';
    tags.push({tag,dimension:f.dimension,status:f.status,assessment:f.assessment||'',explanation:f.explanation});
   }else if(f.status==='ambiguous'||f.status==='insufficient_evidence')tags.push({tag:'review_'+f.status,dimension:f.dimension,status:f.status,assessment:f.assessment||'',explanation:f.explanation});
  }
  return tags;
 }
 function reviewTags(record){
  const reviews=(record?.notes||[]).filter(n=>n.kind==='independent_review'&&n.review&&Array.isArray(n.review.findings)).sort((a,b)=>(a.at||0)-(b.at||0)||String(a.id).localeCompare(String(b.id)));
  const latestByDimension=new Map();for(const n of reviews)for(const f of n.review.findings)latestByDimension.set(f.dimension,{finding:f,reviewId:n.id,at:n.at});
  return [...latestByDimension.values()].flatMap(x=>tagsForFindings([x.finding]).map(t=>({...t,reviewId:x.reviewId,reviewAt:x.at})));
 }
 function reviewNote(x,record,now,id){
  const allowed=['htf','regime','leg','lean','pressure','location','effort','effortScope','spx','strategy','expectedMove','entryBasis','room','invalidation'],statuses=['agreement','disagreement','ambiguous','insufficient_evidence'];
  if(!x||x.recordId!==record.id||!Array.isArray(x.findings)||!x.findings.length)throw Error('Review must reference this exact journal record and include findings.');
  const findings=x.findings.map(input=>{const f={...input,dimension:input.dimension==='thesis'?'strategy':input.dimension};if(!allowed.includes(f.dimension)||!statuses.includes(f.status)||typeof f.explanation!=='string'||!f.explanation.trim())throw Error('Invalid review dimension, status or explanation.');return {dimension:f.dimension,status:f.status,assessment:String(f.assessment??''),explanation:f.explanation};});
  if(new Set(findings.map(f=>f.dimension)).size!==findings.length)throw Error('Duplicate review dimensions.');
  return {id,at:now,kind:'independent_review',text:'Imported independent review — '+findings.map(f=>f.dimension+': '+f.status+' — '+f.explanation).join('\n'),review:{schema:'dk-trade-lab-independent-review-v1',recordId:record.id,findings,tags:tagsForFindings(findings),source:String(x.source||'external reviewer; imported by user'),reviewedAt:x.reviewedAt||null,evidenceCutoff:x.evidenceCutoff||null,importedAt:now}};
 }

 // AI correction revisions are an append-only sidecar. They never become entry evidence.
 const aiSchema='dk-ai-review-corrections-v1';
 const aiChoices={...retrospectiveStateChoices,thesis:Object.keys(decisionDefinitions.theses),expectedMove:Object.keys(decisionDefinitions.expectedMove),observedEffortSide:Object.keys(decisionDefinitions.effort),effortAttempt:Object.keys(decisionDefinitions.effortAttempt),effortStatus:Object.keys(decisionDefinitions.effortStatus),effortScope:Object.keys(decisionDefinitions.effortScope),entryBasis:Object.keys(decisionDefinitions.entryBasis),approachQuality:Object.keys(decisionDefinitions.approachQuality),pattern:C.tradePatterns,location:['AOI','IH','IL','S/R flip','DK level','My Level','Secret Sauce','Trendline','Reactive','Other'],spx:Object.keys(decisionDefinitions.spxContext),confluence:['Fib','Secret Sauce','DK','MA','Trendline','My Level','AOI','POC','GEX','RSI DIV']};
 const aiLabels={htf:'65m HTF',regime:'5m Regime',leg:'1m Leg',lean:'Lean',pressure:'Pressure',noTrade:'Trading filter',thesis:'Thesis',expectedMove:'Expected move',observedEffortSide:'Observed effort side',effortAttempt:'Effort attempt',effortStatus:'Effort status',effortScope:'Failure scope',entryBasis:'Entry basis',approachQuality:'Approach',pattern:'Setup',location:'Location',spx:'SPX context',confluence:'Additional confluence'};
 const aiClasses=['agreement','administrative_error','analytical_error','interpretation_difference','insufficient_evidence'];
 const aiOwn=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 const aiCanonical=v=>Array.isArray(v)?'['+v.map(aiCanonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+aiCanonical(v[k])).join(',')+'}':JSON.stringify(v)??'null';
 const aiEqual=(a,b)=>aiCanonical(a)===aiCanonical(b);
 function aiValueValid(field,v){
  if(v===null)return true;
  if(['spx','confluence'].includes(field))return Array.isArray(v)&&new Set(v).size===v.length&&v.every(x=>aiChoices[field].includes(x));
  return aiChoices[field].includes(v);
 }
 function aiOriginal(r){
  const t=thesis(r),s=t?.market?.state||t?.retrospectiveMarketState?.state||{},f=t?.originalFields||{};
  return Object.fromEntries(Object.keys(aiChoices).map(k=>[k,k==='spx'?C.spxSelections(f):k==='confluence'?(Array.isArray(f.confluence)?f.confluence:[]):(aiOwn(retrospectiveStateChoices,k)?s[k]:f[k])??null]));
 }
 function aiHistory(r,field=null){
  return (r?.notes||[]).filter(n=>n.kind==='ai_review_correction'&&n.ai?.schema===aiSchema&&aiOwn(aiChoices,n.ai.field)&&(!field||field===n.ai.field)).sort((a,b)=>a.at-b.at||String(a.id).localeCompare(String(b.id)));
 }
 function aiHeads(r,field){
  const revisions=aiHistory(r,field).filter(n=>['approve','undo'].includes(n.ai.action)),parents=new Set(revisions.flatMap(n=>n.ai.parents||[]));
  return revisions.filter(n=>!parents.has(n.id)).sort((a,b)=>String(a.id).localeCompare(String(b.id)));
 }
 function aiSummary(r){
  const original=aiOriginal(r),reviewed={},active={},conflicts=[];
  for(const field of Object.keys(aiChoices)){
   const heads=aiHeads(r,field);if(heads.length>1){conflicts.push(field);continue;}
   const n=heads[0];if(n?.ai.action==='approve'){
    if(n.ai.cutoffAt!==r.brokerMatch?.trade?.entryAt||!aiEqual(n.ai.original,original[field])||!aiValueValid(field,n.ai.reviewed)){conflicts.push(field);continue;}
    reviewed[field]=n.ai.reviewed;active[field]=n.ai;
   }
  }
  return {recordId:r.id,original,reviewed,active,conflicts,heads:Object.fromEntries(Object.keys(aiChoices).map(k=>[k,aiHeads(r,k).map(n=>n.id)])),history:aiHistory(r)};
 }
 function aiString(x,name,max=2000){if(typeof x!=='string'||!x.trim()||x.length>max)throw Error('Invalid '+name);return x.trim();}
 function aiPacket(packet,records,day){
  if(!packet||packet.schema!==aiSchema||packet.calendarDateET!==day||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Array.isArray(packet.corrections)||!packet.corrections.length||packet.corrections.length>300)throw Error('Select the matching journal date and a valid AI corrections JSON.');
  const packageId=aiString(packet.packageId,'package ID',100),reviewedAt=Date.parse(packet.reviewedAt);
  if(!Number.isFinite(reviewedAt))throw Error('Invalid review timestamp.');
  const seen=new Set(),byId=new Map(records.map(r=>[r.id,r]));
  return packet.corrections.map(x=>{
   if(!x||typeof x.recordId!=='string'||!aiOwn(aiChoices,x.field))throw Error('Invalid trade ID or field; execution, risk and original notes cannot be corrected.');
   const key=x.recordId+'|'+x.field;if(seen.has(key))throw Error('Duplicate trade/field in package.');seen.add(key);
   const r=byId.get(x.recordId),entry=r?.brokerMatch?.trade?.entryAt;
   if(!r||r.rawBroker||r.status!=='live'||r.calendarDate!==day||r.fields?.instrument!=='Futures'||!Number.isFinite(entry)||entry!==x.cutoffAt||reviewedAt<entry)throw Error('Trade '+x.recordId+' must be an active, broker-linked futures trade with the exact entry timestamp.');
   const original=aiOriginal(r)[x.field];
   if(!aiOwn(x,'original')||!aiEqual(original,x.original))throw Error('Original value changed or is not the exported original for '+x.field+'. Re-export and review.');
   if(!aiOwn(x,'reviewed')||!aiValueValid(x.field,x.reviewed))throw Error('Invalid reviewed value for '+x.field+'.');
   if(!aiClasses.includes(x.classification)||!['high','medium','low'].includes(x.confidence))throw Error('Invalid discrepancy classification or confidence.');
   if(x.classification==='agreement'&&!aiEqual(original,x.reviewed))throw Error('Agreement must preserve the value.');
   if(x.classification==='insufficient_evidence'&&x.reviewed!==null)throw Error('Insufficient evidence must remain unknown.');
   if(x.reviewed===null&&x.classification!=='insufficient_evidence')throw Error('Unknown values require insufficient evidence.');
   if(!Array.isArray(x.evidence)||!x.evidence.length||x.evidence.length>20)throw Error('Evidence required for '+x.field+'.');
   const timeline=C.tradeNarrationTimeline(r);
   const evidence=x.evidence.map(e=>{
    if(!e||!['live_note','closed_candle','draft','state','context'].includes(e.kind)||!Number.isFinite(e.at)||e.at>entry)throw Error('Evidence must be available by the entry cutoff.');
    const item={kind:e.kind,at:e.at,reference:aiString(e.reference,'evidence reference',1000)};
    if(e.kind==='live_note'){
     const n=timeline.find(n=>n.id===e.noteId&&n.at===e.at&&!n.retrospective&&!n.copiedFromAnotherCapture);
     if(!n)throw Error('Live-note evidence must match an original, non-retrospective trade narration.');item.noteId=n.id;item.reference=n.text;
    }
    return item;
   });
   if(['administrative_error','analytical_error'].includes(x.classification)&&!evidence.some(e=>e.kind==='live_note'))throw Error('Intent/error classification requires matching pre-entry live narration; otherwise use interpretation difference or insufficient evidence.');
   if(!Array.isArray(x.baseHeads)||x.baseHeads.some(v=>typeof v!=='string')||new Set(x.baseHeads).size!==x.baseHeads.length)throw Error('Missing or invalid revision base.');
   const proposal={schema:aiSchema,packageId,recordId:r.id,field:x.field,original,reviewed:x.reviewed,classification:x.classification,confidence:x.confidence,reason:aiString(x.reason,'reason'),evidence,cutoffAt:entry,reviewedAt,baseHeads:[...x.baseHeads].sort()};
   const prior=aiHistory(r,x.field).filter(n=>n.ai.packageId===packageId&&n.ai.action!=='undo');
   if(prior.length){
    if(prior.some(n=>!aiEqual(n.ai.proposal,proposal)))throw Error('Conflicting contents under an already used package ID.');
    return {proposal,duplicate:true,heads:aiHeads(r,x.field).map(n=>n.id)};
   }
   const heads=aiHeads(r,x.field).map(n=>n.id);
   if(!aiEqual(heads,proposal.baseHeads))throw Error('Review history changed for '+x.field+'. Re-export before applying this package.');
   return {proposal,duplicate:false,heads};
  });
 }
 function aiDecision(r,proposal,action,now,id){
  if(!['approve','reject'].includes(action)||proposal.recordId!==r.id||!Number.isFinite(now)||now<proposal.reviewedAt||typeof id!=='string')throw Error('Invalid review decision.');
  const heads=aiHeads(r,proposal.field).map(n=>n.id);
  if(!aiEqual(heads,proposal.baseHeads)||!aiEqual(aiOriginal(r)[proposal.field],proposal.original)||r.brokerMatch?.trade?.entryAt!==proposal.cutoffAt||aiHistory(r,proposal.field).some(n=>n.ai.packageId===proposal.packageId&&n.ai.action!=='undo'))throw Error('Review preview is stale; re-open the import.');
  return {id,at:now,kind:'ai_review_correction',text:'AI review '+action+' · '+aiLabels[proposal.field],ai:{...proposal,proposal,action,parents:action==='approve'?heads:[]}};
 }
 function aiUndo(r,field,expectedHeads,now,id){
  if(!aiOwn(aiChoices,field))throw Error('Invalid field.');
  const heads=aiHeads(r,field).map(n=>n.id);
  if(!heads.length||!aiEqual(heads,expectedHeads))throw Error('Review history changed; reopen the record.');
  return {id,at:now,kind:'ai_review_correction',text:'AI review reverted · '+aiLabels[field],ai:{schema:aiSchema,recordId:r.id,field,action:'undo',parents:heads}};
 }

 return {aiSchema,aiChoices,aiLabels,aiOriginal,aiHistory,aiHeads,aiSummary,aiPacket,aiDecision,aiUndo,thesis,retrospectiveStateChoices,retrospectiveStateValue,makeRetrospectiveState,retrospectiveStateRows,candleEvidence,exportCoverage,projectionStyle,reviewNote,reviewTags,tagsForFindings,decisionDefinitions,definitionsCatalog,effortSide,effortDescription,effortSummary};
}
const C=typeof module!=='undefined'&&module.exports?require('./trade-lab-core.js'):root.DKTradeLabCore;
const api=makeReview(C);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DKTradeLabReview=api;
})(typeof globalThis!=='undefined'?globalThis:this);
