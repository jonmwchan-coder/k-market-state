# Real Chromium isolated UI regression; no production network or storage.
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import shutil, json, os

def route(r):
    path=urlparse(r.request.url).path.strip('/') or 'index.html'
    if path=='api/transcribe':
        return r.fulfill(json={'text':'Voice test'})
    if '/' not in path and Path(path).is_file():
        return r.fulfill(path=path)
    r.fulfill(status=404,body='')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or shutil.which('google-chrome') or shutil.which('chromium'),args=['--no-sandbox'])
    for width in (320,360,390,768,834,1024,1440):
        p=browser.new_page(viewport={'width':width,'height':900},has_touch=width<1100,service_workers='block')
        p.route('**/*',route)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script("""if(!localStorage.getItem('thesis-fixture')){
          const at=Date.now()-60000,day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
          localStorage.setItem('dk-trade-lab-v1',JSON.stringify({schema:'dk-trade-lab-v1',records:[{id:'fixture-original',sourceDraftId:'fixture-capture',calendarDate:day,status:'live',recordedAt:at,fields:{instrument:'Futures',direction:'Long',account:'Topstep',label:'A',thesis:'Continuation',tradeNotes:[{id:'fixture-note',kind:'trade_narration',text:'Original historical observation',at,captureId:'fixture-capture',origin:'capture'}]},notes:[]}],states:[],levels:[],visibility:[],brokerImports:[]}));
          localStorage.setItem('thesis-fixture','1');
        }""")
        p.goto('https://localhost/')
        p.locator('[data-dk-tab=journal]').evaluate('e=>e.click()')
        cards=p.locator('.dk-thesis-choice')
        assert cards.count()==7
        p.locator('[data-field=direction] button').first.evaluate('e=>e.click()')
        for i in range(7):
            b=cards.nth(i)
            assert b.is_visible()
            b.evaluate('e=>e.click()')
            assert b.get_attribute('aria-pressed')=='true'
            assert p.locator('select[name=thesis]').input_value()==b.get_attribute('data-thesis')
            assert b.locator('svg g').get_attribute('transform')=='translate(0 0)'
            assert b.evaluate("""e=>{const r=e.getBoundingClientRect(),g=e.closest('.dk-thesis-choices').getBoundingClientRect();return r.width>=44&&r.height>=44&&r.left>=g.left-1&&r.right<=g.right+1&&e.scrollWidth<=e.clientWidth+2}"""),(width,i)
        p.locator('[data-field=direction] button').last.evaluate('e=>e.click()')
        assert cards.last.get_attribute('aria-pressed')=='true'
        assert all(cards.nth(i).locator('svg g').get_attribute('transform')=='translate(0 60) scale(1 -1)' for i in range(7))
        p.reload();p.locator('[data-dk-tab=journal]').evaluate('e=>e.click()')
        assert cards.last.get_attribute('aria-pressed')=='true'
        assert cards.last.locator('svg g').get_attribute('transform')=='translate(0 60) scale(1 -1)'
        p.locator('#dkTradeNoteDraft').fill('Synthetic original note')
        p.locator('#dkTradeNoteSubmit').evaluate('e=>e.click()')
        assert 'Synthetic original note' in p.locator('#dkTradeNoteFeed').inner_text()
        assert p.locator('#dkTradeNoteStatus').inner_text()=='✓ Note submitted'
        assert p.locator('#dkTradeNoteStatus').evaluate("""e=>{const a=e.getBoundingClientRect(),b=document.querySelector('#dkTradeNoteSubmit').getBoundingClientRect();return Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<2&&Math.abs(b.left-a.right-8)<2}"""),width
        p.get_by_role('button',name='Edit journal details',exact=True).first.evaluate('e=>e.click()')
        assert p.locator('#dkTradeNoteComposer').is_visible()
        assert not p.locator('#dkTradeNoteEditor').is_visible()
        assert 'Original historical observation' in p.locator('#dkTradeNoteFeed').inner_text()
        assert p.locator('select[name=thesis]').input_value()=='Continuation'
        assert 'Original legacy value: Continuation' in p.locator('.dk-thesis-field small').inner_text()
        p.locator('#dkRetroClose').evaluate('e=>e.click()')
        assert p.locator('#dkTradeNoteEditor').is_visible()
        # Status remains adjacent; no hidden overflow from the responsive group.
        assert not errors,errors
        print(width,'passed')
        p.close()
    browser.close()
