# Isolated Chromium against current checkout; no production data/network.
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import shutil, os

def route(r):
    path=urlparse(r.request.url).path.strip('/') or 'index.html'
    if path=='api/transcribe': return r.fulfill(json={'text':'Mock dictated review'})
    if '/' not in path and Path(path).is_file(): return r.fulfill(path=path)
    r.fulfill(status=404,body='')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for width in (320,360,834,1440):
        p=browser.new_page(viewport={'width':width,'height':900},has_touch=width<1000,service_workers='block')
        p.route('**/*',route)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.clock.install()
        p.add_init_script("""if(!localStorage.getItem('review-fixture')){
          const at=Date.now()-60000,day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
          localStorage.setItem('dk-trade-lab-v1',JSON.stringify({schema:'dk-trade-lab-v1',records:[{id:'fixture-original',calendarDate:day,status:'live',recordedAt:at,fields:{instrument:'Futures',direction:'Long',account:'Topstep',label:'A'},notes:[]}],states:[],levels:[],visibility:[],brokerImports:[]}));
          localStorage.setItem('review-fixture','1');
        }""")
        p.goto('https://localhost/')
        p.evaluate("document.querySelector('.startup-skip')?.click()")
        p.clock.fast_forward(1500)
        p.locator('[data-dk-tab=journal]').evaluate('e=>e.click()')
        def click(sel): p.locator(sel).first.evaluate('e=>e.click()')
        def val(sel): return p.locator(sel).input_value()
        click('#dkEntryClock')
        assert p.locator('#dkPastTimeDialog').is_visible(),errors
        assert p.locator('#dkPastStillOpen').is_checked()
        assert p.locator('#dkPastExitPickerControls').evaluate('e=>e.inert')
        assert val('#dkPastPickerSeconds')=='00'
        assert val('#dkPastExitPickerSeconds')=='00'
        assert p.locator('#dkPastPickerHost').evaluate("""e=>{const a=e.getBoundingClientRect(),b=document.querySelector('#dkPastExitPickerHost').getBoundingClientRect(),d=e.closest('dialog');return a.right<=b.left&&Math.abs(a.top-b.top)<1&&d.scrollWidth<=d.clientWidth+2}"""),width
        click('#dkPastTimeDone')
        assert not p.locator('#dkPastTimeDialog').is_visible()
        click('#dkEntryClock')
        assert p.locator('#dkPastStillOpen').is_checked()
        p.locator('#dkPastStillOpen').uncheck()
        assert not p.locator('#dkPastExitPickerControls').evaluate('e=>e.inert')
        click('#dkPastSameTime')
        assert val('#dkPastPickerTime')==val('#dkPastExitPickerTime')
        assert val('#dkPastPickerSeconds')==val('#dkPastExitPickerSeconds')
        click('#dkPastTimeDone')
        assert not p.locator('#dkPastTimeDialog').is_visible()
        click('#dkEntryClock')
        assert not p.locator('#dkPastStillOpen').is_checked()
        # Both clocks retain their timestamps; seconds are independently scrollable.
        if width<1000: p.get_by_role('spinbutton',name='Entry Seconds',exact=True).press('End')
        else: p.locator('#dkPastPickerSeconds').fill('59')
        assert val('#dkPastPickerSeconds')=='59'
        if width<1000: p.get_by_role('spinbutton',name='Exit Seconds',exact=True).press('End')
        else: p.locator('#dkPastExitPickerSeconds').fill('59')
        assert val('#dkPastExitPickerSeconds')=='59'
        # Clear past draft without creating a trade.
        click('#dkPastClearEntry')
        click('[data-review-id]')
        d=p.locator('#dkOrderReviewDialog')
        assert d.is_visible(),errors
        note=d.locator('textarea'); feed=d.locator('.dk-record')
        note.fill('first')
        p.clock.fast_forward(4000)
        assert feed.count()==0
        note.fill('first corrected')
        p.clock.fast_forward(4900)
        assert feed.count()==0
        p.clock.fast_forward(200)
        assert feed.count()==1 and not note.input_value()
        assert d.locator('#dkOrderReviewStatus').inner_text()=='✓ Note submitted'
        assert d.locator('#dkOrderReviewStatus').evaluate("""e=>{const a=e.getBoundingClientRect(),b=e.parentElement.querySelector('button').getBoundingClientRect();return Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<2&&Math.abs(b.left-a.right-8)<2}"""),width
        note.fill('manual')
        click('#dkOrderReviewDialog [data-note-submit]')
        p.clock.fast_forward(6000)
        assert feed.count()==2
        note.fill('unfinished')
        click('#dkOrderReviewDialog [aria-label="Close review notes"]')
        p.clock.fast_forward(6000)
        click('[data-review-id]')
        assert feed.count()==2 and note.input_value()=='unfinished'
        p.clock.fast_forward(6000)
        assert feed.count()==2
        # Actual mocked dictation controller: no submit while recording, then submit after transcript.
        p.evaluate("""()=>{window.DKTradeLabCloud={...window.DKTradeLabCloud,dictationToken:async()=>'mock'};navigator.mediaDevices.getUserMedia=async()=>({getTracks:()=>[]});window.MediaRecorder=class {start(){this.state='recording'} stop(){this.ondataavailable({data:new Blob(['mock'])});this.onstop()}}}""")
        click('#dkOrderReviewDialog .dk-voice-button')
        p.wait_for_selector('#dkOrderReviewDialog .dk-voice-button[data-state=recording]')
        p.clock.fast_forward(6000)
        assert feed.count()==2
        click('#dkOrderReviewDialog .dk-voice-button')
        p.wait_for_function("document.querySelector('#dkOrderReviewDialog textarea').value.includes('Mock dictated review')")
        p.clock.fast_forward(5200)
        assert feed.count()==3 and not note.input_value()
        assert not errors,errors
        print(width,'passed',flush=True)
        p.close()
    browser.close()
