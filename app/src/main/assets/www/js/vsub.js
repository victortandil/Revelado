// Trabajador de subtítulos: Whisper (OpenAI, vía Transformers.js; base = rápido, small y large-v3-turbo = más precisos) corre sin internet sobre el sonido del video.
let asr = null, cur = '';
// los modelos grandes van en pedazos (.onnx.p0, .p1…): acá se vuelven a unir al cargarlos
const F = self.fetch.bind(self);
self.fetch = async (u, o) => { const s = String(u && u.url || u); let r = null; try { r = await F(u, o); } catch (e) { if (!/\.onnx$/.test(s)) throw e; } if ((r && r.ok) || !/\.onnx$/.test(s)) return r; const P = []; for (let i = 0; ; i++) { let q = null; try { q = await F(s + '.p' + i); } catch (_) { } if (!q || !q.ok) break; P.push(await q.blob()); } if (!P.length) return r || new Response('', { status: 404 }); const b = new Blob(P); return new Response(b, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': String(b.size) } }); };
self.onmessage = async e => {
  const { audio, lang } = e.data, model = e.data.model || 'whisper-base_timestamped';
  try {
    if (!asr || cur !== model) { if (asr) { try { await asr.dispose(); } catch (_) { } asr = null; }
      const T = await import('../ai/tjs/transformers.min.js'), env = T.env;
      env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = new URL('../ai/whisper/', import.meta.url).pathname; // ruta sin http: así la librería revisa los archivos locales
      env.useBrowserCache = false; // los modelos ya están en la app: no hace falta copiarlos al caché del navegador
      env.backends.onnx.wasm.wasmPaths = new URL('../ai/tjs/', import.meta.url).href; env.backends.onnx.wasm.numThreads = 1; env.backends.onnx.wasm.proxy = false;
      self.postMessage({ step: 'Cargando el modelo de voz…' });
      asr = await T.pipeline('automatic-speech-recognition', model, { dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' }, device: 'wasm' }); cur = model;
    }
    self.postMessage({ step: 'Escuchando el video…' });
    const out = await asr(audio, { language: lang || 'spanish', task: 'transcribe', return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5 });
    self.postMessage({ ok: true, text: out.text, chunks: out.chunks || [] });
  } catch (err) { self.postMessage({ ok: false, error: String(err && err.message || err) }); }
};
