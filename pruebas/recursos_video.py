# Baja (en GitHub Actions) los recursos del editor de video: Whisper base para subtítulos y música CC0.
# Autorizado por el usuario. Los resultados quedan en salida/ y se suben a la rama recursos-video.
import os, re, json, subprocess, zipfile, io, urllib.request, shutil, glob, unicodedata
OUT = 'salida'; os.makedirs(OUT + '/musica', exist_ok=True)
UA = {'User-Agent': 'Mozilla/5.0 (Revelado build)'}
def get(u): return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=120).read()
log = []
# ---- Whisper base (Transformers.js, cuantizado q8) ----
from huggingface_hub import snapshot_download
pat = ['*.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']
for repo in ['onnx-community/whisper-base_timestamped', 'onnx-community/whisper-base']:
    try:
        d = snapshot_download(repo, allow_patterns=pat, local_dir=f'{OUT}/whisper/{repo.split("/")[1]}')
        fs = [os.path.relpath(f, d) + ' ' + str(os.path.getsize(f)) for f in glob.glob(d + '/**', recursive=True) if os.path.isfile(f) and '.cache' not in f]
        log.append(f'{repo}: ' + ', '.join(fs))
    except Exception as e: log.append(f'{repo}: ERROR {e}')
# ---- Música CC0 (Holizna en OpenGameArt) ----
PACKS = [('https://opengameart.org/content/happy-lo-fi-lofi-collection', 'Alegre', 7), ('https://opengameart.org/content/chill-beats-collection', 'Tranquila', 6),
         ('https://opengameart.org/content/funk-collection', 'Movida', 6), ('https://opengameart.org/node/161811', 'Relajada', 5),
         ('https://opengameart.org/content/sad-lo-fi-lofi-collectioni', 'Emotiva', 5), ('https://opengameart.org/content/title-screens-beginnings-collection', 'Suave', 4)]
meta = []
def slug(s): s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode(); return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:40]
for page, mood, k in PACKS:
    try:
        html = get(page).decode('utf-8', 'ignore')
        lic = 'CC0' in html; zips = sorted(set(re.findall(r'href="(https://opengameart\.org/sites/default/files/[^"]+\.zip)"', html)))
        log.append(f'{page}: CC0={lic} zips={zips}')
        if not lic or not zips: continue
        z = zipfile.ZipFile(io.BytesIO(get(zips[0])))
        aud = [n for n in z.namelist() if re.search(r'\.(mp3|ogg|wav|flac)$', n, re.I) and not n.startswith('__MACOSX')]
        aud.sort(); pick = [aud[int(i * len(aud) / k)] for i in range(min(k, len(aud)))]
        for n in pick:
            name = re.sub(r'\.(mp3|ogg|wav|flac)$', '', os.path.basename(n), flags=re.I); name = re.sub(r'^[\d\s._-]+', '', name).replace('_', ' ').strip() or name
            src = f'/tmp/{slug(name)}{os.path.splitext(n)[1]}'; open(src, 'wb').write(z.read(n)); dst = f'{OUT}/musica/{slug(mood)}-{slug(name)}.m4a'
            r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-t', '150', '-af', 'loudnorm=I=-16:TP=-1.5,afade=t=out:st=146:d=4', '-ac', '2', '-ar', '44100', '-c:a', 'aac', '-b:a', '128k', dst])
            if r.returncode == 0:
                dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst], capture_output=True, text=True).stdout.strip() or 0)
                meta.append({'f': os.path.basename(dst), 'n': name.title()[:40], 'm': mood, 'a': 'Holizna', 'l': 'CC0', 'u': page, 'd': round(dur, 1)})
    except Exception as e: log.append(f'{page}: ERROR {e}')
json.dump(meta, open(f'{OUT}/musica/lista.json', 'w'), ensure_ascii=False, indent=0)
log.append(f'canciones: {len(meta)}'); open(f'{OUT}/registro.txt', 'w').write('\n'.join(log)); print('\n'.join(log))
