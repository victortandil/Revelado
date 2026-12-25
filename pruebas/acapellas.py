# Baja (en GitHub Actions) voces reales sin música con licencia libre (Wikimedia Commons e Internet Archive, hosts autorizados)
# para medir si quitar la música mejora los subtítulos de canciones. Solo para pruebas: no van en la app.
import os, json, urllib.request, urllib.parse, subprocess
OUT = 'salida'; os.makedirs(OUT, exist_ok=True); UA = {'User-Agent': 'Revelado-pruebas/1.0 (github.com/victortandil/Revelado)'}
def get(u): return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=120).read()
log = []; n = 0
def add(url, title, lic, page, kind):
    global n
    try:
        src = f'/tmp/a{n}'; open(src, 'wb').write(get(url)); dst = f'{OUT}/voz{n}.wav'
        d = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip() or 0)
        if d < 12: return
        ss = str(min(15, max(0, d - 30)))
        if subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', ss, '-i', src, '-t', '30', '-ac', '2', '-ar', '44100', dst]).returncode: return
        log.append({'f': os.path.basename(dst), 'tipo': kind, 'titulo': title, 'licencia': lic, 'url': page}); n += 1
    except Exception as e: log.append({'error': str(e), 'url': url})
def commons(cat, kind, k):
    c = 0
    try:
        u = 'https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode({'action': 'query', 'format': 'json', 'generator': 'categorymembers', 'gcmtitle': cat, 'gcmtype': 'file', 'gcmlimit': 50, 'prop': 'imageinfo', 'iiprop': 'url|extmetadata'})
        pages = json.loads(get(u)).get('query', {}).get('pages', {})
    except Exception as e: log.append({'error': str(e), 'cat': cat}); return
    for p in pages.values():
        if c >= k: break
        ii = (p.get('imageinfo') or [{}])[0]; url = ii.get('url', '')
        if not url.lower().endswith(('.ogg', '.oga', '.opus', '.flac', '.wav', '.mp3')): continue
        lic = ii.get('extmetadata', {}).get('LicenseShortName', {}).get('value', '')
        b = n; add(url, p.get('title'), lic, ii.get('descriptionurl'), kind); c += n - b
for cat, kind, k in [('Category:A cappella', 'canto', 4), ('Category:Female voice singing', 'canto', 3), ('Category:Male voice singing', 'canto', 3), ('Category:Spoken Wikipedia - Spanish', 'habla castellano', 3)]:
    commons(cat, kind, k)
json.dump(log, open(f'{OUT}/acapellas.json', 'w'), ensure_ascii=False, indent=1); print(json.dumps(log, ensure_ascii=False, indent=1))
