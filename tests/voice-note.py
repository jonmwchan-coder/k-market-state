# Run from repo root with Python Playwright and Chromium. All requests isolated.
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
import shutil

def route(r):
    path=urlparse(r.request.url).path.strip('/') or 'index.html'
    if path=='api/transcribe':
        return r.fulfill(json={'text':'Voice test'})
    if '/' not in path and Path(path).is_file():
        return r.fulfill(path=path)
    r.fulfill(status=404,body='')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    for width in (1440,834,360):
        p=browser.new_page(viewport={'width':width,'height':900},has_touch=width<1000,service_workers='block')
        p.set_default_timeout(3500)
        errors=[]
        p.on('pageerror',lambda e: (errors.append(str(e)),print(e)))
        p.route('**/*',route)
        p.clock.install()
        p.goto('https://localhost/')
        p.evaluate("document.querySelector('.startup-skip')?.click()")
        p.clock.fast_forward(1500)
        def mock_voice():
            p.evaluate("""()=>{
              window.DKTradeLabCloud={...window.DKTradeLabCloud,dictationToken:async()=>'mock'};
              navigator.mediaDevices.getUserMedia=async()=>({getTracks:()=>[]});
              window.MediaRecorder=class {
                start(){this.state='recording'}
                stop(){this.ondataavailable({data:new Blob(['mock'])});this.onstop()}
              }
            }""")
        mock_voice()
        def press(sel):
            loc=p.locator(sel)
            if sel==tab and not loc.is_visible(): return loc.evaluate('e=>e.click()')
            loc.tap() if width<1000 else loc.click()
        tab='[data-dk-tab=journal]'
        press(tab)
        note=p.locator('#dkTradeNoteDraft')
        feed=p.locator('#dkTradeNoteFeed .dk-record')
        mic='#dkTradeNoteComposer .dk-voice-button'
        def speak():
            press(mic)
            p.wait_for_selector(mic+'[data-state=recording]')
            p.clock.fast_forward(6000)
            assert feed.count()==0
            press(mic)
            p.wait_for_function("document.querySelector('#dkTradeNoteDraft').value.includes('Voice test') && !document.querySelector('#dkTradeNoteStatus').textContent.includes('Auto-submit')")
        note.fill('typed')
        p.clock.fast_forward(6000)
        assert note.input_value()=='typed'
        note.fill('')
        speak()
        p.clock.fast_forward(3000)
        speak()
        p.clock.fast_forward(3000)
        note.fill(note.input_value()+' correction')
        p.clock.fast_forward(4000)
        assert feed.count()==0
        p.clock.fast_forward(1100)
        assert feed.count()==1 and 'correction' in feed.inner_text() and not note.input_value()
        p.reload()
        p.evaluate("document.querySelector('.startup-skip')?.click()")
        p.clock.fast_forward(1500)
        mock_voice()
        press(tab)
        assert feed.count()==1
        press('#dkTradeNoteClear')
        press('#dkClearTradeNotesYes')
        speak()
        press('#dkTradeNoteSubmit')
        note.fill('new manual text')
        p.clock.fast_forward(6000)
        assert feed.count()==1 and note.input_value()=='new manual text'
        press('#dkTradeNoteClear')
        press('#dkClearTradeNotesYes')
        speak()
        press('#dkTradeNoteClear')
        p.clock.fast_forward(6000)
        assert feed.count()==0
        press('#dkClearTradeNotesYes')
        p.clock.fast_forward(6000)
        assert feed.count()==0 and not note.input_value() and not errors
        print(width,'passed')
        p.close()
    browser.close()
