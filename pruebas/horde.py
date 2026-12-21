# Diagnóstico de AI Horde desde GitHub Actions (el entorno de desarrollo no llega a aihorde.net)
import json, time, base64, io, urllib.request, sys
from PIL import Image
API = 'https://aihorde.net/api/v2/'; H = {'apikey': '0000000000', 'Client-Agent': 'Revelado:prueba:github.com/victortandil', 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Revelado'}
OUT = []
def log(*a): s = ' '.join(str(x) for x in a); print(s, flush=True); OUT.append(s)
def req(method, path, body=None):
    r = urllib.request.Request(API + path, data=json.dumps(body).encode() if body is not None else None, headers=H, method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as x: c, t = x.status, x.read()
    except urllib.error.HTTPError as e: c, t = e.code, e.read()
    try: return c, json.loads(t or b'{}')
    except Exception: log('respuesta rara', method, path, c, t[:200]); return c, {}
im = Image.open('pruebas/foto.jpg').convert('RGB'); im.thumbnail((512, 512)); w, h = (im.width // 64) * 64, (im.height // 64) * 64; im = im.resize((w, h))
b = io.BytesIO(); im.save(b, 'WEBP', quality=90); SRC = base64.b64encode(b.getvalue()).decode()
rgba = im.convert('RGBA'); px = rgba.load()
for y in range(h // 3, 2 * h // 3):
    for x in range(w // 3, 2 * w // 3): px[x, y] = (0, 0, 0, 0)
b = io.BytesIO(); rgba.save(b, 'WEBP', lossless=True); SRCA = base64.b64encode(b.getvalue()).decode()
st, M = req('GET', 'status/models?type=image'); M = M if isinstance(M, list) else []; inp = sorted([m for m in M if 'inpaint' in m['name'].lower() and m['count'] > 0], key=lambda m: -m['count'])
log('modelos de relleno', [(m['name'], m['count']) for m in inp[:5]])
st, U = req('GET', 'find_user'); log('usuario anónimo', st, {k: U.get(k) for k in ('username', 'kudos', 'trusted')} if isinstance(U, dict) else U)
base = lambda **p: {'sampler_name': 'k_euler_a', 'karras': True, 'cfg_scale': 7, 'steps': 20, 'width': w, 'height': h, 'n': 1, **p}
V = {
 'img2img': dict(prompt='high quality photo', params=base(denoising_strength=.3), source_image=SRC, source_processing='img2img'),
 'img2img+caras': dict(prompt='high quality photo', params=base(denoising_strength=.05, post_processing=['CodeFormers'], facefixer_strength=1), source_image=SRC, source_processing='img2img'),
 'img2img+caras GFPGAN': dict(prompt='high quality photo', params=base(denoising_strength=.05, post_processing=['GFPGAN'], facefixer_strength=1), source_image=SRC, source_processing='img2img'),
 'img2img+ampliar': dict(prompt='high quality photo', params=base(denoising_strength=.05, post_processing=['RealESRGAN_x4plus']), source_image=SRC, source_processing='img2img'),
 'texto+caras': dict(prompt='portrait photo of a man', params=base(post_processing=['CodeFormers'])),
 'relleno': dict(prompt='brick wall, seamless, photorealistic', params=base(denoising_strength=1, steps=25), source_image=SRCA, source_processing='inpainting', models=[inp[0]['name']] if inp else []),
}
ok = {}
for k, v in V.items():
    body = {'r2': False, 'nsfw': False, 'censor_nsfw': False, 'trusted_workers': False, 'slow_workers': True, **v}
    st, j = req('POST', 'generate/async', body)
    if st not in (200, 202): log(k, 'RECHAZADO', st, j); continue
    time.sleep(4); s2, c = req('GET', 'generate/check/' + j['id']); log(k, 'id', j['id'], 'posible', c.get('is_possible'), 'fila', c.get('queue_position'), 'espera', c.get('wait_time'), 'kudos', j.get('kudos'), j.get('warnings') or '')
    ok[k] = j['id']
t0 = time.time(); pend = dict(ok)
while pend and time.time() - t0 < 600:
    time.sleep(10)
    for k, i in list(pend.items()):
        s2, c = req('GET', 'generate/check/' + i)
        if c.get('done') or c.get('faulted') or c.get('is_possible') is False:
            s3, r = req('GET', 'generate/status/' + i); g = (r.get('generations') or [{}])[0]; img = g.get('img') or ''
            size = None
            if img and not img.startswith('http'): size = Image.open(io.BytesIO(base64.b64decode(img))).size
            log(k, 'terminó en', round(time.time() - t0), 's', 'falló' if c.get('faulted') else '', 'imposible' if c.get('is_possible') is False else '', 'tamaño', size, 'censurada', g.get('censored'), 'modelo', g.get('model'), 'meta', g.get('gen_metadata'))
            del pend[k]
for k, i in pend.items(): log(k, 'sin terminar a los 10 min'); req('DELETE', 'generate/status/' + i)
open('horde.txt', 'w').write('\n'.join(OUT))
