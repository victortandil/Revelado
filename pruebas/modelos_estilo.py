# Baja y convierte modelos de estilo a ONNX. Corre en GitHub Actions, con autorización del dueño del proyecto
import os, sys, subprocess, urllib.request, traceback, shutil
import numpy as np, torch, onnxruntime as ort
from PIL import Image
from huggingface_hub import list_repo_files, hf_hub_download
OUT = 'salida'; os.makedirs(OUT, exist_ok=True); LOG = []
def log(*a): s = ' '.join(map(str, a)); print(s, flush=True); LOG.append(s)
def get(url, path):
    r = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}); open(path, 'wb').write(urllib.request.urlopen(r, timeout=300).read()); return path
foto = Image.open('pruebas/foto.jpg').convert('RGB'); foto.thumbnail((512, 512))
def prueba(nombre, path, prep, post):
    s = ort.InferenceSession(path); x = prep(foto); y = s.run(None, {s.get_inputs()[0].name: x})[0]; post(y).save(f'{OUT}/{nombre}.jpg', quality=88)
    log(nombre, 'ok', os.path.getsize(path), [i.shape for i in s.get_inputs()], [o.shape for o in s.get_outputs()])
def nchw(m):
    def f(im):
        w, h = im.size; im = im.resize((w // 8 * 8, h // 8 * 8)); a = np.asarray(im, np.float32) / 255.
        if m == 2: a = a * 2 - 1
        return a.transpose(2, 0, 1)[None]
    return f
def toimg(m):
    def f(y):
        y = y[0]; y = y if y.shape[0] in (1, 3) else y.transpose(2, 0, 1)
        if m == 2: y = (y + 1) / 2
        if m == 255: y = y / 255.
        if y.shape[0] == 1: y = np.repeat(y, 3, 0)
        return Image.fromarray((y.transpose(1, 2, 0).clip(0, 1) * 255).astype(np.uint8))
    return f
def export(net, path):
    net.eval(); torch.onnx.export(net, torch.randn(1, 3, 256, 256), path, input_names=['entrada'], output_names=['salida'], dynamic_axes={'entrada': {2: 'h', 3: 'w'}, 'salida': {2: 'h', 3: 'w'}}, opset_version=17, dynamo=False)

# 1) Fast neural style (zoológico ONNX)
for n in ['mosaic-9', 'candy-9', 'udnie-9', 'rain-princess-9', 'pointilism-9']:
    try: p = get(f'https://media.githubusercontent.com/media/onnx/models/main/validated/vision/style_transfer/fast_neural_style/model/{n}.onnx', f'{OUT}/fns_{n}.onnx'); prueba('fns_' + n, p, lambda im: np.asarray(im.resize((224, 224)), np.float32).transpose(2, 0, 1)[None], toimg(255))
    except Exception as e: log('fns', n, 'falló', str(e)[:200])

# 2) Informative Drawings (Caroline Chan, MIT): dibujo de líneas
try:
    subprocess.run(['git', 'clone', '-q', '--depth', '1', 'https://github.com/carolineec/informative-drawings', 'idr'], check=True); sys.path.insert(0, 'idr'); import model as idm
    fl = list_repo_files('carolineec/informativedrawings', repo_type='space'); log('informativedrawings', [f for f in fl if f.endswith(('.pth', '.pt', '.onnx'))])
    for f in [f for f in fl if f.endswith('.pth')]:
        try:
            p0 = hf_hub_download('carolineec/informativedrawings', f, repo_type='space'); net = idm.Generator(3, 1, 3); net.load_state_dict(torch.load(p0, map_location='cpu', weights_only=True))
            n = 'idr_' + f.replace('/', '_')[:-4]; p = f'{OUT}/{n}.onnx'; export(net, p); prueba(n, p, nchw(1), toimg(1))
        except Exception as e: log('idr', f, 'falló', str(e)[:300])
except Exception as e: log('idr falló', traceback.format_exc()[-500:])

# 3) AnimeGANv3: archivos ONNX que su autor publica en Hugging Face (uso no comercial)
for rid, t in [('TachibanaYoshino/AnimeGANv3', 'space'), ('TachibanaYoshino/AnimeGANv3_Portrait', 'space'), ('public-data/AnimeGANv3-portrait-sketch', 'model')]:
    try:
        fl = list_repo_files(rid, repo_type=t); on = [f for f in fl if f.endswith('.onnx')]; log(rid, on)
        for f in on:
            n = 'ag3_' + os.path.basename(f)[:-5]; p = f'{OUT}/{n}.onnx'
            try: shutil.copy(hf_hub_download(rid, f, repo_type=t), p)
            except Exception as e: log(n, 'no bajó', str(e)[:200]); continue
            try:
                s = ort.InferenceSession(p); nhwc = s.get_inputs()[0].shape[-1] == 3
                prueba(n, p, (lambda im: (np.asarray(im.resize((im.size[0] // 8 * 8, im.size[1] // 8 * 8)), np.float32) / 127.5 - 1)[None]) if nhwc else nchw(2), toimg(2))
            except Exception as e: log(n, 'no corrió', str(e)[:200])
    except Exception as e: log(rid, 'falló', str(e)[:300])
open(f'{OUT}/informe.txt', 'w').write('\n'.join(LOG))
