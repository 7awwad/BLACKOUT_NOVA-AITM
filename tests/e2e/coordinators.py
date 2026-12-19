"""Browser check for several coordinators: the host form, team assignment, the phone's call box and the desk.

    npm run build && npx next start -p 3100
    python3 tests/e2e/coordinators.py
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

B = os.environ.get('BASE_URL', 'http://localhost:3100')
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
ok_all = True


def check(name, ok, detail=''):
    global ok_all
    ok_all &= bool(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name:<14} {detail}")


async def api(page, url, body=None, headers=None):
    return await page.evaluate(
        """async ([u, b, h]) => { const r = await fetch(u, b ? {method: 'POST', headers: {'content-type': 'application/json', ...(h || {})}, body: JSON.stringify(b)} : {headers: h || {}});
           return [r.status, await r.json().catch(() => null)]; }""", [url, body, headers])


async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        host = await (await br.new_context(viewport={'width': 1366, 'height': 900})).new_page()
        errors = []
        host.on('pageerror', lambda e: errors.append(str(e)))
        await host.goto(B + '/host', wait_until='networkidle')

        # The form: 3 coordinators by default, 1 to 5 on offer, every number required and different.
        rows = await host.locator('.coord-row').count()
        await host.click('.seg[aria-label="Number of coordinators"] >> text=5')
        rows5 = await host.locator('.coord-row').count()
        await host.click('.seg[aria-label="Number of coordinators"] >> text=2')
        check('form-count', rows == 3 and rows5 == 5 and await host.locator('.coord-row').count() == 2, f'default {rows}, then 5 -> {rows5}')
        tels = host.locator('.coord-row input[type=tel]')
        await tels.nth(0).fill('9876543210'); await tels.nth(1).fill('9876543210')
        dup = await host.inner_text('#phoneHelp')
        disabled = await host.locator('button:has-text("Create event")').is_disabled()
        await tels.nth(1).fill('8765432109')
        enabled = not await host.locator('button:has-text("Create event")').is_disabled()
        check('form-check', 'same number' in dup and disabled and enabled, dup)

        # The server refuses duplicates and bad numbers too.
        st, _ = await api(host, '/api/events', {'name': 'X', 'duration': 30, 'coordinators': [{'phone': '9876543210'}, {'phone': '9876543210'}]})
        st2, _ = await api(host, '/api/events', {'name': 'X', 'duration': 30, 'coordinators': [{'phone': '9876543210'}, {'phone': '123'}]})
        check('server-check', st == 400 and st2 == 400, f'duplicate {st}, bad {st2}')

        # A real event with three named coordinators, made from the form.
        await host.click('.seg[aria-label="Number of coordinators"] >> text=3')
        await host.locator('.coord-row input:not([type=tel])').nth(0).fill('Ayesha')
        await tels.nth(2).fill('7654321098')
        await host.click('button:has-text("Create event")')
        await host.wait_for_url('**/host/*', timeout=10000); await host.wait_for_timeout(800)
        mid = host.url.split('/host/')[1].split('#')[0]
        key = await host.evaluate(f"JSON.parse(localStorage.getItem('blackout:hosted')).find(e => e.id === '{mid}').key")
        H = {'x-host-key': key}
        mission = (await api(host, f'/api/events/{mid}', None, H))[1]['mission']
        pin = mission['pin']
        check('created', [c['label'] for c in mission['coordinatorList']] == ['Ayesha', 'Coordinator 2', 'Coordinator 3'], mission['coordinatorList'])

        teams = []
        for name in ['Alpha', 'Bravo', 'Charlie', 'Delta']:
            ctx = await br.new_context(viewport={'width': 375, 'height': 812}, is_mobile=True, has_touch=True)
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
            await pg.goto(f'{B}/play?pin={pin}', wait_until='networkidle')
            await pg.fill('input[maxlength="24"]', name); await pg.click('text=Join as a new team')
            await pg.wait_for_selector('.waiting-card')
            tok = await pg.evaluate("JSON.parse(localStorage.getItem('blackout:player')).token")
            teams.append((pg, tok))
        mission = (await api(host, f'/api/events/{mid}', None, H))[1]['mission']
        check('spread', [t['coord'] for t in mission['teams']] == [0, 1, 2, 0], [t['coord'] for t in mission['teams']])

        await api(host, f'/api/events/{mid}', {'action': 'start'}, H)
        await api(host, f'/api/events/{mid}', {'action': 'blackout'}, H)
        bravo, tb = teams[1]
        for code in mission['qr']:
            await api(bravo, f'/api/play?m={mid}', {'m': mid, 'action': 'scan', 'token': code}, {'x-team-token': tb})
        digits = (await api(bravo, f'/api/play?m={mid}', None, {'x-team-token': tb}))[1]
        number = ''.join(c['digits'] for c in sorted(digits['team']['clues'], key=lambda c: c['index']))
        check('own-number', number == '8765432109', number)
        st, wrong = await api(bravo, f'/api/play?m={mid}', {'m': mid, 'action': 'decode', 'number': '9876543210'}, {'x-team-token': tb})
        await bravo.wait_for_timeout(2100)
        st2, right = await api(bravo, f'/api/play?m={mid}', {'m': mid, 'action': 'decode', 'number': number}, {'x-team-token': tb})
        check('verify', st >= 400 and st2 == 200, f'{st} {wrong}; {st2} {right}')

        await bravo.reload(wait_until='networkidle')
        if await bravo.locator('text=Start the hunt').count():
            await bravo.click('text=Start the hunt'); await bravo.wait_for_timeout(4000)
        await bravo.wait_for_selector('.callbox', timeout=10000)
        box = await bravo.inner_text('.callbox')
        href = await bravo.get_attribute('.callbox a', 'href')
        width = await bravo.evaluate('document.documentElement.scrollWidth')
        await bravo.screenshot(path='/tmp/coord-phone.png')
        check('phone-callbox', 'Coordinator 2' in box and href == 'tel:+918765432109' and width == 375, f'{box!r} {href} width {width}')

        await host.reload(wait_until='networkidle'); await host.wait_for_timeout(1200)
        desk = await host.inner_text('.hunt-table')
        await host.locator('.hunt-table').scroll_into_view_if_needed()
        await host.screenshot(path='/tmp/coord-desk.png', full_page=True)
        check('desk', 'Calls' in desk and 'Ayesha' in desk and 'Verified 1st' in desk and await host.locator('.coord-list li').count() == 3, desk.replace('\n', ' ')[:140])
        check('no page errors', not errors, errors[:2])
        await br.close()
    sys.exit(0 if ok_all else 1)

asyncio.run(main())
