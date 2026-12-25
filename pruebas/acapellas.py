# Baja (en GitHub Actions) unas voces a cappella con licencia CC de ccMixter (host autorizado) para medir
# si quitar la música mejora los subtítulos de canciones. Solo para pruebas: no van en la app.
import os, json, urllib.request, subprocess
OUT = 'salida'; os.makedirs(OUT, exist_ok=True); UA = {'User-Agent': 'Mozilla/5.0 (Revelado pruebas)'}
def get(u): return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=120).read()
q = []
for base in ['https://ccmixter.org/api/query?', 'http://ccmixter.org/api/query?']:
    try: raw = get(base + 'tags=acappella&f=json&limit=40&sort=rank').decode('utf-8', 'ignore')
    except Exception as e: print(base, e); continue
    if raw.lstrip().startswith('['): q = json.loads(raw); break
    print('no es lista:', raw[:200])
log, n = [], 0
for it in q:
    if n >= 5: break
    lic = it.get('license_name', ''); fs = [f for f in it.get('files', []) if f.get('download_url', '').lower().endswith('.mp3')]
    if not fs or 'Sampling' in lic: continue
    try:
        src = f'/tmp/a{n}.mp3'; open(src, 'wb').write(get(fs[0]['download_url']))
        dst = f'{OUT}/acap{n}.wav'
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', '20', '-i', src, '-t', '30', '-ac', '2', '-ar', '44100', dst])
        if r.returncode: continue
        log.append({'f': os.path.basename(dst), 'titulo': it.get('upload_name'), 'autor': it.get('user_name'), 'licencia': lic, 'url': it.get('file_page_url')}); n += 1
    except Exception as e: log.append({'error': str(e)})
json.dump(log, open(f'{OUT}/acapellas.json', 'w'), ensure_ascii=False, indent=1); print(json.dumps(log, ensure_ascii=False, indent=1))
