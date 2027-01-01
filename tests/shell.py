"""The Android app's first page: how it picks the newest game. Run with: npm run test:shell"""
import http.server, os, pathlib, subprocess, threading, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).parent.parent; OUT = ROOT / 'dist/shell'
public = {'body': '', 'wait': 0, 'up': True}
class Public(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        time.sleep(public['wait']); self.send_response(200 if public['up'] else 500)
        self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Content-Type', 'text/html'); self.end_headers()
        try: self.wfile.write(public['body'].encode())
        except BrokenPipeError: pass
class Files(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a): super().__init__(*a, directory=str(OUT))
    def log_message(self, *a): pass
def serve(h):
    s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), h); threading.Thread(target=s.serve_forever, daemon=True).start(); return s.server_port
page = f'http://localhost:{serve(Public)}/'
subprocess.run(['node', 'build.mjs'], cwd=ROOT, check=True, stdout=subprocess.DEVNULL, env={**os.environ, 'APP': '1', 'OUT': 'dist/shell', 'BROKER': '{}', 'PAGE': page})
packed = (OUT / 'game.html').read_text(); title = packed.split('<title>')[1].split('<')[0]
version = lambda n: packed.replace('<title>', f'<title>{n} ')
with sync_playwright() as p:
    c = p.chromium.launch().new_context(); app = f'http://localhost:{serve(Files)}/'; errs = []
    def start(want, what, ok=True):
        pg = c.new_page(); pg.route('**/fonts.g*/**', lambda r: r.abort()); pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(app); pg.wait_for_function('t=>document.title===t', arg=want, timeout=8000)
        if ok: pg.wait_for_selector('#home h1'); (want == title) or pg.wait_for_function("!localStorage['shell-trying']"); assert pg.locator('#felts option').count() == 4
        pg.wait_for_timeout(300); print(what); return pg
    public['up'] = False; start(title, 'no network: the packed game starts').close()
    public.update(up=True, body='<html>Sign in to this wifi</html>'); start(title, 'a wifi sign-in page is not taken for the game').close()
    public['body'] = version('B'); pg = start(f'B {title}', 'a new version shows at the next start')
    pg.evaluate("localStorage['kept']='1'"); pg.close()
    public['up'] = False; pg = start(f'B {title}', 'no network: the downloaded version starts'); assert pg.evaluate("localStorage['kept']") == '1'; pg.close()
    public.update(up=True, body=version('C'), wait=3.5); pg = start(f'B {title}', 'slow network: the old version starts')
    pg.wait_for_function("localStorage['shell-page'].includes('<title>C ')"); pg.close(); public['up'] = False; public['wait'] = 0
    start(f'C {title}', 'and the slow download is used next time').close(); assert not errs, errs
    public.update(up=True, body=version('D').replace('<script type="module">', '<script type="module">throw new Error("broken");'))
    start(f'D {title}', 'a broken version is tried once', ok=False).close(); assert errs; errs.clear()
    for _ in range(2): start(title, 'then the packed game starts instead').close()
    public['body'] = version('E'); start(f'E {title}', 'and the repaired version is used').close()
    (OUT / 'game.html').write_text(version('F')); public['up'] = False; start(f'F {title}', 'a newly installed app starts with its own game').close(); assert not errs, errs
