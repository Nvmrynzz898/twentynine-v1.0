"""Two players meet by link, become friends, and find each other's tables. Run with: npm run test:friends"""
import atexit, json, os, pathlib, subprocess, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).parent.parent
env = {**os.environ, 'OUT': 'dist/friends', 'HUB': 'ws://localhost:9020/hub', 'BROKER': '{"host":"localhost","port":9040}'}
subprocess.run(['node', 'build.mjs'], cwd=ROOT, env=env, check=True, stdout=subprocess.DEVNULL)
subs = [subprocess.Popen(c, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for c in (
    ['node', 'node_modules/peer/dist/bin/peerjs.js', '--port', '9040', '--host', '127.0.0.1'],
    ['node', '--import', 'tsx', 'tests/hub-dev.ts', '9020'], ['python3', '-m', 'http.server', '8150', '-d', 'dist/friends'])]
atexit.register(lambda: [x.kill() for x in subs]); time.sleep(3)
BASE = 'http://localhost:8150/'
shots = pathlib.Path('/tmp/shots'); shots.mkdir(exist_ok=True)
errs = []; dialogs = []

with sync_playwright() as p:
    b = p.chromium.launch(args=['--disable-features=WebRtcHideLocalIpsWithMdns'])
    def player(name, w=360, h=740):
        pg = b.new_context(viewport={'width': w, 'height': h}).new_page()
        pg.set_default_timeout(12_000)
        pg.on('pageerror', lambda e: errs.append((name, str(e)))); pg.on('dialog', lambda d: (dialogs.append(d.message), d.accept()))
        pg.expose_function('__got', lambda d: None); pg.route('**/fonts.g*/**', lambda r: r.abort())
        pg.goto(BASE); pg.fill('#myname', name); pg.press('#myname', 'Enter')
        return pg
    def fits(pg, k):
        pg.screenshot(path=shots / f'{k}.png')
        assert not pg.evaluate('document.documentElement.scrollWidth>innerWidth||[...document.querySelectorAll("#home,#lobby")].some(e=>e.scrollWidth>e.clientWidth)'), f'{k} is too wide'
    ana = player('Ana'); raj = player('Raj', 1000, 760); eve = player('Eve')
    ana.wait_for_selector('#live p:has-text("Add friends when")')
    dup = player('raj'); dup.wait_for_selector('#live:has-text("Someone else has that name")'); print('a name can be used once')

    ana.click('#friends'); ana.wait_for_selector('#seats')
    raj.goto(ana.url); raj.click('[data-take="1"]'); raj.wait_for_selector('#seats')
    raj.click('#seats [data-bond=ask]'); ana.click('#seats [data-bond=accept]'); raj.wait_for_selector('#seats small:has-text("Friend")'); print('friends made at the table')
    raj.evaluate("location.hash=''"); raj.goto('about:blank'); raj.goto(BASE)
    ana.click('#seats [data-edit] >> nth=0', timeout=3000)
    ana.fill('#botName', '<b>Kamal'); ana.click('[data-pic="6"]'); fits(ana, 'edit'); ana.click('[data-save]')
    ana.wait_for_selector('#seats :text("<b>Kamal")'); print('host named a bot, markup stays text')
    ana.fill('#title', 'Friday cards'); ana.press('#title', 'Enter')
    raj.wait_for_selector('#live b:text-is("Friday cards")'); fits(raj, 'live')
    assert 'Friday' not in eve.inner_text('#live'), 'a stranger sees the table'; print('friend sees the table, stranger does not')
    raj.click('[data-table]'); raj.wait_for_selector('#seats'); print('one tap returns to the same seat')

    # Eve has only the link. Two people go for one seat.
    link = ana.url; eve.goto(link); dup.goto(link)
    for x in (eve, dup): x.wait_for_selector('#pick')
    dup.click('#back'); dup.wait_for_selector('#home', state='visible'); assert '#' not in dup.url; dup.goto(link); dup.wait_for_selector('#pick'); print('back from picking a seat')
    fits(eve, 'pick'); free = eve.get_attribute('[data-take]', 'data-take')
    for x in (eve, dup): x.evaluate(f"""document.querySelector('[data-take="{free}"]')?.click()""")
    dup.wait_for_function("document.querySelector('#seats')||document.querySelector('#lobby').textContent.includes('just taken')||document.querySelector('#pick')")
    ana.wait_for_timeout(800); assert ana.locator('#seats [data-who]').count() == 3; print('one seat, one player')
    dup.goto('about:blank')
    fits(ana, 'lobby'); ana.click('[data-lobby=start]')
    for x in (ana, raj, eve): x.wait_for_selector('#top', state='visible')
    assert not ana.evaluate("[...document.querySelectorAll('.who')].some(e=>e.scrollWidth>e.clientWidth+1)"), 'a name is cut off'
    ana.wait_for_timeout(500); ana.screenshot(path=shots / 'named.png')
    assert '<b>Kamal' in ana.inner_text('#mid') or free == '2', ana.inner_text('#mid')
    eve.click('#menu'); eve.wait_for_selector('#folk [data-bond=ask] >> nth=0'); eve.screenshot(path=shots / 'menu.png'); print('started; friends can be added from the menu')

    raj.click('#leave'); assert raj.is_visible('#sure :text("A bot takes your seat")'); raj.click('#stay'); assert raj.is_visible('#top')
    raj.click('#leave'); raj.click('#go'); raj.wait_for_selector('[data-table]')
    ana.click('#menu'); ana.click('#quit'); ana.click('#go'); raj.wait_for_selector('#live p:has-text("No live tables")'); print('the table is gone when the host leaves')
    raj.click('#live summary'); raj.click('#live [data-bond=drop]'); ana.wait_for_selector('#live p:has-text("Add friends when")'); print('friend removed on both sides')
    ana.click('[data-theme=blue]'); ana.reload(); assert ana.evaluate('document.documentElement.dataset.theme') == 'blue'; fits(ana, 'blue')

    subs[1].kill(); ana.wait_for_selector('#live p:has-text("offline")')
    ana.click('#friends'); ana.wait_for_selector('#seats'); eve.goto('about:blank'); eve.goto(ana.url); eve.click('[data-take]'); eve.wait_for_selector('#seats'); print('server down: links still work')
    eve.click('#back'); eve.wait_for_selector('#home', state='visible'); ana.wait_for_function("document.querySelectorAll('#seats [data-who]').length===1"); print('back from the lobby frees the seat')
    assert not errs, errs
    print('all good')
