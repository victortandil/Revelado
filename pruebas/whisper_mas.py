# Baja (en GitHub Actions) Whisper small y large-v3-turbo en ONNX (onnx-community, Hugging Face). Autorizado por el usuario.
# Se parten en pedazos de 90 MB porque GitHub no acepta archivos de más de 100 MB.
import os, json, hashlib, shutil
from huggingface_hub import snapshot_download
OUT = 'salida'; os.makedirs(OUT, exist_ok=True); info = {}
for repo in ['onnx-community/whisper-small_timestamped', 'onnx-community/whisper-large-v3-turbo_timestamped']:
    name = repo.split('/')[1]
    d = snapshot_download(repo, allow_patterns=['*.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'], local_dir='/tmp/' + name)
    for root, _, files in os.walk(d):
        if '.cache' in root: continue
        for f in files:
            p = os.path.join(root, f); rel = os.path.relpath(p, d); dst = os.path.join(OUT, name, rel); os.makedirs(os.path.dirname(dst), exist_ok=True); sz = os.path.getsize(p)
            info[name + '/' + rel] = {'size': sz, 'sha256': hashlib.sha256(open(p, 'rb').read()).hexdigest()}
            if sz < 90 << 20: shutil.copy(p, dst)
            else:
                with open(p, 'rb') as fh:
                    i = 0
                    while True:
                        b = fh.read(90 << 20)
                        if not b: break
                        open(f'{dst}.p{i}', 'wb').write(b); i += 1
json.dump(info, open(OUT + '/whisper_mas.json', 'w'), indent=1); print(json.dumps(info, indent=1))
