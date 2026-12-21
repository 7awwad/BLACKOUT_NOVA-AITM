"""Browser regression checks for the QA audit of 19 December 2026 (bugs BO-01 to BO-28).

Plays one practice event end to end against a running build and prints PASS or FAIL per bug.
Rule-level bugs (BO-02, BO-07, BO-08, BO-15, BO-18, BO-21) also have unit tests in tests/.

    npm run build && npx next start -p 3100
    python3 tests/e2e/regression.py          # BASE_URL, CHROME_PATH and AXE_PATH can be overridden

Needs Python Playwright (pip install playwright), a Chrome or Chromium binary and,
for the contrast check, axe-core (npm i --no-save axe-core).
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

B = os.environ.get('BASE_URL', 'http://localhost:3100')
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
AXE = os.environ.get('AXE_PATH', 'node_modules/axe-core/axe.min.js')
results: dict[str, tuple[bool, str]] = {}
LONG_NAME = 'Annual Inter-College Technical Festival BLACKOUT Grand Finale'


def check(bug, ok, detail=''):
    results[bug] = (bool(ok), str(detail))


async def api(page, url, body=None, headers=None):
    return await page.evaluate(
        """async ([u, b, h]) => { const r = await fetch(u, b ? {method: 'POST', headers: {'content-type': 'application/json', ...(h || {})}, body: JSON.stringify(b)} : {headers: h || {}});
           return [r.status, await r.json().catch(() => null)]; }""", [url, body, headers])


async def width(page):
    return await page.evaluate('[document.documentElement.clientWidth, document.documentElement.scrollWidth]')


async def contrast(page):
    if not os.path.exists(AXE):
        return None
    await page.add_script_tag(path=AXE)
    return await page.evaluate("""async () => (await axe.run(document, {runOnly: ['color-contrast']})).violations.reduce((n, v) => n + v.nodes.length, 0)""")


async def join(br, pin, name, size=(390, 844)):
    ctx = await br.new_context(viewport={'width': size[0], 'height': size[1]}, is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    await pg.goto(f'{B}/play?pin={pin}', wait_until='networkidle')
    await pg.fill('input[maxlength="24"]', name)
    await pg.click('text=Join as a new team')
    await pg.wait_for_selector('.waiting-card')
    tok = await pg.evaluate("JSON.parse(localStorage.getItem('blackout:player')).token")
    return pg, tok, ctx


async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        errors: list[str] = []

        # ---------- pages that need no event ----------
        pg = await (await br.new_context(viewport={'width': 1366, 'height': 768})).new_page()
        await pg.goto(B + '/', wait_until='networkidle')
        text = await pg.inner_text('main')
        check('BO-19', 'Four mini games' in text and 'Reaction round' in text, 'home lists four games')
        await pg.goto(B + '/definitely-missing', wait_until='networkidle')
        check('BO-27', 'This page is in the dark' in await pg.inner_text('body'), 'branded 404')
        await pg.goto(B + '/host', wait_until='networkidle')
        await pg.fill('input[type=tel]', '12345')
        check('BO-23', 'starting with 6, 7, 8 or 9' in await pg.inner_text('#phoneHelp'), await pg.inner_text('#phoneHelp'))
        statuses = []
        for i in range(70):
            statuses.append((await api(pg, f'/api/screen/{100000 + i}'))[0])
        check('BO-14', 429 in statuses, f'unknown-PIN lookups: {statuses.count(404)} x 404, then {statuses.count(429)} x 429')

        # ---------- final review (FR-*) ----------
        meta = {}
        for path in ('/robots.txt', '/sitemap.xml', '/manifest.webmanifest', '/opengraph-image', '/apple-icon'):
            meta[path] = (await pg.evaluate("u => fetch(u).then(r => r.status)", path))
        check('FR-SEO', all(v == 200 for v in meta.values()), meta)
        fonts_ctx = await br.new_context(viewport={'width': 1366, 'height': 768})
        fp = await fonts_ctx.new_page()
        third = []
        fp.on('request', lambda r: third.append(r.url) if not r.url.startswith(B) and not r.url.startswith('data:') else None)
        await fp.goto(B + '/', wait_until='networkidle')
        fam = await fp.evaluate("getComputedStyle(document.querySelector('h1')).fontFamily")
        loaded = await fp.evaluate("document.fonts.check('900 40px ' + getComputedStyle(document.querySelector('h1')).fontFamily.split(',')[0])")
        check('FR-fonts', not third and loaded, f'third-party requests={len(third)}, headline font loaded={loaded}')
        await fonts_ctx.close()

        # ---------- the organiser ----------
        hctx = await br.new_context(viewport={'width': 1366, 'height': 768}, permissions=['clipboard-read', 'clipboard-write'])
        host = await hctx.new_page()
        host.on('pageerror', lambda e: errors.append('desk: ' + str(e)))
        await host.goto(B + '/host', wait_until='networkidle')
        await host.fill('input[maxlength="60"]', LONG_NAME)
        await host.click('text=Create a practice event')
        await host.wait_for_url('**/host/*'); await host.wait_for_timeout(800)
        mid = host.url.split('/host/')[1].split('#')[0]
        pin = (await host.locator('.pin-chip b').inner_text()).strip()
        key = await host.evaluate(f"JSON.parse(localStorage.getItem('blackout:hosted')).find(e => e.id === '{mid}').key")
        H = {'x-host-key': key}

        alpha, ta, actx = await join(br, pin, 'Alpha', (375, 812))
        bravo, tb, bctx = await join(br, pin, 'Bravo', (390, 844))
        charlie, tc, cctx = await join(br, pin, 'Charlie', (390, 844))
        delta, td, dctx_ = await join(br, pin, 'Delta', (390, 844))
        for page, who in ((alpha, 'alpha'), (bravo, 'bravo'), (charlie, 'charlie')):
            page.on('pageerror', lambda e, w=who: errors.append(w + ': ' + str(e)))
        await host.wait_for_timeout(1500)
        teams = {t['name']: t['id'] for t in (await api(host, f'/api/events/{mid}', None, H))[1]['mission']['teams']}

        # FR-NAT: a campus shares one public IP; 50 joins from it must not be refused.
        nat = [(await api(host, '/api/join', {'pin': pin, 'peek': True}))[0] for _ in range(50)]
        check('FR-NAT', all(s == 200 for s in nat), f'{nat.count(200)} of 50 allowed')

        # BO-15: Remove asks first, and the removed phone is told why.
        await host.click('button:text-is("Teams (4)")')
        await host.click('button[aria-label="Remove Delta"]')
        await host.wait_for_timeout(400)
        asked = await host.locator('[role=alertdialog]:has-text("Remove Delta?")').count() == 1
        await host.click('text=Remove team'); await delta.wait_for_timeout(2500)
        told = 'removed your team' in await delta.inner_text('body')
        check('BO-15', asked and told, f'confirm shown={asked}, phone told={told}')

        # BO-09 and BO-10: riddle drafts survive tab switches; a focused field is not hidden under the header.
        await host.click('button:text-is("Riddles")')
        first = host.locator('fieldset input').first
        await first.fill('Draft title')
        await host.click('button:text-is("Teams (3)")'); await host.click('button:text-is("Riddles")')
        kept = await first.input_value()
        await host.click('text=Add a riddle')
        await host.click('text=Save riddles'); await host.wait_for_timeout(300)
        pos = await host.evaluate("(() => { const a = document.activeElement.getBoundingClientRect(); const h = document.querySelector('.desk-bar').getBoundingClientRect(); return [Math.round(a.top), Math.round(h.bottom)]; })()")
        check('BO-09', kept == 'Draft title', f'title after switching tabs: {kept!r}')
        check('BO-10', pos[0] >= pos[1], f'focused field top {pos[0]}, header bottom {pos[1]}')
        await host.click('fieldset:last-of-type >> text=Remove riddle')
        await first.fill('The silent witness')
        await host.click('text=Save riddles'); await host.wait_for_timeout(500)
        await host.click('button:text-is("Run the round")')

        # BO-03: opening the co-host link on the organiser's own browser keeps the organiser desk.
        await host.click('.desk-links button:text-is("Create")')
        await host.wait_for_selector('.cohost-link')
        shown = await host.inner_text('.cohost-link')
        await host.click('.desk-links .link-row:has-text("Co-host link") button:text-is("Copy")')
        link = await host.evaluate('navigator.clipboard.readText()')
        other = await hctx.new_page()
        await other.goto(link, wait_until='networkidle'); await other.wait_for_timeout(1500)
        await host.reload(wait_until='networkidle'); await host.wait_for_timeout(1000)
        kept_key = await host.evaluate(f"JSON.parse(localStorage.getItem('blackout:hosted')).find(e => e.id === '{mid}').key") == key
        check('BO-03', kept_key and await host.locator('.cohost-bar').count() == 0, f'organiser key kept={kept_key}')
        check('BO-28 desk', 'key=••••••' in shown and link.split('key=')[1] not in shown, 'co-host key masked on the desk')
        await other.close()

        # BO-26: pasting the desk link while on the desk takes effect without a reload.
        await host.evaluate(f"location.hash = 'key={key}'"); await host.wait_for_timeout(1500)
        check('BO-26', await host.locator('text=Start the round').count() == 1 and 'key=' not in host.url, 'hash read on change')

        # BO-11: dialogs take focus, keep the page behind inert, and close on Escape.
        await host.click('text=Start the round'); await host.wait_for_timeout(600)
        await host.click('text=Trigger BLACKOUT')
        await host.wait_for_selector('[role=alertdialog]'); await host.wait_for_timeout(200)
        inside = await host.evaluate("document.querySelector('[role=alertdialog]').contains(document.activeElement)")
        bg_inert = await host.evaluate("[...document.body.children].some(c => c.hasAttribute('inert'))")
        await host.keyboard.press('Escape'); await host.wait_for_timeout(200)
        closed = await host.locator('[role=alertdialog]').count() == 0
        check('BO-11', inside and bg_inert and closed, f'focus inside={inside}, background inert={bg_inert}, Escape closes={closed}')

        # FR-timeup: at 0:00 the desk says what to do and offers more time; phones say why moves stop.
        async def zero(route):
            resp = await route.fetch(); data = await resp.json()
            if 'mission' in data: data['mission']['left'] = 0
            elif 'left' in data: data['left'] = 0
            await route.fulfill(response=resp, json=data)
        await host.route('**/api/events/*', zero); await alpha.route('**/api/play?*', zero)
        await host.reload(wait_until='networkidle'); await host.wait_for_timeout(1500); await alpha.wait_for_timeout(9000)
        desk_bar = await host.locator('.timeup-bar:has-text("Add 5 minutes")').count()
        phone_bar = await alpha.locator('.timeup').count()
        await host.unroute('**/api/events/*'); await alpha.unroute('**/api/play?*')
        check('FR-timeup', desk_bar == 1 and phone_bar == 1, f'desk banner={desk_bar}, phone banner={phone_bar}')
        await host.reload(wait_until='networkidle'); await host.wait_for_timeout(1000)

        # BO-01: Resume is clickable while paused; phones still show the pause screen.
        await host.click('button:text-is("Pause")'); await alpha.wait_for_timeout(1800)
        btn = host.locator('button:text-is("Resume")')
        hit = await btn.evaluate('b => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e === b || b.contains(e); }')
        phone_paused = await alpha.locator('.pause-overlay').count() > 0
        await btn.click(); await host.wait_for_timeout(900)
        resumed = await host.locator('button:text-is("Pause")').count() > 0
        check('BO-01', hit and resumed and phone_paused, f'click reaches Resume={hit}, resumed={resumed}, phone overlay={phone_paused}')

        # BO-08 in the browser: another tab of the same team sees the hint and is not offered it again.
        await api(host, f'/api/events/{mid}', {'action': 'stage', 'kind': 'riddles'}, H)
        await alpha.wait_for_timeout(4500)
        await alpha.click('.riddle >> nth=1 >> text=Hint (−1 pt)'); await alpha.wait_for_timeout(800)
        a2 = await actx.new_page()
        await a2.goto(f'{B}/play?pin={pin}', wait_until='networkidle'); await a2.wait_for_timeout(4500)
        offered = await a2.locator('.riddle >> nth=1 >> text=Hint (−1 pt)').count()
        seen = await a2.locator('.riddle >> nth=1 >> .callout').count()
        check('BO-08', offered == 0 and seen == 1, f'second tab: hint offered={offered}, hint shown={seen}')
        await a2.close()

        # Sea Battle: BO-20 (one shot per click) and BO-25 (enemy squares are "not fired at").
        await api(host, f'/api/events/{mid}', {'action': 'stage', 'kind': 'sea', 'pairs': [[teams['Alpha'], teams['Bravo']]]}, H)
        await alpha.wait_for_timeout(4500)
        fleet = [[0, 1, 2, 3, 4], [10, 11, 12, 13], [20, 21, 22], [30, 31, 32], [40, 41]]
        await api(alpha, '/api/play', {'m': mid, 'action': 'sea-deploy', 'fleet': fleet}, {'x-team-token': ta})
        await api(bravo, '/api/play', {'m': mid, 'action': 'sea-deploy', 'fleet': fleet}, {'x-team-token': tb})
        await alpha.wait_for_timeout(1500)
        v = (await api(alpha, f'/api/play?m={mid}', None, {'x-team-token': ta}))[1]
        if not v['game']['sea']['yourTurn']:
            await api(bravo, '/api/play', {'m': mid, 'action': 'sea-fire', 'cell': 99}, {'x-team-token': tb}); await alpha.wait_for_timeout(1600)
        label = await alpha.locator('[aria-label^="Their waters"] [role=gridcell]').first.get_attribute('aria-label')
        check('BO-25', 'not fired at' in label, label)
        await alpha.locator('[aria-label^="Their waters"] [role=gridcell]').nth(55).click()
        await alpha.evaluate("window.__t = []; new MutationObserver(() => document.querySelectorAll('.toast').forEach(t => window.__t.push(t.innerText))).observe(document.body, {subtree: true, childList: true})")
        await alpha.locator('.fire-row button').dblclick(); await alpha.wait_for_timeout(1500)
        toasts = await alpha.evaluate('window.__t')
        check('BO-20', not any('other team’s turn' in t for t in toasts), f'toasts after a double-click: {sorted(set(toasts))}')

        # Rocket: BO-17 (Lock in the kick visible on a 375 px phone without scrolling).
        await api(host, f'/api/events/{mid}', {'action': 'stage', 'kind': 'rocket', 'pairs': [[teams['Alpha'], teams['Bravo']]]}, H)
        await alpha.wait_for_timeout(4500)
        await alpha.evaluate('scrollTo(0, 0)')
        box = await alpha.locator('button:has-text("Lock in the")').bounding_box()
        check('BO-17', box is not None and box['y'] + box['height'] <= 812, f'Lock button bottom at {box and round(box["y"] + box["height"])} px in an 812 px window')
        await alpha.screenshot(path='/tmp/bo17-rocket-375.png')

        # Reaction: BO-02 in the browser.
        await api(host, f'/api/events/{mid}', {'action': 'stage', 'kind': 'reaction', 'rounds': 3}, H)
        v = (await api(bravo, f'/api/play?m={mid}', None, {'x-team-token': tb}))[1]
        tl = v['game']['reaction']['timeline'][0]
        off = await bravo.evaluate('Date.now()') - v['serverNow']
        await bravo.wait_for_timeout(max(0, tl['goAt'] + off - await bravo.evaluate('Date.now()') + 350))
        cheat = (await api(bravo, '/api/play', {'m': mid, 'action': 'react', 'round': 0, 'ms': 20}, {'x-team-token': tb}))[1]
        check('BO-02', 'Too fast' in (cheat or {}).get('message', ''), (cheat or {}).get('message'))

        # BO-04: polling rate while playing.
        await alpha.evaluate('performance.clearResourceTimings()'); await alpha.wait_for_timeout(10000)
        polls = await alpha.evaluate("performance.getEntriesByType('resource').filter(r => r.name.includes('/api/')).length")

        # BLACKOUT and the hunt.
        await api(host, f'/api/events/{mid}', {'action': 'end-stage'}, H)
        await api(host, f'/api/events/{mid}', {'action': 'blackout'}, H)
        await alpha.wait_for_selector('text=Start the hunt', timeout=8000); await alpha.wait_for_timeout(600)
        await alpha.click('text=Start the hunt')
        await alpha.wait_for_selector('.blackout.alert', state='detached', timeout=8000)

        # BO-12: a code typed or pasted with a space still works.
        codes = (await api(host, f'/api/events/{mid}', None, H))[1]['mission']['qr']
        await alpha.click('text=Scan a QR card'); await alpha.wait_for_timeout(800)
        code_box = alpha.locator('.scanner input')
        spaced = codes[0][:3].lower() + ' ' + codes[0][3:].lower()
        await code_box.fill(spaced)
        val = await code_box.input_value()
        check('BO-12', val == codes[0], f'{spaced!r} became {val!r}')
        await alpha.click('.scanner >> text=Recover'); await alpha.wait_for_timeout(2300)
        # The practice buttons include the bluff cards, so press only the ones for real cards.
        tokens = (await api(alpha, f'/api/play?m={mid}', None, {'x-team-token': ta}))[1]['practiceTokens']
        for code in codes[1:]:
            await alpha.click(f'text=Scan card {tokens.index(code) + 1}'); await alpha.wait_for_timeout(2300)

        hunt_contrast = await contrast(alpha)

        # BO-13: pasting the whole number into the first box fills all three.
        phone = await alpha.evaluate(f"""fetch('/api/play?m={mid}', {{headers: {{'x-team-token': '{ta}'}}}}).then(r => r.json()).then(v => v.team.clues.sort((a, b) => a.index - b.index).map(c => c.digits).join(''))""")
        await alpha.locator('.decoder-boxes input').first.focus()
        await alpha.evaluate("""p => { const i = document.querySelector('.decoder-boxes input'); const dt = new DataTransfer(); dt.setData('text/plain', p); i.dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true})); }""", phone[:3] + ' ' + phone[3:6] + ' ' + phone[6:])
        await alpha.wait_for_timeout(300)
        boxes = await alpha.evaluate("[...document.querySelectorAll('.decoder-boxes input')].map(i => i.value).join('')")
        check('BO-13', boxes == phone, f'boxes hold {boxes}')
        await alpha.click('text=Verify the number'); await alpha.wait_for_timeout(1500)

        # BO-05: the verified hunt screen fits 375 and 390 px phones.
        w375 = await width(alpha)
        await alpha.set_viewport_size({'width': 390, 'height': 844}); await alpha.wait_for_timeout(300)
        w390 = await width(alpha)
        await alpha.set_viewport_size({'width': 375, 'height': 812})
        check('BO-05', w375[1] <= w375[0] and w390[1] <= w390[0], f'375: {w375}, 390: {w390}')
        await alpha.screenshot(path='/tmp/bo05-hunt-375.png', full_page=True)

        # BO-06 and BO-24: the desk on a phone fits, Confirm call is reachable, targets are 24 px or more.
        dctx = await br.new_context(viewport={'width': 375, 'height': 812}, is_mobile=True, has_touch=True)
        dk = await dctx.new_page()
        await dk.goto(f'{B}/host/{mid}#key={key}', wait_until='networkidle'); await dk.wait_for_timeout(1200)
        dw = await width(dk)
        cbox = await dk.locator('.hunt-action button').first.bounding_box()
        check('BO-06', dw[1] <= dw[0] and cbox and cbox['x'] + cbox['width'] <= dw[0], f'desk {dw}, Confirm call right edge {cbox and round(cbox["x"] + cbox["width"])}')
        small = await dk.evaluate("[...document.querySelectorAll('main button, main select, main input')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.width < 24 || r.height < 24); }).map(e => e.getAttribute('aria-label') || e.textContent.trim()).slice(0, 5)")
        check('BO-24', not small, f'controls under 24 px: {small}')
        await dk.screenshot(path='/tmp/bo06-desk-375.png', full_page=True)
        desk_contrast = await contrast(dk)

        # BO-28: the big screen header stays on one line with a long event name.
        scr = await (await br.new_context(viewport={'width': 1366, 'height': 768})).new_page()
        await scr.goto(f'{B}/screen/{pin}', wait_until='networkidle'); await scr.wait_for_timeout(800)
        name_h = await scr.evaluate("(() => { const e = document.querySelector('.screen-event'); return [e.getBoundingClientRect().height, parseFloat(getComputedStyle(e).fontSize)]; })()")
        check('BO-28 screen', name_h[0] <= name_h[1] * 1.8, f'event name {round(name_h[0])} px tall at {round(name_h[1])} px type')

        # Finish: Alpha wins. BO-18 (clock stops) and BO-04 (polling stops).
        await api(host, f'/api/events/{mid}', {'action': 'winner', 'teamId': teams['Alpha']}, H)
        await alpha.wait_for_timeout(2500)
        c1 = await alpha.inner_text('.clock'); await alpha.wait_for_timeout(3000); c2 = await alpha.inner_text('.clock')
        check('BO-18', c1 == c2, f'clock {c1} then {c2}')
        await alpha.evaluate('performance.clearResourceTimings()'); await alpha.wait_for_timeout(5000)
        after = await alpha.evaluate("performance.getEntriesByType('resource').filter(r => r.name.includes('/api/')).length")
        check('BO-04', polls <= 13 and after == 0, f'{polls} API calls in 10 s while playing (was 18); {after} in 5 s after the end')

        res = await (await br.new_context(viewport={'width': 1366, 'height': 768})).new_page()
        await res.goto(f'{B}/results/{pin}', wait_until='networkidle'); await res.wait_for_timeout(800)
        res_contrast = await contrast(res)
        check('BO-16', hunt_contrast == 0 and desk_contrast == 0 and res_contrast == 0,
              f'contrast failures: hunt {hunt_contrast}, desk {desk_contrast}, results {res_contrast}')

        # BO-22: a broken saved session opens the event's join form, not an error.
        bad = await (await br.new_context(viewport={'width': 390, 'height': 844})).new_page()
        await bad.goto(B + '/', wait_until='networkidle')
        await bad.evaluate(f"localStorage.setItem('blackout:player', JSON.stringify({{missionId: '{mid}', token: 'broken', pin: '{pin}', teamName: 'X'}}))")
        await bad.goto(B + '/play', wait_until='networkidle'); await bad.wait_for_timeout(1500)
        body = await bad.inner_text('body')
        check('BO-22', 'My team already joined' in body and 'PIN not found' not in body, 'join form shown')

        check('no page errors', not errors, '; '.join(errors[:3]))
        await br.close()

    pad = max(len(k) for k in results)
    for bug, (ok, detail) in sorted(results.items()):
        print(f"{'PASS' if ok else 'FAIL'}  {bug.ljust(pad)}  {detail}")
    sys.exit(0 if all(ok for ok, _ in results.values()) else 1)


asyncio.run(main())
