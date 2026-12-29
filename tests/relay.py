"""Joining when networks or phones get in the way. Run with: npm run test:relay
Every page here may use relays only, as if the direct route were blocked."""
import asyncio, atexit, json, os, pathlib, socket, subprocess, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).parent.parent
OUT = ROOT / 'dist/relay'
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(('192.0.2.1', 9)); IP = s.getsockname()[0]; s.close()  # sends nothing
BROKER, LINE, WEB, TURN, POST = 9010, 9011, 8130, 3499, 9021

def build(name, relay, port=BROKER, ice=(), post=''):
    env = {**os.environ, 'POST': post, 'OUT': f'dist/relay/{name}', 'RELAY': relay,
           'BROKER': json.dumps({'host': 'localhost', 'port': port, 'config': {'iceTransportPolicy': 'relay', 'iceServers': list(ice)}})}
    subprocess.run(['node', 'build.mjs'], cwd=ROOT, env=env, check=True, stdout=subprocess.DEVNULL)

KEYS = {'urls': f'turn:{IP}:{TURN}', 'username': 'u', 'credential': 'p'}
build('none', '')
build('relay', f'http://localhost:{WEB}/keys.json')
build('down', f'http://localhost:{WEB}/missing.json', ice=[KEYS])
build('post', '', post=f'ws://localhost:{POST}/post')
build('nobroker', '', port=9, post=f'ws://localhost:{POST}/post')
build('asleep', f'http://localhost:{WEB}/keys.json', port=LINE)
(OUT / 'keys.json').write_text(json.dumps({'iceServers': [KEYS]}))
turn = f"""const T=require('node-turn');new T({{listeningPort:{TURN},listeningIps:['{IP}'],relayIps:['{IP}'],authMech:'long-term',credentials:{{u:'p'}},realm:'t'}}).start()"""
subs = [subprocess.Popen(c, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for c in (
    ['node', 'node_modules/peer/dist/bin/peerjs.js', '--port', str(BROKER), '--host', '127.0.0.1'],
    ['node', '--import', 'tsx', 'tests/hub-dev.ts', str(POST)], ['node', '-e', turn], ['python3', '-m', 'http.server', str(WEB), '-d', str(OUT)])]
atexit.register(lambda: [x.kill() for x in subs])

class Line:
    """Sits between a page and the broker, and can go dead without telling the page."""
    def __init__(self): self.open = []
    async def start(self): await asyncio.start_server(self.take, '127.0.0.1', LINE)
    async def take(self, r, w):
        r2, w2 = await asyncio.open_connection('127.0.0.1', BROKER)
        x = {'dead': False, 'up': w2}; self.open.append(x)
        async def pipe(a, b):
            try:
                while (d := await a.read(65536)):
                    if not x['dead']: b.write(d)
            except OSError: pass
            if not x['dead']: b.close()
        await asyncio.gather(pipe(r, w2), pipe(r2, w))
    def kill(self):
        for x in self.open: x['dead'] = True; x['up'].close()
        self.open.clear()

async def main():
    line = Line(); await line.start(); await asyncio.sleep(2)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--disable-features=WebRtcHideLocalIpsWithMdns'])
        async def page():
            pg = await (await b.new_context()).new_page()
            await pg.expose_function('__got', lambda d: None); await pg.route('**/fonts.g*/**', lambda r: r.abort())
            await pg.add_init_script("window.__v='visible';Object.defineProperty(document,'visibilityState',{get:()=>window.__v})")
            return pg
        async def host(name):
            pg = await page(); await pg.goto(f'http://localhost:{WEB}/{name}/'); await pg.click('#friends')
            await pg.wait_for_selector('#seats'); await pg.wait_for_timeout(1500); return pg
        async def joins(h, ms=20_000):
            f = await page(); await f.goto(h.url); await f.click('[data-take]', timeout=ms); await f.wait_for_selector('#seats'); return f
        async def away(h, ms):
            v = "v=>{window.__v=v;document.dispatchEvent(new Event('visibilitychange'))}"
            await h.evaluate(v, 'hidden'); line.kill(); await h.wait_for_timeout(ms); await h.evaluate(v, 'visible')

        async def blocked():
            h = await host('none'); f = await page(); await f.goto(h.url)
            await f.wait_for_function("document.querySelector('#net').textContent.startsWith('Found the host')", timeout=30_000)
        async def relayed(): await joins(await host('relay'))
        async def keys_down(): await joins(await host('down'))
        async def posted():
            h = await host('post'); f = await page(); seen = []
            f.on('websocket', lambda w: '/post' in w.url and w.on('framereceived', lambda d: seen.append(d)))
            await f.goto(h.url); await f.click('[data-take]', timeout=30_000); await f.wait_for_selector('#seats')
            await h.click('[data-lobby=start]')
            for x in (h, f): await x.wait_for_selector('#top', state='visible')
            await f.wait_for_timeout(300); assert len(seen) > 3 and not any('hand' in str(d) or 'players' in str(d) for d in seen), 'the server can read messages'
            await h.reload(); await h.wait_for_selector('#top', state='visible')
            await f.wait_for_function("document.querySelector('#net').hidden&&!document.querySelector('.say')?.textContent.includes('Away')")
            await f.wait_for_timeout(9000); assert await f.is_hidden('#net'), 'friend lost the table'
            await h.click('#menu'); await h.click('#quit'); await h.click('#go')
            await f.wait_for_function("document.querySelector('#note').textContent.includes('closed')")
        async def no_broker(): await joins(await host('nobroker'), 30_000)
        async def no_host():
            f = await page(); await f.goto(f'http://localhost:{WEB}/relay/#ABCDEFGH')
            await f.wait_for_function("document.querySelector('#net').textContent.startsWith('Waiting')", timeout=15_000)
        async def asleep():  # one after the other, because they share the line
            h = await host('asleep'); await away(h, 4000); first = await joins(h); print('ok: host away for a moment, friend joins')
            await away(h, 4000); await joins(h)
            assert await h.locator('#seats [data-who]').count() == 3 and await first.is_hidden('#net'); print('ok: away again, first friend stays and a second joins')
            h = await host('asleep'); await away(h, 16_000); await joins(h)
        cases = {'blocked network is named': blocked, 'joins through the relay': relayed, 'key service down': keys_down, 'blocked network, through our server': posted, 'matchmaking service down': no_broker,
                 'no such table': no_host, 'host away for long': asleep}
        done = await asyncio.gather(*(f() for f in cases.values()), return_exceptions=True)
        for name, e in zip(cases, done): print('FAIL' if e else 'ok', name, sep=': ', end=f'\n{e}\n' if e else '\n')
        await b.close()
    sys.exit(any(done))
asyncio.run(main())
