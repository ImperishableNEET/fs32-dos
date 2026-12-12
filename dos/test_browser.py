from pathlib import Path
from playwright.sync_api import sync_playwright
P=Path(__file__).resolve().parent
with sync_playwright() as pw:
    exe=str(next((Path.home()/'AppData/Local/ms-playwright').glob('firefox-*/firefox/firefox.exe')))
    browser=pw.firefox.launch(headless=True,executable_path=exe)
    page=browser.new_page(viewport={'width':1000,'height':680},accept_downloads=True)
    page.on('pageerror',lambda err: print('Page error:',err))
    page.goto((P.parent/'FS32-FreeDOS.html').as_uri(),wait_until='domcontentloaded')
    term=page.frame_locator('#cartridge-screen').frame_locator('#console')
    term.locator('.xterm-helper-textarea').wait_for(timeout=30000)
    term.locator('.xterm-helper-textarea').focus()
    page.keyboard.type('ver');page.keyboard.press('Enter')
    page.wait_for_function("""() => {const t=frames[0]?.frames[0]?.document.querySelector('.xterm-rows'); return t && t.innerText.includes('A:\\\\>ver') && t.innerText.trimEnd().endsWith('A:\\\\>')}""",timeout=45000)
    page.screenshot(path=str(P/'dos-browser.png'))
    with page.expect_download() as d:term.locator('#save').click()
    assert d.value.path().stat().st_size==1474560
    term.locator('.xterm-helper-textarea').focus()
    page.keyboard.type('everybit');page.keyboard.press('Enter')
    term.locator('#crt').wait_for(state='visible',timeout=45000)
    page.wait_for_function("""() => {const s=fieldStation.cpu.ram;let b='';for(let i=0;i<80;i++)b+=String.fromCharCode(s[MEM+0xb8000+160*17+2*i]);return b.includes('R-pentomino');}""".replace('MEM',str(__import__('json').loads((P/'map.json').read_text())['mem'])),timeout=45000)
    page.wait_for_timeout(1800);page.screenshot(path=str(P/'a64-browser.png'))
    page.keyboard.press('t')
    page.wait_for_function("""() => {const s=fieldStation.cpu.ram;let b='';for(let i=0;i<80;i++)b+=String.fromCharCode(s[MEM+0xb8000+160*17+2*i]);return b.includes('Restart Tennis');}""".replace('MEM',str(__import__('json').loads((P/'map.json').read_text())['mem'])),timeout=45000)
    page.keyboard.press('Space');page.wait_for_timeout(3500);page.screenshot(path=str(P/'tennis-browser.png'))
    print('Firefox verified VER, 1.44 MB disk export, Life and CPU Tennis. Fault:',page.locator('#fault').text_content())
    browser.close()
