const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','trade-lab.js'),'utf8');
function extract(start,end){
 const from=source.indexOf(start),to=source.indexOf(end,from);
 assert.ok(from>=0&&to>from,'search source anchors present');
 return source.slice(from,to);
}
function fakeNode(){return {children:[],hidden:false,textContent:'',scrollTop:9,append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},setAttribute(){}}}
function harness(){
 const ctx=vm.createContext({isZone:k=>k.endsWith('AOI'),levelSearchRows:[],levelSearch:{value:''},levelSearchResults:fakeNode(),levelSearchClear:fakeNode(),levelSearchList:fakeNode(),levelSearchStatus:fakeNode(),browseTicker:'NQ',document:{createDocumentFragment:fakeNode,createTextNode:t=>t},el:(tag,text,cls)=>Object.assign(fakeNode(),{tag,textContent:text,cls}),workspaceLevelSample:r=>({icon:r.kind}),workspaceKind:'OVN AOI',workspaceSelected:new Set(['keep'])});
 vm.runInContext(extract('function uniqueActive(rows)','function groupRows')+'\n'+extract(' function levelSearchMatches',' levelSearch.addEventListener'),ctx);
 return ctx;
}
const make=(id,kind,low,high=low,symbol='NQ',label=id,recordedAt=1)=>({id,kind,low,high,symbol,label,recordedAt,key:[symbol,kind,label].join('|')});
const records=[make('dk','DK',27821),make('dup','DK',27821,27821,'NQ','DK duplicate',0),make('ovn','OVN AOI',27840.25,27905.5),make('rth','RTH AOI',27811.5,27899),make('mine','My Level',27840.25),make('fib','Fib',27278),make('ss','Secret Sauce',27800),make('spx','DK',2782,2782,'SPX')];
const view=(ctx,q,rows=records.filter(r=>r.symbol==='NQ'))=>JSON.parse(JSON.stringify(ctx.levelSearchMatches(ctx.uniqueActive(rows),q))).map(r=>[r.row.id,r.shown,r.bound]);
test('ticker-wide prefix finds all categories; AOI bounds are independent; DK duplicates collapse',()=>{
 const ctx=harness();
 assert.deepEqual(view(ctx,'278'),[['ss','27800.00',''],['rth','27811.50','LB'],['dk','27821.00',''],['mine','27840.25',''],['ovn','27840.25','LB'],['rth','27899.00','UB']]);
 assert.deepEqual(view(ctx,'279'),[['ovn','27905.50','UB']]);
});
test('decimal precision, pasted comma grouping and no matches',()=>{
 const ctx=harness();
 assert.deepEqual(view(ctx,'27,840.2'),[['mine','27840.25',''],['ovn','27840.25','LB']]);
 assert.deepEqual(view(ctx,'27821.00'),[['dk','27821.00','']]);
 assert.deepEqual(view(ctx,'999'),[]);assert.deepEqual(view(ctx,'x'),[]);
});
test('results render with existing category icons and UB/LB labels; changing ticker refreshes; clear preserves selected category and rows',()=>{
 const ctx=harness();
 ctx.levelSearch.value='278';ctx.renderLevelSearch(records.filter(r=>r.symbol==='NQ'));
 assert.equal(ctx.levelSearchResults.hidden,false);assert.match(ctx.levelSearchStatus.textContent,/NQ · 6 matches/);
 const results=ctx.levelSearchList.children[0].children;
 assert.equal(results.length,6);assert.equal(results[1].children[1].children[0].icon,'RTH AOI');assert.equal(results[1].children[2].textContent,'LB');assert.equal(results[5].children[2].textContent,'UB');
 ctx.browseTicker='SPX';ctx.renderLevelSearch(records.filter(r=>r.symbol==='SPX'));assert.match(ctx.levelSearchStatus.textContent,/SPX · 1 match/);
 ctx.levelSearch.value='';ctx.renderLevelSearch();assert.equal(ctx.levelSearchResults.hidden,true);assert.equal(ctx.levelSearchClear.hidden,true);assert.equal(ctx.levelSearchList.children.length,0);assert.equal(ctx.workspaceKind,'OVN AOI');assert.deepEqual([...ctx.workspaceSelected],['keep']);
});
test('search stays separate from existing active category, mutations and group actions',()=>{
 assert.match(source,/renderLevelSearch\(all\)/);
 assert.match(source,/const all=activeNow\(\)\.filter\(x=>x.symbol===browseTicker\)/);
 assert.match(source,/workspace\.append\(header,instrumentBar,levelSearchResults,grid,bulkDialog\)/);
 assert.match(source,/instrumentBar\.append\(levelSearchBox\)/);
 assert.match(source,/\.dk-lw-searchbox\{[^}]*flex:0 0 120px;width:120px/);
 assert.match(source,/\.dk-lw-instruments>\.dk-lw-searchbox\{order:1;flex-basis:112px;width:112px/);
 assert.doesNotMatch(extract(' function levelSearchMatches',' levelSearch.addEventListener'),/\b(?:persist|retireMany|activateWorkspaceCategory|setWorkspaceSelection|fetch)\s*\(/);
});
