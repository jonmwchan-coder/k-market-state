# Isolated synthetic data, never connected to production or a broker.
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
import os, shutil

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
        def waitfield(name,value):
            p.wait_for_function('([n,v])=>document.getElementById("dkForm").elements.namedItem(n).value===v',arg=[name,value])
        def click(sel): p.locator(sel).evaluate('e=>e.click()')
        panel=p.locator('.dk-price-model-popover')
        controls=p.locator('.dk-price-model-controls')
        setfield('instrument','0DTE');setfield('direction','Long');setfield('tradePlanSymbol','QQQ')
        setfield('plannedStrike','500');setfield('plannedEntry','27000')
        setfield('plannedLossPct','25');setfield('maxLossUsd','200')
        controls.wait_for(state='visible')
        assert panel.is_hidden() and p.locator('.dk-premarket').count()==0
        assert p.locator('[name=plannedPremiumEntry]').count()==1 and p.locator('[name=plannedEntry]').count()==1
        for name in ('plannedStrike','plannedEntry','plannedPremiumEntry','plannedLossPct','stressLossMultiple','maxLossUsd','tradeQuantity'):
            assert p.locator('[name='+name+']').evaluate('e=>e.readOnly')==(width<1000),name
        waitfield('plannedPremiumEntry','1.64')
        assert getfield('plannedEntry')=='27000'
        assert getfield('tradeQuantity')=='2'
        click('[data-pm=settings]')
        assert panel.is_visible()
        assert p.locator('[data-pm=spot]').input_value()=='500'
        assert p.locator('[data-pm=iv]').input_value()=='30'
        assert 'regular open' in p.locator('[data-pm=status]').inner_text()
        assert panel.evaluate('e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&e.scrollWidth<=e.clientWidth+2}'),width
        p.keyboard.press('Escape')
        assert panel.is_hidden()
        setfield('plannedPremiumEntry','2.50')
        p.wait_for_timeout(550)
        assert getfield('plannedPremiumEntry')=='2.50' and getfield('plannedEntry')=='27000'
        click('[data-pm=refresh]')
        waitfield('plannedPremiumEntry','1.64')
        setfield('plannedStrike','501')
        p.wait_for_function("document.querySelector('[data-pm=iv]').value==='30'")
        assert 0<float(getfield('plannedPremiumEntry'))<1.64
        setfield('tradePlanSymbol','SPX')
        setfield('plannedStrike','7000');setfield('plannedEntry','7000')
        click('[data-pm=settings]')
        assert p.locator('[data-pm=spot-label]').is_hidden()
        p.locator('[data-pm=iv]').fill('20')
        p.wait_for_function("Number(document.querySelector('[name=plannedPremiumEntry]').value)>0")
        before=float(getfield('plannedPremiumEntry'))
        setfield('plannedEntry','7005')
        p.wait_for_function("(before)=>Number(document.querySelector('[name=plannedPremiumEntry]').value)>before",arg=before)
        assert getfield('plannedEntry')=='7005'
        setfield('plannedPremiumEntry','3.50')
        p.wait_for_timeout(50)
        assert getfield('plannedEntry')=='7005'
        setfield('plannedEntry','')
        setfield('plannedPremiumEntry','4.00')
        p.wait_for_function("Number(document.querySelector('[name=plannedEntry]').value)>0")
        assert getfield('plannedPremiumEntry')=='4.00'
        setfield('instrument','Futures')
        assert controls.is_hidden() and panel.is_hidden()
        p.close()
        print('Unified pricing UI passed',width)
    browser.close()
