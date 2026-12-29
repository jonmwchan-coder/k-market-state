const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const C=require('../trade-lab-core.js');
const source=fs.readFileSync(path.join(__dirname,'..','trade-lab.js'),'utf8');
function extract(start,end){
 const from=source.indexOf(start),to=source.indexOf(end,from);
 assert.ok(from>=0&&to>from,'source anchors present: '+start);
 return source.slice(from,to);
}
function node(tag='div',text='',cls=''){
 const n={tag,textContent:text,cls,children:[],hidden:false,disabled:false,checked:false,scrollTop:0,scrollLeft:0,style:{},dataset:{},attrs:{},listeners:{},value:'',classList:{toggle(){}},
 append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,fn){this.listeners[k]=fn},scrollIntoView(){},focus(){}};
 n.parentElement={lastChild:{textContent:''}};return n;
}
const now=Date.now()-1000;
const make=(id,kind,low,high=low,symbol='NQ',label=id,at=now)=>({id,kind,low,high,symbol,label,effectiveAt:at,recordedAt:at,key:[symbol,kind,label].join('|')});
const records=[
 make('dk','DK',27821),make('dup','DK',27821,27821,'NQ','DK duplicate',now-100),
 make('ovn','OVN AOI',27840.25,27905.5),make('rth','RTH AOI',27811.5,27899),
 make('mine','My Level',27840.25),make('fib','Fib',27278),make('ss','Secret Sauce',27800),make('spx','DK',2782,2782,'SPX')
];
const styles=[{id:'category-dk',symbol:'NQ',kind:'DK',color:'#aa00ff',lineOpacity:.65,width:3,pattern:1,recordedAt:now},
 {id:'category-ovn',symbol:'NQ',kind:'OVN AOI',color:'#ffaa00',opacity:.2,recordedAt:now},
 {id:'category-rth',symbol:'NQ',kind:'RTH AOI',color:'#0000ff',opacity:.4,recordedAt:now},
 {id:'category-mine',symbol:'NQ',kind:'My Level',color:'#ffffff',lineOpacity:.85,width:4,pattern:2,recordedAt:now}];
const clone=x=>JSON.parse(JSON.stringify(x));
function harness(){
 const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 const ctx=vm.createContext({C,$,isZone:k=>k.endsWith('AOI'),levelSearch:{value:''},levelSearchClear:node(),browseTicker:'NQ',workspaceKind:'OVN AOI',workspaceSelected:new Set(),workspaceEdit:null,workspaceHistory:false,workspaceStyleScope:'category',workspaceStyleTouched:new Set(),workspaceStyleBaseline:null,workspaceStyleRows:[],workspaceStyleSourceId:null,workspaceActionPending:false,workspaceTableScope:null,
  document:{createTextNode:t=>t},el:node,lwButton:(id,title,fn)=>Object.assign(node('button',title),{onclick:fn,id}),workspaceLevelSample:r=>({icon:r.kind}),center:node(),centerTitle:node(),histBtn:node(),groupTools:node(),oldList:node(),nqButton:node(),spxButton:node(),catList:node(),selectionBar:node(),selectedCount:node(),deleteBtn:node(),bulkStyleBtn:node(),selectedScope:node(),categoryScope:node(),clearBtn:node(),exportBtn:node(),exportInstrumentBtn:node(),editHeading:node(),cancelEdit:node(),editor:node(),styleHelp:node(),levelPanels:{quick:node(),style:node()},
  bulkDialog:{open:false},levelKinds:['DK','My Level','HTF AOI','OVN AOI','RTH AOI','65m','Soft pivot','Hard pivot','IH','IL','Personal S/R','Fib','Secret Sauce'],colors:{DK:'#a78bfa','OVN AOI':'#f59e0b','RTH AOI':'#3b82f6','Secret Sauce':'#22d3ee'},
  store:{levels:clone(records),styles:clone(styles)},disk:{levels:clone(records),styles:clone(styles)},writes:[],prompts:[],messages:{},innerWidth:1440,refreshTickerPicks(){},updateImportTarget(){},invalidateLevelPreview(){},updateQuickKind(){},refreshReplayOverlays(){},syncSSControls(){},panels:{replay:{hidden:true}},ssOpacityPreview:null});
 let seq=0;ctx.uid=()=>('new-'+ ++seq);ctx.tell=(id,msg)=>{ctx.messages[id]=msg};
 ctx.historyStorage={read:()=>ctx.disk};
 ctx.persist=next=>{ctx.writes.push(clone(next));ctx.store=clone(next);ctx.disk=clone(next);return true};
 ctx.confirmResult=true;ctx.confirmWorkspaceAction=async(...args)=>{ctx.prompts.push(args);return typeof ctx.confirmResult==='function'?ctx.confirmResult():ctx.confirmResult;};
 ctx.confirm=()=>true;
 $('dkStyleSymbol').value='NQ';$('dkStyleKind').value='OVN AOI';
 vm.runInContext([
  extract(' function workspaceSearchActive',' levelSearch.addEventListener'),
  extract(' function workspaceRows',' function openWorkspaceImport'),
  extract(' async function deleteWorkspaceSelection','\nlayout.textContent+='),
  extract('function levelGroup(x)','function clearGroup('),
  extract('function sameLevelVersions','function updateQuickKind'),
  extract('function parseQuickPrice','$(\'dkLevelTemplate\').onclick'),
  extract('function refreshLevels(){','panels.replay.innerHTML=')
 ].join('\n'),ctx);
 ctx.refreshLevels();ctx.loadStyle();
 return ctx;
}
function search(ctx,q){ctx.levelSearch.value=q;ctx.handleWorkspaceSearch();}
const tableRows=ctx=>ctx.oldList.children[0].children[1].children;
const row=(ctx,id,bound)=>tableRows(ctx).find(r=>r.dataset.levelId===id&&(!bound||r.dataset.bound===bound));
const select=(r,checked=true)=>{const box=r.children[0].children[0];box.checked=checked;box.onchange()};
const edit=r=>r.children[4].children[0].onclick();
const selectAll=ctx=>{const box=ctx.oldList.children[0].children[0].children[0].children[0].children[0];box.checked=true;box.onchange()};
const current=ctx=>Object.fromEntries(ctx.activeNow().map(r=>[r.id,r]));
const overrides=ctx=>ctx.store.styles.filter(r=>r.kind==='Level override');
const change=(ctx,id,value)=>{const input=ctx.$(id);input.value=String(value);input.listeners.input();};
test('prefix, decimals, ticker scope and AOI bound matches use actual editable table',()=>{
 const ctx=harness();search(ctx,'278');
 assert.deepEqual(tableRows(ctx).map(r=>[r.dataset.levelId,r.dataset.bound]),[['ss','Level'],['rth','LB'],['dk','Level'],['mine','Level'],['ovn','LB'],['rth','UB']]);
 assert.match(ctx.centerTitle.textContent,/5 levels/);assert.equal(ctx.histBtn.hidden,true);assert.equal(ctx.groupTools.hidden,true);
 assert.equal(row(ctx,'rth','LB').children[1].children[0].icon,'RTH AOI');
 search(ctx,'27,840.2');assert.deepEqual(tableRows(ctx).map(r=>r.dataset.levelId),['mine','ovn']);
 search(ctx,'27821.00');assert.deepEqual(tableRows(ctx).map(r=>r.dataset.levelId),['dk']);
 search(ctx,'999');assert.equal(tableRows(ctx).length,0);
 ctx.browseTicker='SPX';ctx.activateWorkspaceCategory('OVN AOI',true);search(ctx,'278');assert.deepEqual(tableRows(ctx).map(r=>r.dataset.levelId),['spx']);
});
test('both AOI boundary checkboxes mirror one identity and Select All counts unique levels',()=>{
 const ctx=harness();search(ctx,'278');select(row(ctx,'rth','LB'));
 assert.deepEqual([...ctx.workspaceSelected],['rth']);assert.equal(row(ctx,'rth','UB').children[0].children[0].checked,true);
 assert.equal(ctx.workspaceEdit.kind,'RTH AOI');assert.equal(ctx.$('dkQuickLow').value,'27811.5');assert.equal(ctx.$('dkQuickHigh').value,'27899');
 select(row(ctx,'rth','UB'),false);assert.equal(ctx.workspaceSelected.size,0);
 selectAll(ctx);assert.equal(ctx.workspaceSelected.size,5);assert.equal(ctx.selectedCount.textContent,'5 selected');assert.equal(ctx.levelPanels.quick.hidden,true);
 assert.equal(ctx.$('dkQuickSave').disabled,true);assert.equal(ctx.categoryScope.disabled,true);
 search(ctx,'2784');assert.equal(ctx.workspaceSelected.size,0);assert.equal(ctx.selectionBar.hidden,true);
 search(ctx,'');assert.equal(ctx.groupTools.hidden,false);assert.equal(ctx.histBtn.hidden,false);assert.equal(ctx.workspaceKind,'OVN AOI');
 assert.equal(ctx.writes.length,0);
});
test('single edit only changes clicked saved level, never another category or matching sibling',async()=>{
 const ctx=harness();search(ctx,'278');edit(row(ctx,'ovn','LB'));
 assert.deepEqual([...ctx.workspaceSelected],['ovn']);assert.equal(ctx.workspaceEdit.kind,'OVN AOI');
 change(ctx,'dkStyleColor','#abcdef');await ctx.$('dkStyleSave').onclick();
 assert.equal(ctx.prompts.length,0);assert.equal(overrides(ctx).length,1);assert.equal(overrides(ctx)[0].levelKind,'OVN AOI');assert.deepEqual(clone(overrides(ctx)[0].patch),{color:'#abcdef'});
 assert.equal(ctx.writes.length,1);assert.deepEqual(clone(ctx.store.levels),clone(records));
 // The same source can be edited in detail; the other records cannot be changed.
 ctx.$('dkQuickLow').value='27841';ctx.$('dkQuickHigh').value='27905.5';await ctx.$('dkQuickSave').onclick();
 assert.equal(ctx.writes.length,2);assert.ok(Object.values(current(ctx)).some(r=>r.kind==='OVN AOI'&&r.low===27841));
 assert.ok(current(ctx).rth);assert.ok(current(ctx).dk);assert.equal(ctx.levelSearch.value,'278');
});
test('batch Edit uses clicked template, full compatible style only, themed confirmation and cancel',async()=>{
 const ctx=harness();search(ctx,'278');select(row(ctx,'rth','LB'));select(row(ctx,'dk','Level'));select(row(ctx,'ss','Level'));
 edit(row(ctx,'dk','Level'));assert.equal(ctx.workspaceSelected.size,3);assert.equal(ctx.workspaceStyleSourceId,'dk');
 assert.equal(ctx.$('dkStyleColor').value,'#aa00ff');assert.equal(ctx.$('dkQuickSave').disabled,true);assert.match(ctx.styleHelp.textContent,/Style source: dk/);
 change(ctx,'dkStyleColor','#abcdef');ctx.confirmResult=false;await ctx.$('dkStyleSave').onclick();assert.equal(ctx.writes.length,0);assert.match(ctx.prompts[0][0],/3 selected/);
 ctx.confirmResult=true;await ctx.$('dkStyleSave').onclick();assert.equal(ctx.writes.length,1);assert.equal(overrides(ctx).length,3);
 const byKind=Object.fromEntries(overrides(ctx).map(e=>[e.levelKind,e.patch]));
 assert.deepEqual(clone(byKind.DK),{color:'#abcdef',lineOpacity:.65,hidden:false,width:3,pattern:1});
 assert.deepEqual(clone(byKind['RTH AOI']),{color:'#abcdef',opacity:.65,hidden:false});
 assert.deepEqual(clone(byKind['Secret Sauce']),{color:'#abcdef',lineOpacity:.65,secretSauceOpacityVersion:19,hidden:false,width:3,pattern:1});
 assert.deepEqual(clone(ctx.store.levels),clone(records));assert.deepEqual(clone(ctx.store.styles.slice(0,styles.length)),clone(styles));
});
test('AOI template may be unselected, never alters source or line-only properties',async()=>{
 const ctx=harness();search(ctx,'278');select(row(ctx,'dk'));select(row(ctx,'mine'));edit(row(ctx,'ovn','LB'));
 assert.equal(ctx.workspaceStyleSourceId,'ovn');assert.match(ctx.styleHelp.textContent,/Source itself is not selected/);
 await ctx.$('dkStyleSave').onclick();assert.equal(overrides(ctx).length,2);
 for(const e of overrides(ctx)){assert.deepEqual(clone(e.patch),{color:'#ffaa00',lineOpacity:.2,hidden:false});assert.notEqual(e.levelKind,'OVN AOI');}
});
test('style and delete stale checks reject new versions during confirmation',async()=>{
 const ctx=harness();search(ctx,'278');select(row(ctx,'rth','LB'));select(row(ctx,'dk'));edit(row(ctx,'dk'));
 ctx.confirmResult=()=>{ctx.disk.styles.push({id:'remote',symbol:'NQ',kind:'DK',color:'#999999',recordedAt:Date.now()});return true;};
 await ctx.$('dkStyleSave').onclick();assert.equal(ctx.writes.length,0);assert.match(ctx.messages.dkStyleStatus,/changed while confirming/);
 ctx.disk=clone(ctx.store);ctx.confirmResult=()=>{ctx.disk.levels.push({...records.find(r=>r.id==='rth'),id:'remote-level',low:27812,effectiveAt:Date.now(),recordedAt:Date.now()});return true;};
 await ctx.deleteWorkspaceSelection();assert.equal(ctx.writes.length,0);assert.match(ctx.messages.dkGroupStatus,/changed/);
});
test('cross-category delete retires whole AOI once and all active same-price DK identities, preserves history and other ticker',async()=>{
 const ctx=harness();search(ctx,'278');select(row(ctx,'rth','UB'));select(row(ctx,'dk'));
 ctx.confirmResult=false;await ctx.deleteWorkspaceSelection();assert.equal(ctx.writes.length,0);
 ctx.confirmResult=true;await ctx.deleteWorkspaceSelection();assert.equal(ctx.writes.length,1);assert.equal(ctx.store.levels.length,records.length+3);
 const tombstones=ctx.store.levels.slice(records.length);assert.equal(tombstones.filter(r=>r.kind==='RTH AOI').length,1);assert.ok(tombstones.every(r=>r.retired));
 assert.ok(current(ctx).spx);assert.ok(current(ctx).ovn);assert.ok(current(ctx).mine);assert.equal(current(ctx).rth,undefined);assert.equal(current(ctx).dk,undefined);assert.equal(current(ctx).dup,undefined);
 assert.deepEqual(clone(ctx.store.levels.slice(0,records.length)),clone(records));
});
test('normal category multi-edit uses identical batch flow; category defaults are only available with no selection/search',async()=>{
 const ctx=harness();ctx.activateWorkspaceCategory('DK');assert.ok(!ctx.categoryScope.disabled);
 ctx.store.levels.push(make('dk2','DK',27850));ctx.disk=clone(ctx.store);ctx.refreshLevels();
 select(row(ctx,'dk'));select(row(ctx,'dk2'));edit(row(ctx,'dk'));
 assert.equal(ctx.workspaceSelected.size,2);assert.equal(ctx.categoryScope.disabled,true);await ctx.$('dkStyleSave').onclick();assert.equal(overrides(ctx).length,2);assert.equal(ctx.prompts.length,1);
 ctx.setWorkspaceSelection([]);assert.equal(ctx.categoryScope.disabled,false);
});
test('selection preserves table scroll; changed query and ticker clear selection and reset scroll',()=>{
 const ctx=harness();search(ctx,'278');ctx.oldList.scrollTop=220;ctx.oldList.scrollLeft=15;
 select(row(ctx,'rth','LB'));assert.equal(ctx.oldList.scrollTop,220);assert.equal(ctx.oldList.scrollLeft,15);
 search(ctx,'2784');assert.equal(ctx.oldList.scrollTop,0);assert.equal(ctx.workspaceSelected.size,0);
 select(row(ctx,'ovn','LB'));search(ctx,'');assert.equal(ctx.$('dkStyleKind').value,'OVN AOI');
 ctx.activateWorkspaceCategory('DK');assert.equal(ctx.levelSearch.value,'');
});
test('single price collision rejects touching another saved level and multi price save is guarded',async()=>{
 const ctx=harness();ctx.activateWorkspaceCategory('DK');ctx.store.levels.push(make('dk2','DK',27850));ctx.disk=clone(ctx.store);ctx.refreshLevels();
 edit(row(ctx,'dk'));ctx.$('dkQuickLow').value='27850';await ctx.$('dkQuickSave').onclick();assert.equal(ctx.writes.length,0);assert.match(ctx.messages.dkQuickStatus,/another level/);
 select(row(ctx,'dk2'));await ctx.$('dkQuickSave').onclick();assert.equal(ctx.writes.length,0);assert.match(ctx.messages.dkQuickStatus,/Batch edit changes styling only/);
});
test('projection rows retain their style restriction, while regular category controls still work',()=>{
 const ctx=harness();ctx.store.levels.push({...make('projection','DK',27845),projectionDate:'2026-12-29'});ctx.disk=clone(ctx.store);search(ctx,'278');
 select(row(ctx,'projection'));select(row(ctx,'dk'));assert.equal(ctx.bulkStyleBtn.disabled,true);assert.equal(ctx.$('dkStyleSave').disabled,true);edit(row(ctx,'dk'));assert.match(ctx.messages.dkGroupStatus,/Select saved levels only/);assert.equal(ctx.writes.length,0);
});
test('compact search, themed prompts and version guards remain in code',()=>{
 assert.match(source,/instrumentBar\.append\(levelSearchBox\)/);
 assert.match(source,/\.dk-lw-searchbox\{[^}]*flex:0 0 120px;width:120px/);
 assert.match(source,/\.dk-lw-instruments>\.dk-lw-searchbox\{order:1;flex-basis:112px;width:112px/);
 assert.match(extract('function confirmWorkspaceAction','function mountMarketStateHistory'),/el\('dialog',undefined,'dk-modal'\)/);
 assert.match(source,/if\(original&&same\.some\(x=>workspaceIdentity\(x\)!==workspaceIdentity\(original\)\)\)/);
 assert.match(source,/groupTools\.hidden=searching/);
});
