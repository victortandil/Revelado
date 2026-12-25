# Baja (en GitHub Actions) HTDemucs voces (StemSplitio/htdemucs-ft-vocals-onnx, MIT). Autorizado por el usuario.
# No se ejecuta el infer.py del repo: la separación por tramos es nuestra. Separa las mezclas de prueba y mide el tiempo.
import os, json, time, hashlib, subprocess, glob, numpy as np, onnx, onnxruntime as ort
from huggingface_hub import hf_hub_download
OUT = 'salida'; os.makedirs(OUT + '/voces', exist_ok=True); info = {}
p = hf_hub_download('StemSplitio/htdemucs-ft-vocals-onnx', 'htdemucs_ft_vocals.onnx')
info['size'] = os.path.getsize(p); info['sha256'] = hashlib.sha256(open(p, 'rb').read()).hexdigest()
m = onnx.load(p, load_external_data=False)
info['ops'] = sorted({(n.domain or 'ai.onnx') + ':' + n.op_type for n in m.graph.node})
info['inputs'] = [(i.name, [d.dim_value or d.dim_param for d in i.type.tensor_type.shape.dim]) for i in m.graph.input]
info['outputs'] = [(o.name, [d.dim_value or d.dim_param for d in o.type.tensor_type.shape.dim]) for o in m.graph.output]
info['ext_data'] = any(t.data_location == 1 for t in m.graph.initializer)
bad = [o for o in info['ops'] if not o.startswith(('ai.onnx:', 'com.microsoft:'))]
info['ops_raros'] = bad
if not bad:
    s = ort.InferenceSession(p, providers=['CPUExecutionProvider'])
    T = 343980; HOP = T * 3 // 4; w = np.minimum(np.arange(T) + 1, T - np.arange(T)).astype(np.float32); w = np.minimum(w / (T // 4), 1)  # tramos con 25 % de solape y fundido
    def rd(f): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-ac', '2', '-ar', '44100', '-f', 'f32le', '-'], capture_output=True).stdout, np.float32).reshape(-1, 2).T
    tim = {}
    for f in sorted(glob.glob('mezclas/*.wav')):
        x = rd(f); n = x.shape[1]; acc = np.zeros((2, n + T), np.float32); den = np.zeros(n + T, np.float32); t0 = time.time()
        for a in range(0, max(1, n - T // 4), HOP):
            seg = np.zeros((1, 2, T), np.float32); c = x[:, a:a + T]; seg[0, :, :c.shape[1]] = c
            v = s.run(None, {info['inputs'][0][0]: seg})[0][0, 3]; acc[:, a:a + T] += v * w; den[a:a + T] += w
        y = (acc[:, :n] / np.maximum(den[:n], 1e-6)).T.astype(np.float32); tim[os.path.basename(f)] = round(time.time() - t0, 1)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', '-', OUT + '/voces/' + os.path.basename(f)], input=y.tobytes())
    info['segundos'] = tim
    # para la app: el modelo partido en pedazos de 90 MB (GitHub no acepta archivos de más de 100 MB)
    b = open(p, 'rb').read()
    for i in range(0, len(b), 90 << 20): open(f'{OUT}/voces-hq.onnx.p{i // (90 << 20)}', 'wb').write(b[i:i + (90 << 20)])
json.dump(info, open(OUT + '/htdemucs.json', 'w'), indent=1); print(json.dumps(info, indent=1))
