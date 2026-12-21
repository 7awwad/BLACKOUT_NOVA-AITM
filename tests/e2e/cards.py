"""Browser check for the printed QR cards and the five-card hunt: seven differently styled cards that all scan,
two bluffs that lock a team, five 2-digit decoder boxes on a phone.

    npm run build && npx next start -p 3100
    python3 tests/e2e/cards.py
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

B = os.environ.get('BASE_URL', 'http://localhost:3100')
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
JSQR = 'node_modules/jsqr/dist/jsQR.js'
SHOTS = os.environ.get('SHOTS', '/tmp')
ok_all = True


def check(name, ok, detail=''):
    global ok_all
    ok_all &= bool(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name:<16} {detail}")


async def api(page, url, body=None, headers=None):
    return await page.evaluate(
        """async ([u, b, h]) => { const r = await fetch(u, b ? {method: 'POST', headers: {'content-type': 'application/json', ...(h || {})}, body: JSON.stringify(b)} : {headers: h || {}});
           return [r.status, await r.json().catch(() => null)]; }""", [url, body, headers])


async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        errors = []
        host = await (await br.new_context(viewport={'width': 1366, 'height': 900})).new_page()
        host.on('pageerror', lambda e: errors.append(str(e)))
        await host.goto(B + '/host', wait_until='networkidle')
        await host.click('text=Create a practice event')
        await host.wait_for_url('**/host/*', timeout=10000); await host.wait_for_timeout(800)
        mid = host.url.split('/host/')[1].split('#')[0]
        key = await host.evaluate(f"JSON.parse(localStorage.getItem('blackout:hosted')).find(e => e.id === '{mid}').key")
        H = {'x-host-key': key}
        m = (await api(host, f'/api/events/{mid}', None, H))[1]['mission']

        # The cards tab: seven cards, seven shapes, and every QR decodes to its own code.
        await host.click('nav button:has-text("QR cards")'); await host.wait_for_selector('.qr-card img')
        cards = host.locator('.qr-card')
        frames = await cards.evaluate_all("els => els.map(e => [...e.classList].find(c => c.startsWith('frame-')))")
        check('seven cards', await cards.count() == 7 and len(set(frames)) == 7, frames)
        await host.add_script_tag(path=JSQR)
        decoded = await host.evaluate("""async () => Promise.all([...document.querySelectorAll('.qr-card')].map(async (card) => {
            const img = card.querySelector('img'); await img.decode();
            const c = document.createElement('canvas'); c.width = c.height = 320;
            const x = c.getContext('2d'); x.fillStyle = '#888'; x.fillRect(0, 0, 320, 320); x.drawImage(img, 20, 20, 280, 280);
            const r = jsQR(x.getImageData(0, 0, 320, 320).data, 320, 320);
            return [card.querySelector('.qr-token').textContent, r ? r.data : null]; }))""")
        good = all(d and d.endswith('clue=' + t) for t, d in decoded)
        check('all scan', good, [d[1][-12:] if d[1] else None for d in decoded])
        key_list = await host.inner_text('.card-key')
        check('bluff key', key_list.count('bluff') == 2 and key_list.count('real') == 5, key_list.replace('\n', ' '))
        await host.screenshot(path=f'{SHOTS}/cards-desk.png', full_page=True)
        await host.emulate_media(media='print')
        check('print hides key', not await host.locator('.card-key').is_visible() and not await host.locator('.bluff-flag').first.is_visible())
        await host.locator('.qr-card').nth(6).screenshot(path=f'{SHOTS}/cards-print-7.png')
        await host.emulate_media(media='screen')

        # A phone: five 2-digit boxes, and a bluff locks it.
        teams = []
        for name in ['Alpha', 'Bravo']:
            ctx = await br.new_context(viewport={'width': 375, 'height': 812}, is_mobile=True, has_touch=True)
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
            await pg.goto(f'{B}/play?pin={m["pin"]}', wait_until='networkidle')
            await pg.fill('input[maxlength="24"]', name); await pg.click('text=Join as a new team')
            await pg.wait_for_selector('.waiting-card')
            teams.append((pg, await pg.evaluate("JSON.parse(localStorage.getItem('blackout:player')).token")))
        await api(host, f'/api/events/{mid}', {'action': 'start'}, H)
        await api(host, f'/api/events/{mid}', {'action': 'blackout'}, H)
        alpha, ta = teams[0]
        await alpha.wait_for_selector('text=Start the hunt', timeout=8000); await alpha.wait_for_timeout(600)
        await alpha.click('text=Start the hunt'); await alpha.wait_for_selector('.blackout.alert', state='detached', timeout=8000)
        boxes = await alpha.locator('.decoder-boxes input').evaluate_all('els => els.map(e => e.maxLength)')
        check('five boxes', boxes == [2, 2, 2, 2, 2], boxes)
        practice = (await api(alpha, f'/api/play?m={mid}', None, {'x-team-token': ta}))[1]['practiceTokens']
        for code in m['qr']:
            await alpha.click(f'text=Scan card {practice.index(code) + 1}'); await alpha.wait_for_timeout(2300)
        found = await alpha.inner_text('.fragments-count')
        number = await alpha.evaluate(f"""fetch('/api/play?m={mid}', {{headers: {{'x-team-token': '{ta}'}}}}).then(r => r.json()).then(v => v.team.clues.sort((a, b) => a.index - b.index).map(c => c.digits).join(''))""")
        await alpha.locator('.decoder-boxes input').first.focus()
        await alpha.evaluate("""p => { const i = document.querySelector('.decoder-boxes input'); const dt = new DataTransfer(); dt.setData('text/plain', p); i.dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true})); }""", number)
        await alpha.wait_for_timeout(300)
        filled = await alpha.evaluate("[...document.querySelectorAll('.decoder-boxes input')].map(i => i.value)")
        width = await alpha.evaluate('document.documentElement.scrollWidth')
        await alpha.screenshot(path=f'{SHOTS}/cards-phone.png', full_page=True)
        check('phone hunt', found.replace('\n', '') == '5/5' and ''.join(filled) == number and len(filled) == 5 and width == 375, f'{found!r} {filled} width {width}')
        await alpha.click('text=Verify the number'); await alpha.wait_for_selector('.callbox', timeout=8000)

        bravo, tb = teams[1]
        await bravo.wait_for_selector('text=Start the hunt', timeout=8000); await bravo.wait_for_timeout(600)
        await bravo.click('text=Start the hunt'); await bravo.wait_for_selector('.blackout.alert', state='detached', timeout=8000)
        bluff = next(c['token'] for c in (await api(host, f'/api/events/{mid}', None, H))[1]['mission']['cards'] if c['bluff'])
        await bravo.click(f'text=Scan card {practice.index(bluff) + 1}')
        await bravo.wait_for_selector('.jam', timeout=6000)
        lock = await bravo.inner_text('.jam')
        await bravo.screenshot(path=f'{SHOTS}/cards-bluffed.png')
        check('bluff locks', 'BLUFFED' in lock and 'bluff' in lock, lock.replace('\n', ' ')[:90])
        await host.click('nav button:has-text("Run the round")'); await host.wait_for_timeout(1500)
        desk = await host.inner_text('.hunt-table')
        check('desk sees bluff', '1 bluff' in desk, desk.replace('\n', ' ')[:120])
        check('no page errors', not errors, errors[:2])
        await br.close()
    sys.exit(0 if ok_all else 1)

asyncio.run(main())
