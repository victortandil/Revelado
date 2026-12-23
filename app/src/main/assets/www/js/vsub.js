// Trabajador de subtítulos: Whisper base (OpenAI, vía Transformers.js) corre sin internet sobre el sonido del video.
let asr = null;
self.onmessage = async e => {
  const { audio, lang } = e.data;
  try {
    if (!asr) {
      const T = await import('../ai/tjs/transformers.min.js'), env = T.env;
      env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = new URL('../ai/whisper/', import.meta.url).pathname; // ruta sin http: así la librería revisa los archivos locales env.useBrowserCache = false;
      env.backends.onnx.wasm.wasmPaths = new URL('../ai/tjs/', import.meta.url).href; env.backends.onnx.wasm.numThreads = 1; env.backends.onnx.wasm.proxy = false;
      self.postMessage({ step: 'Cargando el modelo de voz…' });
      asr = await T.pipeline('automatic-speech-recognition', 'whisper-base_timestamped', { dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' }, device: 'wasm' });
    }
    self.postMessage({ step: 'Escuchando el video…' });
    const out = await asr(audio, { language: lang || 'spanish', task: 'transcribe', return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5 });
    self.postMessage({ ok: true, text: out.text, chunks: out.chunks || [] });
  } catch (err) { self.postMessage({ ok: false, error: String(err && err.message || err) }); }
};
