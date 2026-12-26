# Saca del instalador los recursos pesados que casi nunca cambian (modelos de IA y música): la app los baja una sola vez.
# Deja www/packs.json con la lista y pone cada archivo en recursos/ con un nombre que incluye su huella (si el archivo cambia, cambia el nombre).
import os, sys, json, hashlib, shutil, re
W = 'app/src/main/assets/www'; OUT = 'recursos'; os.makedirs(OUT, exist_ok=True)
PACKS = [('voz-precisa', 'Subtítulos precisos', lambda p: p.startswith('ai/whisper/whisper-large-v3-turbo_timestamped/onnx/')),
         ('voz', 'Subtítulos rápidos', lambda p: p.startswith('ai/whisper/whisper-base_timestamped/onnx/') or p.startswith('ai/tjs/')),  # incluye el motor de voz (transformers.js)
         ('voces', 'Quitar la música de una canción', lambda p: p.startswith('ai/voces-hq.onnx')),
         ('ia', 'IA de fotos y video', lambda p: re.fullmatch(r'ai/[^/]+\.onnx(\.p\d+)?', p) is not None or re.fullmatch(r'ai/ort[^/]*', p) is not None),  # incluye el motor ONNX
         ('musica', 'Música libre', lambda p: p.startswith('m/') and not p.endswith('.json'))]
files = sorted(os.path.relpath(os.path.join(r, f), W) for d in ('ai', 'm') for r, _, fs in os.walk(os.path.join(W, d)) for f in fs)
man = {'tag': 'recursos', 'packs': {k: {'n': n, 'files': []} for k, n, _ in PACKS}}
for p in files:
    k = next((k for k, _, t in PACKS if t(p)), None)
    if not k: continue
    src = os.path.join(W, p); h = hashlib.sha1(open(src, 'rb').read()).hexdigest()[:10]; asset = h + '-' + re.sub(r'[^A-Za-z0-9._-]', '_', p.replace('/', '_'))
    man['packs'][k]['files'].append([p, os.path.getsize(src), asset])
    if '--mover' in sys.argv: shutil.move(src, os.path.join(OUT, asset))
json.dump(man, open(os.path.join(W, 'packs.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
for k, v in man['packs'].items(): print(k, len(v['files']), 'archivos', sum(f[1] for f in v['files']) >> 20, 'MB')
