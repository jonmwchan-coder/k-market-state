# Isolated browser regression using synthetic data only.
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import os, shutil

def route(r):
    path=urlparse(r.request.url).path.strip('/') or 'index.html'
    if '/' not in path and Path(path).is_file(): return r.fulfill(path=path)
    r.fulfill(status=404,body='')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for width in (360,834,1440):
        p=browser.new_page(viewport={'width':width,'height':900},has_touch=width<1000,service_workers='block')
        p.route('**/*',route)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script("""if(!localStorage.getItem('recon-fixture')){
          const at=Date.now()-600000,day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
          const fields={instrument:'Futures',direction:'Short',account:'Main',label:'A',contract:'MNQH6'};
          const a={id:'corrected',calendarDate:day,status:'live',recordedAt:at,fields,notes:[{id:'edit',kind:'journal_details_revision',at:at+1,fields:{...fields,direction:'Long'},parents:[]}]};
          const b={id:'override',calendarDate:day,status:'live',recordedAt:at+240000,fields:{...fields,label:'B'},notes:[]};
          const row=(id,entryAt)=>({id,broker:'Topstep',account:'Main',contract:'MNQH6',instrument:'Futures',direction:'Long',entryAt,exitAt:entryAt+60000,entryPrice:100,exitPrice:105,quantity:1,gross:10,net:8,fees:1,commission:1});
          localStorage.setItem('dk-trade-lab-v1',JSON.stringify({schema:'dk-trade-lab-v1',records:[a,b],states:[],levels:[],visibility:[],brokerImports:[{id:'import',broker:'Topstep',accountLabel:'Main',filename:'synthetic.csv',calendarDates:[day],recordedAt:at,items:[row('x',at),row('y',at+240000)]}]}));
          localStorage.setItem('recon-fixture',day);
        }""")
        p.goto('https://localhost/')
        p.evaluate("document.querySelector('.startup-skip')?.click()")
        p.locator('[data-dk-tab=dailyJournal]').evaluate('e=>e.click()')
        p.locator('#dkJournalDay').evaluate("e=>{e.value=localStorage.getItem('recon-fixture');e.dispatchEvent(new Event('change'))}")
        p.locator('#dkDailyImports').evaluate('e=>e.open=true')
        p.locator('#dkDailyBrokerDetails').evaluate('e=>e.open=true')
        a=p.locator('[data-map-id=corrected]')
        b=p.locator('[data-map-id=override]')
        a.wait_for(state='attached')
        assert 'Long' in a.locator('select').first.locator('option').inner_text()
        assert a.locator('select').nth(1).input_value()=='x'
        assert b.locator('select').nth(1).input_value()==''
        assert '2 imported source rows · 2 grouped trades · 0/2 reconciled' in p.locator('#dkBrokerSummary').inner_text()
        def pick():
            b.locator('select').nth(1).evaluate("e=>{e.value='y';e.dispatchEvent(new Event('change'))}")
        pick()
        d=p.locator('#dkDirectionOverride')
        d.wait_for(state='visible')
        assert 'Short → Broker Long' in d.inner_text()
        d.get_by_role('button',name='Cancel').click()
        d.wait_for(state='detached')
        assert b.locator('select').nth(1).input_value()==''
        pick(); d.wait_for(state='visible')
        assert d.evaluate('e=>e.scrollWidth<=e.clientWidth+2')
        d.get_by_role('button',name='Confirm reconciliation').click()
        assert b.locator('select').nth(1).input_value()=='y'
        p.locator('#dkBrokerMatches').get_by_role('button',name='Save changes',exact=True).evaluate('e=>e.click()')
        p.wait_for_function("document.querySelector('#dkBrokerSummary')?.textContent.includes('2/2 reconciled')")
        saved=p.evaluate("DKTradeLabHistoryStorage.parse(localStorage.getItem('dk-trade-lab-v1-compact-v1')||localStorage.getItem('dk-trade-lab-v1')).records")
        assert all(x['fields']['direction']=='Short' for x in saved)
        assert all(x['brokerMatch']['trade']['direction']=='Long' for x in saved)
        assert next(x for x in saved if x['id']=='override')['brokerMatch']['directionOverride']['journal']=='Short'
        p.reload();p.evaluate("document.querySelector('.startup-skip')?.click()")
        p.locator('[data-dk-tab=dailyJournal]').evaluate('e=>e.click()')
        p.locator('#dkJournalDay').evaluate("e=>{e.value=localStorage.getItem('recon-fixture');e.dispatchEvent(new Event('change'))}")
        p.wait_for_function("document.querySelector('#dkBrokerSummary')?.textContent.includes('2/2 reconciled')")
        assert not errors,errors
        p.close()
        print(f'{width}px reconciliation correction, explicit confirmation/cancel, saved history and reload passed',flush=True)
    browser.close()
