# Segunda búsqueda de música: canciones CANTADAS, sobre todo en castellano.
# Fuentes autorizadas por el usuario: Internet Archive, ccMixter, Wikimedia Commons, OpenGameArt.
# Usa las funciones de musica2.py y después deja solo las que Whisper reconoce con voz (y dice en qué idioma).
import os, re, json, time, subprocess, traceback, urllib.parse
exec(open('pruebas/musica2.py').read().split('\nPLAN = [')[0].replace("OUT = 'salida/musica2'", "OUT = 'salida/musica3'"))

# 1) Joaquín Díaz: canciones infantiles tradicionales (ítem marcado como dominio público en Internet Archive)
JD = ['Un Soldado', 'Chata', 'Pájara Pinta', 'señor don gato', 'Que llueva', 'Quisiera ser', 'Abuelo', 'Anton Pirulero', 'Debajo de un Bot', 'Alfonso XII', 'Yo me quer', 'El borrego', 'Me Caso', 'Durme Durme', 'A mi niño', 'Calle del Turco', 'Tarde Fresquita', 'Cena de la Novia', 'Estaba una Pastora', 'Papá si me deja']
def joaquin(cap):
    m = js('https://archive.org/metadata/CancionesInfantiles-joaquinDiaz')
    for f in m.get('files', []):
        if not f.get('name', '').lower().endswith('.mp3') or f.get('source') != 'original': continue
        t = f.get('title') or f['name']
        if not any(k.lower() in t.lower() for k in JD): continue
        nm = re.sub(r'\s*-\s*Canciones y Cuentos.*$', '', t).strip()
        try: add(get('https://archive.org/download/CancionesInfantiles-joaquinDiaz/' + urllib.parse.quote(f['name'])), '.mp3', nm, 'Infantil cantada', 'Joaquín Díaz', 'Dominio público', 'https://archive.org/details/CancionesInfantiles-joaquinDiaz', cap)
        except Exception as e: L('  JD', e)

# 2) ccMixter por https y con búsqueda de texto
def ccm2(q, mood, cap, tags=''):
    for base in ['https://ccmixter.org/api/query?', 'http://ccmixter.org/api/query?']:
        u = base + urllib.parse.urlencode({k: v for k, v in {'f': 'json', 'search': q, 'tags': tags, 'sort': 'rank', 'limit': 40, 'search_type': 'any'}.items() if v})
        try: raw = get(u).decode('utf-8', 'ignore')
        except Exception as e: L('ccMixter', base, e); continue
        if not raw.lstrip().startswith('['): L('ccMixter no devolvió lista:', raw[:120].replace('\n', ' ')); continue
        for it in json.loads(raw):
            if COUNT.get(mood, 0) >= cap: return
            lic = it.get('license_name', '') + ' ' + it.get('license_url', '')
            if not lic_ok(lic): continue
            fs = [f for f in it.get('files', []) if str(f.get('download_url', '')).lower().endswith('.mp3')]
            if not fs: continue
            try: add(get(fs[0]['download_url']), '.mp3', H.unescape(it.get('upload_name', 'Canción')), mood, it.get('user_real_name') or it.get('user_name', ''), lic_name(it.get('license_url', '')), it.get('file_page_url', ''), cap)
            except Exception as e: L('  ccMixter archivo', e)
        return

PLAN = [
  (lambda q, m, c: joaquin(c), '', 'Infantil cantada', 22),
  (ia, 'feliz cumpleaños canción', 'Cumpleaños', 4), (ia, '"cumpleaños feliz"', 'Cumpleaños', 6), (commons, 'Happy birthday song sung', 'Cumpleaños', 8),
  (ia, 'collection:netlabels AND (language:spa OR language:Spanish OR language:es)', 'En castellano', 10),
  (ia, '(rock argentino OR "rock en español" OR "rock en castellano") AND collection:netlabels', 'Rock en castellano', 10),
  (ia, '(cumbia OR reggaeton OR "pop latino") AND collection:netlabels', 'Latina', 10),
  (ia, '(canción OR canciones) AND (creative commons) AND (cantautor OR folk)', 'En castellano', 18),
  (ccm2, 'spanish', 'En castellano', 24, ''), (ccm2, 'español', 'En castellano', 28, ''),
  (ccm2, '', 'Cantada', 8, 'female_vocals'), (ccm2, '', 'Cantada', 14, 'male_vocals'), (ccm2, 'rock', 'Rock cantado', 8, 'vocals'),
  (ccm2, 'happy', 'Cantada', 18, 'vocals'),
]
for fn, q, mood, cap, *rest in PLAN:
    if time.time() - T0 > 65 * 60: L('sin tiempo'); break
    L(f'== {q} → {mood}')
    try: fn(q, mood, cap, *rest)
    except Exception as e: L('ERROR', traceback.format_exc()[-400:])

# 3) ¿tiene voz y en qué idioma? Se analizan 3 tramos y se cuentan palabras distintas
try:
    from transformers import pipeline
    import soundfile as sf
    asr = pipeline('automatic-speech-recognition', model='openai/whisper-base')
    for m in meta:
        if time.time() - T0 > 105 * 60: break
        words, langs, txts = set(), [], []
        for fr in (.25, .5, .7):
            w = '/tmp/v.wav'; subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(m['d'] * fr), '-t', '20', '-i', f"{OUT}/{m['f']}", '-ac', '1', '-ar', '16000', w])
            a, sr = sf.read(w)
            r = asr({'raw': a.astype('float32'), 'sampling_rate': sr}, return_language=True, generate_kwargs={'task': 'transcribe'})
            t = (r.get('text') or '').strip(); txts.append(t[:50]); words |= set(x.lower() for x in re.findall(r'[^\W\d_]{3,}', t))
            try: langs.append(r['chunks'][0].get('language') or '')
            except Exception: pass
        m['voz'] = len(words) >= 10; m['idioma'] = max(set(langs), key=langs.count) if langs else ''; m['letra'] = ' | '.join(txts)
        L('voz?', m['f'], len(words), m['idioma'], m['letra'][:120])
except Exception as e: L('whisper', traceback.format_exc()[-400:])
json.dump(meta, open(f'{OUT}/lista3.json', 'w'), ensure_ascii=False, indent=0)
L('total', len(meta), json.dumps(COUNT, ensure_ascii=False))
open(f'{OUT}/registro.txt', 'w').write('\n'.join(log))
