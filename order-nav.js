function initOrderBookmarks(){
 const panel=document.getElementById('dk-journal');
 if(!panel)return;
 const nav=document.createElement('nav');
 nav.id='orderBookmarks';
 nav.setAttribute('aria-label','Order Entry bookmarks');
 nav.hidden=true;
 const toggle=document.createElement('button'), list=document.createElement('div');
 toggle.type='button';
 list.id='orderSections';
 toggle.setAttribute('aria-controls',list.id);
 nav.append(toggle,list);
 document.body.append(nav);
 const style=document.createElement('style');
 style.textContent=`
 #orderBookmarks{position:fixed;top:0;left:var(--oe-left);width:var(--oe-width);max-height:100dvh;overflow:auto;overscroll-behavior:contain;z-index:39;background:#181620;border-right:1px solid #352e42;padding:calc(6px + env(safe-area-inset-top)) 4px 8px;box-sizing:border-box;height:100dvh}
 #orderBookmarks[hidden],#orderBookmarks [hidden]{display:none!important}
 #orderBookmarks button{display:flex;align-items:center;gap:7px;width:100%;margin:0;min-height:44px;background:none;color:#b8afc8;font:500 13px/1.2 system-ui;padding:4px 7px;border:0;border-radius:7px;text-align:left;box-shadow:none;touch-action:manipulation}
 #orderBookmarks>button{justify-content:space-between;font-size:11px;letter-spacing:.04em}
 #orderBookmarks button:hover{background:#282334}
 #orderBookmarks button[aria-current]{color:#d7bfff;background:#38294e;font-weight:650}
 #orderBookmarks button:focus-visible{outline:2px solid #c4a3ff;outline-offset:-2px}
 #orderBookmarks svg{width:21px;height:21px;flex:none}
 #orderSections i{width:7px;height:7px;position:relative;flex:none;border-radius:50%;background:#716681}
 #orderSections i:before,#orderSections i:after{content:'';position:absolute;left:3px;width:1px;height:20px;background:#51465f}
 #orderSections i:before{bottom:100%}#orderSections i:after{top:100%}
 #orderSections button:first-child i:before,#orderSections button:last-child i:after{display:none}
 #orderSections [aria-current] i{background:#c9aaff;box-shadow:0 0 0 4px #523c70}
 #orderBookmarks.rail button{justify-content:center;padding:0}
 #orderBookmarks.compact button{font-size:12px}
 #orderBookmarks.phone{height:auto;left:max(8px,env(safe-area-inset-left));top:calc(4px + env(safe-area-inset-top));width:174px;padding:0 4px;border:1px solid #55446d;border-radius:10px;max-height:90dvh}
 #orderBookmarks.phone>button{font-size:13px;color:#d6bfff}
 body:has(#orderBookmarks.phone:not([hidden])) #dk-journal{padding-top:50px}
 @media(min-width:700px){body:has(#orderBookmarks:not([hidden])){padding-left:calc(var(--oe-left) + var(--oe-space) + max(10px,env(safe-area-inset-left)))!important}}
 `;
 document.head.append(style);
 const rows=[
 ['#dkCaptureContext','Market State','State','M2 12h5l3-9 4 18 3-9h5'],
 ['[data-field=instrument]','Instrument','Instrument','M12 14l7-7 3-1-1-4-4 1-1 3-7 7 M13 10C9 6 7 9 7 11c-6 0-6 7-3 9s9 2 9-3c3 0 5-4 1-6 M10 15a1 1 0 1 0 0 .1'],
 ['[data-field=thesis]','Trade Thesis','Thesis','M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9z M9 20h6 M11 23h2'],
 ['[name=plannedEntry]','Planned Entry','Entry','M3 6h18v15H3z M3 11h18 M7 15h1m4 0h1m4 0h1M7 18h1m4 0h1m4 0h1 M6 3h12'],
 ['[name=plannedLossPct]','Risk & Quantity','Risk / Qty','M3 3h18v18H3z M3 9h18M7 13h4M9 11v4M14 13h3M7 18h4M14 18h3'],
 ['.dk-structural-price','Invalidation','Invalidation','M12 2l9 4v6q-1 6-9 10-8-4-9-10V6z M9 9l6 6m0-6-6 6'],
 ['#dkTradeNoteComposer','Trade Notes','Notes','M19 7V3H5v18h13v-4M3 7h4M3 12h4M3 17h4M10 17l1-4 8-8 3 3-8 8z'],
 ['#dkGateQuestion','Submit Trade','Submit','M2 11l20-9-9 20-3-8zM10 14L22 2'],
 ['#dkTally',"Today’s Trades","Trades",'M3 6h1m4 0h13M3 12h1m4 0h13M3 18h1m4 0h13']
 ].map(([selector,title,short,path])=>{
 const button=document.createElement('button');
 button.type='button';button.title=title;button.setAttribute('aria-label',title);
 const row={selector,title,short,path,button};
 button.onclick=()=>{
 if(mode==='phone'||mode==='fold')layout(false);
 const top=Math.max(0,Math.min(document.documentElement.scrollHeight-innerHeight,scrollY+targetTop(row)-offset(row)));
 bottomChoice=top>=document.documentElement.scrollHeight-innerHeight-1?row:null;
 schedule();
 window.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
 };
 return row;
 });
 let bottomChoice,mode,expanded,active,visible=[],frame;
 const banner=panel.querySelector('#dkCaptureContext');
 const targetTop=row=>row.el===banner?panel.querySelector('#dkCaptureCard').getBoundingClientRect().top:row.el.getBoundingClientRect().top;
 const offset=row=>{
 const phoneBottom=mode==='phone'?nav.getBoundingClientRect().top+56:0;
 if(!banner?.getClientRects().length||row?.el===banner)return Math.max(14,phoneBottom);
 const rect=banner.getBoundingClientRect();
 const stickyTop=parseFloat(getComputedStyle(banner).top)||0;
 return Math.max(phoneBottom,stickyTop+rect.height+12);
 };
 const key=()=> 'ms-order-bookmarks-v1-'+mode;
 function update(){
 frame=0;
 if(panel.hidden||nav.hidden)return;
 const last=scrollY+innerHeight>=document.documentElement.scrollHeight-2;
 const current=last?(visible.includes(bottomChoice)?bottomChoice:visible.at(-1)):visible.filter(r=>targetTop(r)<=offset(r)+6).at(-1)||visible[0];
 if(!current)return;
 if(active!==current){
 active?.button.removeAttribute('aria-current');active=current;
 active.button.setAttribute('aria-current','location');
 if(!list.hidden){
 const box=active.button.getBoundingClientRect(),bounds=nav.getBoundingClientRect();
 if(box.bottom>bounds.bottom)nav.scrollTop+=box.bottom-bounds.bottom;
 else if(box.top<bounds.top)nav.scrollTop+=box.top-bounds.top;
 }
 }
 if(mode==='phone'){toggle.textContent=current.title+(expanded?'  ▴':'  ▾');toggle.setAttribute('aria-label','Sections, current '+current.title)}
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(update)}
 function layout(open){
 nav.hidden=panel.hidden;
 if(nav.hidden){bottomChoice=null;return}
 const w=innerWidth;
 const next=w<700?'phone':w>=1050?'wide':matchMedia('(pointer:coarse)').matches&&(/Android/i.test(navigator.userAgent)||w<810&&innerHeight<w*1.26)?'fold':'compact';
 if(next!==mode){
 bottomChoice=null;
 mode=next;expanded=mode==='wide'||mode==='compact';
 try{if(mode!=='phone'&&mode!=='fold')expanded=(localStorage.getItem(key())??String(expanded))==='true'}catch{}
 }
 if(open!==undefined)expanded=open;
 const phone=mode==='phone',rail=!phone&&!expanded,compact=mode==='compact'&&expanded;
 const width=rail?48:compact?113:150;
 const left=w>=1050&&document.documentElement.classList.contains('ms-rail-open')?184:68;
 const css=document.body.style;
 css.setProperty('--oe-left',left+'px');
 css.setProperty('--oe-width',width+'px');
 css.setProperty('--oe-space',(mode==='fold'?48:width)+'px');
 nav.className=phone?'phone':rail?'rail':compact?'compact':'';
 list.hidden=phone&&!expanded;
 toggle.textContent=rail?'»':compact?'SECTIONS  «':'ON THIS PAGE   «';
 toggle.setAttribute('aria-expanded',String(expanded));
 toggle.setAttribute('aria-label',phone?'Order Entry sections':expanded?'Collapse sections':'Expand sections');
 visible=[];
 for(const r of rows){
 let e=panel.querySelector(r.selector);
 if(e?.matches('input'))e=e.closest('label')||e;
 if(!e?.getClientRects().length){r.button.remove();continue}
 r.el=e;
 r.button.innerHTML=rail?'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+r.path+'"/></svg>':'<i></i>'+(compact?r.short:r.title);
 if(list.children[visible.length]!==r.button)list.insertBefore(r.button,list.children[visible.length]||null);
 visible.push(r);
 }
 update();
 }
 toggle.onclick=()=>{
 const anchor=Array.from(panel.querySelectorAll('input,select,textarea,button,[data-field],h2')).find(e=>{const b=e.getBoundingClientRect();return b.width&&b.top>=0&&b.top<innerHeight});
 const y=anchor?.getBoundingClientRect().top;
 layout(!expanded);
 if(mode==='wide'||mode==='compact'){
 try{localStorage.setItem(key(),String(expanded))}catch{}
 if(anchor)window.scrollBy({top:anchor.getBoundingClientRect().top-y,behavior:'instant'});
 }
 };
 function dismiss(){if(expanded&&(mode==='fold'||mode==='phone'))layout(false)}
 document.addEventListener('pointerdown',e=>{if(!nav.contains(e.target))dismiss()});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')dismiss()});
 for(const event of ['wheel','touchmove','keydown'])window.addEventListener(event,()=>{bottomChoice=null},{passive:true});
 window.addEventListener('scroll',schedule,{passive:true});
 window.addEventListener('resize',()=>{dismiss();layout()});
 const watch=new MutationObserver(()=>layout());
 watch.observe(panel,{attributes:true,attributeFilter:['hidden']});
 watch.observe(document.documentElement,{attributes:true,attributeFilter:['class']});
 new ResizeObserver(()=>layout()).observe(panel);
 if(banner)new ResizeObserver(schedule).observe(banner);
 layout();
}
if(window.__marketStateLayoutReady)initOrderBookmarks();else window.addEventListener("marketstate:layout-ready",initOrderBookmarks,{once:true});
