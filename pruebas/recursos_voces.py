# Baja (en GitHub Actions) el separador de voces Open-Unmix UMX-HQ (solo voces, ONNX, licencia MIT).
# Autorizado por el usuario. Se verifica el SHA-256 publicado y se revisa el grafo antes de subirlo a la rama recursos-voces.
import os, hashlib, json, onnx
from huggingface_hub import hf_hub_download
OUT = 'salida'; os.makedirs(OUT, exist_ok=True)
SHA = '3d05709ff7197bbd4a33aee759e4e82002acb491f41c94770227ab57507b6ccb'
p = hf_hub_download('edgetools/umx-hq', 'vocals.onnx')
h = hashlib.sha256(open(p, 'rb').read()).hexdigest()
info = {'sha256': h, 'ok': h == SHA, 'size': os.path.getsize(p)}
if h == SHA:
    m = onnx.load(p)
    info['ops'] = sorted({(n.domain or 'ai.onnx') + ':' + n.op_type for n in m.graph.node})
    info['inputs'] = [(i.name, [d.dim_value or d.dim_param for d in i.type.tensor_type.shape.dim]) for i in m.graph.input]
    info['outputs'] = [(o.name, [d.dim_value or d.dim_param for d in o.type.tensor_type.shape.dim]) for o in m.graph.output]
    info['opset'] = [(o.domain, o.version) for o in m.opset_import]
    import shutil; shutil.copy(p, OUT + '/voces.onnx')
    try: info['card'] = open(hf_hub_download('edgetools/umx-hq', 'README.md')).read()[:6000]
    except Exception as e: info['card'] = str(e)
json.dump(info, open(OUT + '/voces.json', 'w'), indent=1)
print(json.dumps({k: v for k, v in info.items() if k != 'card'}, indent=1))
