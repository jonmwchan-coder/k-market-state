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
        def press(sel):
            loc=p.locator(sel)
            if sel==tab and not loc.is_visible(): loc.evaluate('e=>e.click()')
            elif width<1000: loc.tap()
            else: loc.click()
        tab='[data-dk-tab=dailyJournal]'
        press(tab)
        status=p.locator('#dkNoteStatus')
        first=p.locator('#dkDailyNote')
        first.fill('initial')
        p.clock.fast_forward(5100)
        assert '10 seconds' in status.text_content()
        first.fill('latest')
        p.clock.fast_forward(5000)
        assert status.text_content().startswith('Saved')
        p.locator('#dkDailyLearned').fill('second')
        press('#dkDailyImprove')
        assert status.text_content().startswith('Saved')
        p.locator('#dkDailyImprove').fill('third')
        press('#dkDailyNote')
        assert status.text_content().startswith('Saved')
        p.reload()
        press(tab)
        assert [p.locator('#dkDaily'+k).input_value() for k in ['Note','Learned','Improve']]==['latest','second','third']
        assert not errors, errors
        print(width,'passed')
        p.close()
