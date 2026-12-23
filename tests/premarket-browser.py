# Isolated synthetic data, never connected to production or a broker.
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
import os, shutil, json

def route(r):
    parsed=urlparse(r.request.url)
    path=parsed.path.strip('/') or 'index.html'
    if path=='api/premium-inputs':
        symbol=parse_qs(parsed.query)['symbol'][0]
        return r.fulfill(json={'option':{'symbol':symbol,'ivPct':30,'quoteAt':'2026-12-22T20:59:00Z'},'underlying':{'ticker':'QQQ','price':500,'at':'2026-12-23T12:55:00Z','feed':'iex'}})
    if '/' not in path and Path(path).is_file(): return r.fulfill(path=path)
    r.fulfill(status=404,body='')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for width in (320,360,834,1440):
        p=browser.new_page(viewport={'width':width,'height':900},has_touch=width<1000,service_workers='block')
        p.route('**/*',route)
        p.add_init_script("Date.now=()=>Date.parse('2026-12-23T13:00:00Z')")
        p.goto('https://localhost/')
        p.evaluate("document.querySelector('.startup-skip')?.click()")
        p.locator('[data-dk-tab=journal]').evaluate('e=>e.click()')
        def setfield(name,value):
            p.evaluate('([name,value])=>{const e=document.getElementById("dkForm").elements.namedItem(name);if(e.tagName==="SELECT"&&!Array.from(e.options).some(o=>o.value===value))e.add(new Option(value,value));e.value=value;e.dispatchEvent(new Event("change",{bubbles:true}));}',[name,value])
        def getfield(name): return p.locator('[name="'+name+'"]').input_value()
        box=p.locator('.dk-premarket')
        setfield('instrument','0DTE');setfield('direction','Long');setfield('tradePlanSymbol','QQQ')
        setfield('plannedStrike','500');setfield('plannedEntry','27000');setfield('plannedPremiumEntry','2.50')
        box.wait_for(state='visible')
        box.locator('summary').first.evaluate('e=>e.click()')
        p.wait_for_function("document.querySelector('[data-pm=iv]').value==='30'")
        assert p.locator('[data-pm=spot]').input_value()=='500'
        assert 'not NQ' in p.locator('[data-pm-spot-label]').inner_text()
        assert getfield('plannedPremiumEntry')=='2.50'
        assert getfield('plannedEntry')=='27000'
        assert box.evaluate('e=>e.scrollWidth<=e.clientWidth+2'),width
        assert 'regular open' in p.locator('[data-pm=status]').inner_text()
        assert p.locator('[data-pm=plan]').evaluate('e=>e.hidden')
        p.locator('[data-pm=apply]').evaluate('e=>e.click()')
        assert getfield('plannedPremiumEntry')=='1.64'
        assert getfield('plannedEntry')=='27000'
        setfield('plannedStrike','501')
        assert p.locator('[data-pm=iv]').input_value()==''
        assert p.locator('[data-pm=apply]').is_disabled()
        setfield('tradePlanSymbol','SPX')
        setfield('plannedStrike','7000');setfield('plannedEntry','7000')
        assert p.locator('[data-pm=refresh]').is_disabled()
        p.locator('[data-pm=plan]').evaluate('e=>e.click()')
        p.locator('[data-pm=iv]').fill('20')
        assert float(p.locator('[data-pm=premium]').input_value())>0
        setfield('instrument','Futures')
        assert box.is_hidden()
        p.close()
        print('Premarket UI passed',width)
    browser.close()
