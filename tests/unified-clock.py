# Isolated synthetic fixtures, never real trades.
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import shutil, os

def route(r):
    path=urlparse(r.request.url).path.strip('/') or 'index.html'
    if '/' not in path and Path(path).is_file(): return r.fulfill(path=path)
    r.fulfill(status=404,body='')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for width in (320,360,834,1440):
        p=browser.new_page(viewport={'width':width,'height':900},has_touch=width<1000,service_workers='block')
        p.route('**/*',route)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script("""if(!localStorage.getItem('clock-fixture')){
          const at=Date.now()-600000,day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
          localStorage.setItem('dk-trade-lab-v1',JSON.stringify({schema:'dk-trade-lab-v1',records:[{id:'fixture-clock',calendarDate:day,status:'live',recordedAt:at,fields:{instrument:'Futures',direction:'Long',account:'Topstep',label:'A'},notes:[]}],states:[],levels:[],visibility:[],brokerImports:[]}));localStorage.setItem('clock-fixture','1');
        }""")
        p.goto('https://localhost/')
        p.evaluate("document.querySelector('.startup-skip')?.click()")
        p.locator('[data-dk-tab=journal]').evaluate('e=>e.click()')
        btn=p.get_by_role('button',name='Edit Entry/Exit Time',exact=True)
        d=p.locator('#dkManualTimesDialog')
        def click(sel): p.locator(sel).first.evaluate('e=>e.click()')
        def val(sel): return p.locator(sel).input_value()
        def open_editor(): btn.evaluate('e=>e.click()'); d.wait_for(state='visible')
        open_editor()
        assert p.locator('#dkManualStillOpen').is_checked()
        assert p.locator('#dkManualExitPickerControls').evaluate('e=>e.inert')
        assert p.locator('#dkManualEntryPickerHost').evaluate("""e=>{const a=e.getBoundingClientRect(),b=document.querySelector('#dkManualExitPickerHost').getBoundingClientRect(),d=e.closest('dialog');return a.right<=b.left&&Math.abs(a.top-b.top)<1&&d.scrollWidth<=d.clientWidth+2}"""),width
        original=val('#dkManualEntryPickerTime')
        click('#dkManualTimesDone')
        assert not d.is_visible()
        open_editor()
        if width<1000:
            p.get_by_role('spinbutton',name='Entry Seconds',exact=True).press('Home')
            p.get_by_role('spinbutton',name='Entry Minute units',exact=True).press('ArrowUp')
        else:
            p.locator('#dkManualEntryPickerTime').fill('09:35')
            p.locator('#dkManualEntryPickerSeconds').fill('00')
        p.locator('#dkManualStillOpen').uncheck()
        click('#dkManualSameTime')
        assert val('#dkManualEntryPickerTime')==val('#dkManualExitPickerTime')
        assert val('#dkManualEntryPickerSeconds')==val('#dkManualExitPickerSeconds')
        edited=val('#dkManualEntryPickerTime')
        click('#dkManualTimesClose')
        assert not d.is_visible()
        open_editor()
        assert val('#dkManualEntryPickerTime')==edited
        assert not p.locator('#dkManualStillOpen').is_checked()
        click('#dkManualTimesDone')
        assert not d.is_visible(),p.locator('#dkManualTimesStatus').inner_text()
        # Reject a prior-day exit and keep the modal open.
        open_editor()
        p.locator('#dkManualExitPickerDate').fill('2000-01-01')
        click('#dkManualTimesDone')
        assert d.is_visible() and any(word in p.locator('#dkManualTimesStatus').inner_text() for word in ('precede','follow')), p.locator('#dkManualTimesStatus').inner_text()
        click('#dkManualSameTime')
        click('#dkManualTimesDone')
        # Reopen after page reload, then clear the exit without clearing entry.
        p.reload()
        p.evaluate("document.querySelector('.startup-skip')?.click()")
        p.locator('[data-dk-tab=journal]').evaluate('e=>e.click()')
        open_editor()
        assert val('#dkManualEntryPickerTime')==edited
        assert val('#dkManualExitPickerTime')==edited
        click('#dkManualTimesDone')
        open_editor()
        p.locator('#dkManualStillOpen').check()
        click('#dkManualTimesDone')
        assert not d.is_visible()
        open_editor()
        assert p.locator('#dkManualStillOpen').is_checked()
        assert val('#dkManualEntryPickerTime')==edited
        click('#dkManualTimesClose')
        assert not errors,errors
        print(width,'passed',flush=True)
        p.close()
    browser.close()
