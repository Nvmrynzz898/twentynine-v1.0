"""Four browsers at one table, over real WebRTC. Run with: npm run test:online"""
import json, subprocess, time, pathlib
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).parent.parent
BASE = 'http://localhost:8123/'
subs = [subprocess.Popen(c, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for c in (
    ['node', 'node_modules/peer/dist/bin/peerjs.js', '--port', '9000', '--host', '127.0.0.1'], ['python3', '-m', 'http.server', '8123', '-d', 'dist/test'])]
import atexit; atexit.register(lambda: [x.kill() for x in subs]); time.sleep(2)
shots = pathlib.Path('/tmp/shots'); shots.mkdir(exist_ok=True)
STATE = """()=>({mine:document.querySelector('#say').className, acts:[...document.querySelectorAll('#panel button')].map(b=>b.dataset.act),
 cards:[...document.querySelectorAll('#hand button:not([aria-disabled])')].map(b=>b.dataset.card), table:!document.querySelector('#top').hidden})"""
dropped = False; errs = []; leaks = []; views = [[], [], [], []]

def listen(pg, i):
    pg.on('pageerror', lambda e: errs.append((i, str(e))))
    pg.expose_function('__got', lambda d: views[i].append(json.loads(d)))
    pg.route('**/fonts.g*/**', lambda r: r.abort())

def move(pg):
    s = pg.evaluate(STATE); a = s['acts']
    try:
        if dropped and pg.is_visible('#skip'): pg.click('#skip', timeout=800); return
        if any('"next"' in x or x == 'again' for x in a): pg.click('#panel button', timeout=800); return 'next'
        if s['mine'] != 'mine': return
        if 'bid' in a: pg.click("[data-act='bid']" if int(pg.inner_text('#panel output')) < 18 else "[data-act*=pass]", timeout=800)
        elif a: pg.click('#panel button >> nth=0', timeout=800)
        elif s['cards']: pg.click(f"[data-card='{s['cards'][0]}']", position={'x': 8, 'y': 40}, timeout=800)
    except Exception: pass

with sync_playwright() as p:
    b = p.chromium.launch(args=['--disable-features=WebRtcHideLocalIpsWithMdns'])
    ctx = [b.new_context(viewport={'width': 390, 'height': 780}) for _ in range(5)]
    pg = [c.new_page() for c in ctx]
    for i in range(4): listen(pg[i], i)
    pg[0].goto(BASE); pg[0].click('#friends'); pg[0].wait_for_selector('#seats')
    link = pg[0].url
    # Friends open the link and tap a seat.
    for i, seat in ((1, 2), (2, 1)): pg[i].goto(link); pg[i].click(f'[data-take="{seat}"]'); pg[i].wait_for_selector('#seats')
    assert not pg[1].query_selector('[data-lobby=start]'), 'only the host may start'
    pg[0].wait_for_function("document.querySelectorAll('#seats [data-who]').length===3")
    pg[0].screenshot(path=shots / 'lobby.png')
    pg[0].click("[data-lobby=start]")
    for i in range(3): pg[i].wait_for_selector('#top', state='visible')
    print('three joined by link and started')
    pg[3].goto(link); pg[3].click('[data-take]'); pg[3].wait_for_selector('#top', state='visible'); print('fourth joined mid-game, replacing a bot')
    pg[4].goto(link); pg[4].wait_for_function("document.querySelector('#note').textContent.includes('full')"); print('fifth is told the table is full')
    hands = 0; t0 = time.time()
    while hands < 3 and time.time() - t0 < 240:
        for i in range(4):
            move(pg[i])
        hands = len({(v['handNo'], v['dealer']) for v in views[0] if v['phase'] in ('handEnd', 'matchEnd')})
        pg[0].wait_for_timeout(60)
        if hands and not dropped and views[1][-1]['phase'] == 'play' and views[1][-1]['counts'][1] < 6:
            dropped = True; was = views[1][-1]; seat = was['seat']; hand = set(was['hand'])
            pg[1].goto('about:blank'); n = len(views[0])
            for _ in range(200):
                for i in (0, 2, 3): move(pg[i])
                pg[0].wait_for_timeout(100)
                if views[0][-1]['counts'][seat] < len(hand) and len(views[0]) > n: break
            else: raise SystemExit('bot did not take over')
            print('player dropped, bot moved for them after', round(time.time() - t0), 's')
            pg[1].goto(link); pg[1].wait_for_selector('#top', state='visible'); pg[1].wait_for_timeout(500)
            v = views[1][-1]; now = set(v['hand']); same = (v['handNo'], v['dealer']) == (was['handNo'], was['dealer'])
            # The seventh card joins the hand when trump is shown. A skipped hand may have ended meanwhile.
            assert v['seat'] == seat and (not same or now <= hand | {was['aside']}), (was, v)
            print('same seat and hand after coming back')
    pg[2].screenshot(path=shots / 'online.png')
    before = views[0][-1]['scores']; n = [len(v) for v in views]
    pg[0].reload(); pg[0].wait_for_selector('#top', state='visible')
    for i in (1, 2, 3):
        for _ in range(300):
            if len(views[i]) > n[i] and pg[i].is_hidden('#net'): break
            pg[0].wait_for_timeout(100)
        else: raise SystemExit(f'friend {i} did not reconnect')
    assert views[2][-1]['scores'] == before; print('host reloaded, everyone reconnected, score kept')
    assert hands >= 3 and dropped, (hands, dropped)
    # Leak check on everything each browser received.
    n = 0
    by = {}
    for i in range(4):
        for v in views[i]: by.setdefault((v['handNo'], v['dealer'], len(v['history']), v['phase'], v['shown'], str(v['bids'])), {})[v['seat']] = v
    for group in by.values():
        for s, v in group.items():
            assert not {'hands', 'stock', 'singleSaid'} & v.keys()
            if not v['shown'] and v['bidder'] != s: assert v['trump'] is None and v['aside'] is None
            for o, w in group.items():
                if o != s:
                    assert not set(v['hand']) & set(w['hand']); n += 1
    pg[0].click('#leave'); pg[0].click('#go'); pg[1].wait_for_function("document.querySelector('#note').textContent.includes('closed')"); print('host left, friends were told')
    assert not errs, errs
    print('hands played', hands, '| views compared', n, '| no leaks, no page errors')
