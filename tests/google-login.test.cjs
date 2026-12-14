const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const source=fs.readFileSync(require('node:path').join(__dirname,'../trade-lab-cloud.js'),'utf8').replace(/const ownerFingerprint='[a-f0-9]{64}'/,"const ownerFingerprint='"+createHash('sha256').update(owner).digest('hex')+"'").replace('window.DKTradeLabCloud={init,','window.DKTradeLabCloud={acceptSession,googleIdentity,readAuthCallbackNotice,init,');
const original={id:owner,email:'sampleowner@gmail.com',email_confirmed_at:'2026-12-01T00:00:00Z',identities:[{provider:'email'}]};
function setup({session=null,serverUser=session,old=null,verifyError=null,linkError=null}={}){
 const store=new Map(old?[['dk-trade-lab-owner-v1',old]]:[]),nodes=new Map(),calls=[],mount={prepend(s){this.first=s;}};
 const node=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,disabled:false,textContent:'',value:''});return nodes.get(id);};
 const auth={getSession:async()=>({data:{session:session?{user:session}:null}}),getUser:async()=>({data:{user:serverUser},error:verifyError}),onAuthStateChange(){},signOut:async x=>{calls.push(['out',x]);return {error:null};},signInWithOAuth:async x=>{calls.push(['oauth',x]);return {error:null};},linkIdentity:async x=>{calls.push(['link',x]);return {error:linkError};}};
 const client={auth,from(){throw Error('Unexpected network read in fixture');}};
 const window={supabase:{createClient(_u,_k,options){calls.push(['config',options]);return client;}},addEventListener(){},dispatchEvent(){}};
 const context={window,document:{createElement:()=>({}),getElementById:node,addEventListener(){},hidden:false},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},crypto:webcrypto,TextEncoder,URL,URLSearchParams,Event:class{},location:{href:'https://k-market-state.vercel.app/'},history:{replaceState(){}},navigator:{onLine:true},setTimeout:()=>0,clearTimeout(){},setInterval(){},confirm:()=>true};
 vm.runInNewContext(source,context);
 const cloud=window.DKTradeLabCloud;
 const start=()=>cloud.init({mount,get:()=>({records:[],states:[],levels:[]}),flushLocal:()=>true});
 return {cloud,start,node,calls,store,mount};
}
test('signed out private Google sign-in uses production PKCE and never creates accounts',async()=>{
 const x=setup();await x.start();assert.equal(x.mount.first.id,'dkCloudAccountCard');assert.equal(x.node('dkCloudLogin').hidden,false);assert.equal(x.node('dkCloudSigned').hidden,true);
 assert.doesNotMatch(x.mount.first.innerHTML,/Create account/);assert.equal(x.calls[0][1].auth.flowType,'pkce');await x.node('dkCloudGoogle').onclick();
 assert.equal(x.calls[1][0],'oauth');assert.equal(x.calls[1][1].options.redirectTo,'https://k-market-state.vercel.app/');assert.equal(x.calls[1][1].options.scopes,'openid email profile');
});
test('original verified owner links Google without changing original owner key',async()=>{
 const x=setup({session:original,old:owner});await x.start();assert.equal(x.node('dkCloudLogin').hidden,true);assert.equal(x.node('dkCloudLinkGoogle').hidden,false);
 await x.node('dkCloudLinkGoogle').onclick();assert.equal(x.calls[1][0],'link');assert.equal(x.calls[1][1].options.queryParams.login_hint,original.email);assert.equal(x.store.get('dk-trade-lab-owner-v1'),owner);
});
test('verified Gmail dot variant is linked and both Google buttons are hidden',async()=>{
 const linked={...original,identities:[...original.identities,{provider:'google',identity_data:{email:'sample.owner@gmail.com',email_verified:true}}]};
 const x=setup({session:linked});await x.start();assert.equal(x.node('dkCloudLogin').hidden,true);assert.equal(x.node('dkCloudLinkGoogle').hidden,true);assert.equal(x.node('dkCloudWho').textContent,'sample.owner@gmail.com');assert.equal(x.node('dkCloudAccountState').textContent,'Signed in · Google linked');assert.equal(x.node('dkCloudGoogleMark').hidden,false);assert.equal(x.node('dkCloudSync').hidden,false);assert.equal(x.store.get('dk-trade-lab-owner-v1'),owner);
 await x.node('dkCloudLinkGoogle').onclick();assert.equal(x.calls.filter(c=>c[0]==='link').length,0);
});
test('other UUID or conflicting local owner never binds or reads data',async()=>{
 for(const opts of [{session:{...original,id:other}},{session:original,old:other},{session:original,serverUser:{...original,email_confirmed_at:null}},{session:original,serverUser:{...original,id:other}}]){
  const x=setup(opts);await x.start();assert.equal(x.node('dkCloudSigned').hidden,true);assert.equal(x.store.get('dk-trade-lab-owner-v1'),opts.old);
  assert.equal(x.calls.some(c=>c[0]==='out'),true);
 }
});
test('unavailable server verification leaves local owner unchanged and blocks linking',async()=>{
 const x=setup({session:original,verifyError:Error('offline')});await x.start();assert.equal(x.store.has('dk-trade-lab-owner-v1'),false);await x.node('dkCloudLinkGoogle').onclick();assert.equal(x.calls.some(c=>c[0]==='link'),false);
});
test('identity review never treats wrong, plus-tag, unverified or multiple emails as linked',()=>{
 const x=setup();
 for(const [email,verified] of [['different@gmail.com',true],['sampleowner+tag@gmail.com',true],['sample.owner@gmail.com',false]]){
  assert.equal(x.cloud.googleIdentity({...original,identities:[{provider:'google',identity_data:{email,email_verified:verified}}]}).state,'review');
 }
 assert.equal(x.cloud.googleIdentity({...original,identities:[{provider:'google',identity_data:{email:'sampleowner@gmail.com',email_verified:true}},{provider:'google',identity_data:{email:'different@gmail.com',email_verified:true}}]}).state,'review');
});
test('callback errors are sanitized and successful PKCE code is untouched',()=>{
 const x=setup();const e=x.cloud.readAuthCallbackNotice('https://k-market-state.vercel.app/?error=access_denied&error_code=signup_disabled&error_description=%3Cscript%3E&keep=1#error=access_denied&error_code=signup_disabled');assert.match(e.message,/original email/);assert.doesNotMatch(e.message,/<script>/);assert.equal(e.cleanUrl,'/?keep=1');assert.equal(x.cloud.readAuthCallbackNotice('https://k-market-state.vercel.app/?code=fixture'),null);
});

test('Google-branded buttons use local SVG, email fallback is collapsible, signed-out sync is hidden',async()=>{
 const x=setup();await x.start();const html=x.mount.first.innerHTML;
 assert.match(html,/id="dkCloudGoogle"[^>]*><svg/);assert.match(html,/id="dkCloudLinkGoogle"[^>]*><svg/);
 for(const color of ['#4285F4','#34A853','#FBBC05','#EA4335'])assert.ok(html.includes(color));
 assert.match(html,/<details id="dkCloudEmailFallback"/);assert.equal(x.node('dkCloudGoogleMark').hidden,true);assert.equal(x.node('dkCloudSync').hidden,true);
});
test('disabled manual linking is actionable and retains the current authenticated owner',async()=>{
 const x=setup({session:original,old:owner,linkError:{code:'manual_linking_disabled',message:'Manual linking is disabled'}});await x.start();await x.node('dkCloudLinkGoogle').onclick();
 assert.match(x.node('dkCloudAuthNotice').textContent,/Allow manual linking/);assert.match(x.node('dkCloudAuthNotice').textContent,/without signing out/);
 assert.equal(x.node('dkCloudSigned').hidden,false);assert.equal(x.node('dkCloudLinkGoogle').hidden,false);assert.equal(x.store.get('dk-trade-lab-owner-v1'),owner);assert.equal(x.calls.filter(c=>c[0]==='out').length,0);
 const e=x.cloud.readAuthCallbackNotice('https://k-market-state.vercel.app/?error=access_denied&error_code=manual_linking_disabled');assert.match(e.message,/Allow manual linking/);
});
