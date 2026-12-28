"""Rebuild thumbs/ and mockups.js for the gallery. Usage: python3 build_gallery.py [folder ...]   (needs Pillow and Playwright's headless shell)"""
import glob, html, json, os, re, shutil, subprocess, sys, tempfile, threading, http.server, functools
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
root = os.path.dirname(os.path.abspath(__file__)); H = 7000
chrome = glob.glob(os.path.expanduser('~/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell'))[0]
rel = [f'{d}/{os.path.basename(f)}' for d in (sys.argv[1:] or ('claude', 'gemini', 'muse')) for f in sorted(glob.glob(f'{root}/{d}/*.html'))]
page = '''<pre id=o></pre><script>(async()=>{const r={};await Promise.all(%s.map(async f=>{const i=document.createElement("iframe");i.width=1280;i.height=%d;i.src="/"+f;document.body.append(i);await new Promise(x=>i.onload=x);await new Promise(x=>setTimeout(x,900));const D=i.contentDocument;r[f]={title:D.title,concept:D.querySelector("meta[name=concept]")?.content||"",parts:Object.fromEntries([...D.querySelectorAll("[data-part]")].map(e=>{const b=e.getBoundingClientRect();return[e.dataset.part,[b.top,b.bottom]]}))};i.remove()}));o.textContent=JSON.stringify(r)})()</script>''' % (json.dumps(rel), H)
class S(http.server.SimpleHTTPRequestHandler):
    def do_GET(s):
        if s.path == '/__m': s.send_response(200); s.send_header('Content-Type', 'text/html'); s.end_headers(); s.wfile.write(page.encode())
        else: super().do_GET()
    def log_message(s, *a): pass
sv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(S, directory=root)); threading.Thread(target=sv.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{sv.server_port}/'
out = subprocess.run([chrome, '--no-sandbox', '--virtual-time-budget=200000', '--dump-dom', base + '__m'], capture_output=True, text=True).stdout
info = json.loads(html.unescape(re.search(r'<pre.*?>(.*?)</pre>', out, re.S).group(1)))
os.makedirs(f'{root}/thumbs', exist_ok=True); rows = []; tmpd = tempfile.mkdtemp()
def shoot(f):
    tmp = f"{tmpd}/{f[:-5].replace('/', '-')}.png"
    subprocess.run([chrome, '--no-sandbox', '--hide-scrollbars', f'--window-size=1280,{H}', '--virtual-time-budget=6000', f'--screenshot={tmp}', base + f], capture_output=True)
    im = Image.open(tmp).convert('RGB'); key = f[:-5].replace('/', '-'); strip = Image.new('RGB', (640, 2400))
    for n, p in enumerate(('hero', 'entry', 'week', 'ask', 'letter', 'app')):  # six 640x400 cells, top of each part
        if p not in info[f]['parts']: continue
        a, b = map(int, info[f]['parts'][p]); c = im.crop((0, a, 1280, min(b, a + 800))); cell = Image.new('RGB', (1280, 800), im.getpixel((4, min(b, H) - 4))); cell.paste(c, (0, 0))
        strip.paste(cell.resize((640, 400), Image.LANCZOS), (0, n * 400))
    strip.save(f'{root}/thumbs/{key}.jpg', quality=80)
with ThreadPoolExecutor(4) as ex: list(ex.map(shoot, rel))
for f in rel:
    key = f[:-5].replace('/', '-'); rows.append(dict(id=key, by=f.split('/')[0], file=f, title=info[f]['title'], concept=info[f]['concept']))
rows.sort(key=lambda r: r['id'] != 'claude-11-tied-days')  # the approved-direction blend goes first
open(f'{root}/mockups.js', 'w').write('window.MOCKUPS = ' + json.dumps(rows, ensure_ascii=False, indent=1) + ';\n'); shutil.rmtree(tmpd); print(len(rows))
