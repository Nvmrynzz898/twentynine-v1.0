"""Plays the solo page in a real browser at phone and desktop size. Usage: python3 tests/solo.py"""
import sys, time, pathlib
from playwright.sync_api import sync_playwright
page_file = pathlib.Path(__file__).parent.parent / 'dist/solo.html'
shots = pathlib.Path('/tmp/shots'); shots.mkdir(exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, w, h in [('phone', 375, 667), ('desktop', 1000, 760)]:
        pg = b.new_page(viewport={'width': w, 'height': h}, device_scale_factor=1.5)
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.route('**/fonts.g*/**', lambda r: r.abort())
        pg.goto(page_file.as_uri()); pg.screenshot(path=shots / f'{name}-home.png')
        pg.click('#solo'); seen = set(); hands = 0; t0 = time.time()
        while hands < 2 and time.time() - t0 < 150:
            pg.wait_for_timeout(120)
            s = pg.evaluate("""()=>({say:document.querySelector('#say').textContent,mine:document.querySelector('#say').className,
              acts:[...document.querySelectorAll('#panel button')].map(b=>b.dataset.act),pile:document.querySelectorAll('#pile .c').length,
              cards:[...document.querySelectorAll('#hand button:not([aria-disabled])')].map(b=>b.dataset.card),
              wide:document.documentElement.scrollWidth>innerWidth, clip:document.querySelector('#felt').scrollHeight>document.querySelector('#felt').clientHeight+1})""")
            assert not s['wide'] and not s['clip'], ('layout overflow', name, s)
            acts = s['acts']
            def snap(k):
                if k not in seen: seen.add(k); pg.screenshot(path=shots / f'{name}-{k}.png')
            if any('next' in a or a == 'again' for a in acts): snap('end'); hands += 1; pg.click('#panel button'); continue
            if s['mine'] != 'mine': continue
            if 'bid' in acts: snap('bid'); pg.click("#panel [data-act='bid']")
            elif any('trump' in a for a in acts): snap('trump'); pg.click('#panel button >> nth=0')
            elif any('ask' in a for a in acts): snap('ask'); pg.click('#panel button >> nth=0')
            elif acts: pg.click('#panel button >> nth=0')
            elif s['cards']:
                if s['pile'] >= 2: snap('play')
                pg.click(f"#hand [data-card='{s['cards'][0]}']", position={'x': 8, 'y': 40})
        pg.reload(); assert pg.is_visible('#resume'), 'resume missing'
        print(name, 'hands', hands, 'seen', sorted(seen), 'errors', errs); assert not errs and hands == 2
