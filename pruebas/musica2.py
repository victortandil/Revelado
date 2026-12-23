# Busca y baja más música libre para el editor de video (en GitHub Actions).
# Fuentes autorizadas por el usuario: OpenGameArt, Wikimedia Commons, ccMixter e Internet Archive.
# Solo licencias que permiten usarla en un video: CC0, dominio público, CC BY, CC BY-SA y (uso personal) CC BY-NC / BY-NC-SA. Nunca "sin derivadas" (ND).
# Cada canción se revisa con Whisper base para saber si tiene voz y en qué idioma.
import os, re, json, subprocess, io, zipfile, urllib.request, urllib.parse, unicodedata, html as H, time, traceback
OUT = 'salida/musica2'; os.makedirs(OUT, exist_ok=True)
UA = {'User-Agent': 'Mozilla/5.0 (Revelado; app personal de edicion; contacto github.com/victortandil)'}
def get(u, tries=3):
    for i in range(tries):
        try: return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=90).read()
        except Exception as e:
            if i == tries - 1: raise
            time.sleep(2 + i * 3)
def js(u): return json.loads(get(u).decode('utf-8', 'ignore'))
def slug(s): s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode(); return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:40] or 'x'
log, meta, seen = [], [], set(); T0 = time.time()
def L(*a): s = ' '.join(str(x) for x in a); log.append(s); print(s, flush=True)
def lic_ok(t):
    t = (t or '').lower()
    if 'nd' in re.findall(r'\b(nd)\b', t.replace('-', ' ')) or 'noderiv' in t or 'no deriv' in t: return False
    return any(k in t for k in ['cc0', 'public domain', 'publicdomain', 'dominio p', 'pd-', 'cc-by', 'cc by', 'attribution', '/by/', '/by-sa/', '/by-nc/', '/by-nc-sa/', 'licenses/by', 'zero'])
def lic_name(t):
    t = (t or '').lower()
    if 'cc0' in t or 'zero' in t: return 'CC0'
    if 'public' in t or 'pd-' in t or 'dominio' in t: return 'Dominio público'
    m = re.search(r'by(-nc)?(-sa)?', t.replace(' ', '-'))
    return 'CC ' + (m.group(0).upper() if m else 'BY')
COUNT = {}
def add(raw, ext, name, mood, author, lic, url, cap):
    if COUNT.get(mood, 0) >= cap or time.time() - T0 > 70 * 60: return False
    key = slug(name) + slug(author)
    if key in seen: return False
    src = f'/tmp/m_{len(meta)}{ext}'; open(src, 'wb').write(raw)
    dst = f'{OUT}/{slug(mood)}-{slug(name)}.m4a'
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-t', '180', '-af', 'loudnorm=I=-16:TP=-1.5', '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'aac', '-b:a', '128k', dst])
    if r.returncode: L('  ffmpeg falló', name); return False
    d = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst], capture_output=True, text=True).stdout.strip() or 0)
    if d < 45: os.remove(dst); L('  muy corta', name, d); return False
    seen.add(key); COUNT[mood] = COUNT.get(mood, 0) + 1
    meta.append({'f': os.path.basename(dst), 'n': name[:44], 'm': mood, 'a': author[:40], 'l': lic, 'u': url, 'd': round(min(d, 180), 1)})
    json.dump(meta, open(f'{OUT}/lista2.json', 'w'), ensure_ascii=False, indent=0)
    L('  +', mood, '|', name, '|', author, '|', lic, '|', round(d))
    return True

# ---------- OpenGameArt (CC0) ----------
def oga(keys, mood, cap, pages=1):
    for pg in range(pages):
        q = 'https://opengameart.org/art-search-advanced?' + urllib.parse.urlencode({'keys': keys, 'field_art_type_tid[]': 12, 'field_art_licenses_tid[]': 4, 'sort_by': 'count', 'sort_order': 'DESC', 'items_per_page': 24, 'page': pg})
        try: h = get(q).decode('utf-8', 'ignore')
        except Exception as e: L('OGA búsqueda', keys, e); return
        nodes = []
        for m in re.findall(r'<div class="field-item even"><a href="(/content/[^"]+)"', h) + re.findall(r'href="(/content/[^"#?]+)"', h):
            if m not in nodes and not any(x in m for x in ['/content/faq', '/content/blog']): nodes.append(m)
        for n in nodes:
            if COUNT.get(mood, 0) >= cap: return
            try:
                p = get('https://opengameart.org' + n).decode('utf-8', 'ignore')
                if 'CC0' not in p: continue
                t = re.search(r'property="dc:title"[^>]*>\s*<h2>([^<]+)', p) or re.search(r'<title>([^|<]+)', p); title = H.unescape(t.group(1)).strip() if t else n
                au = re.search(r'href="/users/[^"]+"[^>]*>([^<]+)</a>', p); author = H.unescape(au.group(1)).strip() if au else 'OpenGameArt'
                files = re.findall(r'href="(https://opengameart\.org/sites/default/files/[^"]+\.(?:ogg|mp3|wav|flac))"', p)
                files = [f for f in sorted(set(files), key=files.index) if not re.search(r'(loop|_lq|-lq|preview|sample)', f, re.I)][:1]
                for f in files:
                    if COUNT.get(mood, 0) >= cap: break
                    nm = re.sub(r'\.(ogg|mp3|wav|flac)$', '', urllib.parse.unquote(os.path.basename(f))); nm = re.sub(r'^[\d\s._-]+', '', nm).replace('_', ' ').strip() or title
                    if len(files) == 1: nm = title
                    try: add(get(f), os.path.splitext(f)[1], nm.title(), mood, author, 'CC0', 'https://opengameart.org' + n, cap)
                    except Exception as e: L('  OGA archivo', f, e)
            except Exception as e: L('OGA', n, e)

# ---------- ccMixter (cantadas, CC BY / BY-NC) ----------
def ccm(tags, mood, cap, extra=''):
    u = 'http://ccmixter.org/api/query?' + urllib.parse.urlencode({'f': 'json', 'tags': tags, 'sort': 'rank', 'limit': 40}) + extra
    try: R = js(u)
    except Exception as e: L('ccMixter', tags, e); return
    for it in R:
        if COUNT.get(mood, 0) >= cap: return
        lic = it.get('license_name', '') + ' ' + it.get('license_url', '')
        if not lic_ok(lic): continue
        fs = [f for f in it.get('files', []) if str(f.get('download_url', '')).lower().endswith('.mp3')]
        if not fs: continue
        try: add(get(fs[0]['download_url']), '.mp3', H.unescape(it.get('upload_name', 'Canción')), mood, it.get('user_real_name') or it.get('user_name', ''), lic_name(it.get('license_url', '')), it.get('file_page_url', ''), cap)
        except Exception as e: L('  ccMixter archivo', e)

# ---------- Wikimedia Commons ----------
def commons(q, mood, cap):
    u = 'https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode({'action': 'query', 'generator': 'search', 'gsrsearch': q + ' filetype:audio', 'gsrnamespace': 6, 'gsrlimit': 40, 'prop': 'imageinfo', 'iiprop': 'url|extmetadata|size', 'format': 'json'})
    try: R = js(u).get('query', {}).get('pages', {})
    except Exception as e: L('Commons', q, e); return
    for pg in sorted(R.values(), key=lambda x: x.get('index', 0)):
        if COUNT.get(mood, 0) >= cap: return
        ii = (pg.get('imageinfo') or [{}])[0]; em = ii.get('extmetadata', {})
        lic = (em.get('LicenseShortName', {}).get('value', '') + ' ' + em.get('LicenseUrl', {}).get('value', ''))
        if not lic_ok(lic) or ii.get('size', 0) > 40e6: continue
        name = re.sub(r'^File:|\.(ogg|oga|mp3|wav|flac|opus|webm)$', '', pg['title'], flags=re.I).replace('_', ' ')
        au = re.sub('<[^>]+>', '', em.get('Artist', {}).get('value', 'Wikimedia Commons')).strip()
        try: add(get(ii['url']), os.path.splitext(ii['url'])[1], name, mood, au or 'Wikimedia Commons', lic_name(lic), ii.get('descriptionurl', ''), cap)
        except Exception as e: L('  Commons archivo', e)

# ---------- Internet Archive ----------
def ia(q, mood, cap):
    u = 'https://archive.org/advancedsearch.php?' + urllib.parse.urlencode({'q': f'({q}) AND mediatype:audio AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)', 'fl[]': ['identifier', 'title', 'licenseurl', 'creator'], 'rows': 30, 'sort[]': 'downloads desc', 'output': 'json'}, doseq=True)
    try: R = js(u)['response']['docs']
    except Exception as e: L('Archive', q, e); return
    for d in R:
        if COUNT.get(mood, 0) >= cap: return
        if not lic_ok(d.get('licenseurl', '')): continue
        try:
            m = js('https://archive.org/metadata/' + d['identifier'])
            fs = [f for f in m.get('files', []) if f.get('name', '').lower().endswith('.mp3') and f.get('source') == 'original' and 1e6 < int(f.get('size', 0) or 0) < 25e6][:2]
            for f in fs:
                if COUNT.get(mood, 0) >= cap: break
                nm = re.sub(r'\.mp3$', '', f.get('title') or f['name'], flags=re.I); nm = re.sub(r'^[\d\s._-]+', '', nm).replace('_', ' ')
                cr = d.get('creator', ''); cr = cr[0] if isinstance(cr, list) else cr
                add(get(f"https://archive.org/download/{d['identifier']}/{urllib.parse.quote(f['name'])}"), '.mp3', nm, mood, cr or d['identifier'], lic_name(d.get('licenseurl', '')), 'https://archive.org/details/' + d['identifier'], cap)
        except Exception as e: L('  Archive', d.get('identifier'), e)

PLAN = [
  (commons, 'Happy Birthday to You', 'Cumpleaños', 4), (commons, 'cumpleaños feliz', 'Cumpleaños', 6), (ia, 'happy birthday song', 'Cumpleaños', 8), (ccm, 'birthday', 'Cumpleaños', 10),
  (commons, 'canción infantil', 'Infantil cantada', 6), (commons, 'nursery rhyme', 'Infantil cantada', 10), (ia, 'canciones infantiles', 'Infantil cantada', 14), (ia, 'children songs', 'Infantil cantada', 18),
  (ccm, 'female_vocals,pop', 'Cantada', 6), (ccm, 'male_vocals,pop', 'Cantada', 10), (ccm, 'vocals,happy', 'Cantada', 14),
  (ccm, 'vocals,rock', 'Rock cantado', 6), (ccm, 'male_vocals,rock', 'Rock cantado', 10),
  (ccm, 'spanish', 'En castellano', 8), (ia, 'canción creative commons español', 'En castellano', 12),
  (oga, 'rock', 'Rock', 8), (oga, 'metal', 'Rock', 12),
  (oga, 'action', 'Acción', 8), (oga, 'battle', 'Acción', 12), (oga, 'chase', 'Acción', 14),
  (oga, 'epic', 'Épica', 8), (oga, 'orchestral', 'Épica', 10),
  (oga, 'kids', 'Infantil', 5), (oga, 'cute', 'Infantil', 8),
  (oga, 'romantic', 'Romántica', 5), (oga, 'love', 'Romántica', 8),
]
for fn, q, mood, cap in PLAN:
    if time.time() - T0 > 70 * 60: L('sin tiempo, sigo con la revisión de voz'); break
    L(f'== {fn.__name__} {q} → {mood}')
    try: fn(q, mood, cap)
    except Exception as e: L('ERROR', traceback.format_exc()[-400:])

# ---------- ¿tiene voz? (Whisper base, 25 s del medio) ----------
try:
    from transformers import pipeline
    asr = pipeline('automatic-speech-recognition', model='openai/whisper-base')
    for m in meta:
        if time.time() - T0 > 100 * 60: break
        w = '/tmp/v.wav'; st = max(0, m['d'] * .35)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(st), '-t', '25', '-i', f"{OUT}/{m['f']}", '-ac', '1', '-ar', '16000', w])
        import soundfile as sf; a, sr = sf.read(w)
        r = asr({'raw': a.astype('float32'), 'sampling_rate': sr}, return_language=True, generate_kwargs={'task': 'transcribe'})
        txt = (r.get('text') or '').strip(); words = len(re.findall(r'\w{2,}', txt))
        lang = ''
        try: lang = r['chunks'][0].get('language') or ''
        except Exception: pass
        m['voz'] = words >= 6; m['idioma'] = lang; m['letra'] = txt[:80]
        L('voz?', m['f'], words, lang, txt[:60])
except Exception as e: L('whisper', traceback.format_exc()[-400:])
json.dump(meta, open(f'{OUT}/lista2.json', 'w'), ensure_ascii=False, indent=0)
L('total', len(meta), json.dumps(COUNT, ensure_ascii=False))
open(f'{OUT}/registro.txt', 'w').write('\n'.join(log))
