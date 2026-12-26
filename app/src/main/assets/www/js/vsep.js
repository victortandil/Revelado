// Separa la voz de la música con IA (Open-Unmix UMX-HQ, solo voces, MIT) para escuchar mejor la letra.
// Trabaja a 44,1 kHz estéreo: espectro (4096/1024, Hann) → el modelo estima la voz → máscara sobre la mezcla → vuelta al sonido.
// Recibe {L, R} a 44100 Hz y devuelve {ok, voz} (un canal a 44100 Hz).
let ort = null;
const S = {};
async function bytes(name) { let r = null; try { r = await fetch(new URL(`../ai/${name}.onnx`, import.meta.url)); } catch (_) { } if (r && r.ok) return r.arrayBuffer(); const P = []; for (let i = 0; ; i++) { let q = null; try { q = await fetch(new URL(`../ai/${name}.onnx.p${i}`, import.meta.url)); } catch (_) { } if (!q || !q.ok) break; P.push(await q.arrayBuffer()); } if (!P.length) throw new Error('falta el modelo de voces'); return new Blob(P).arrayBuffer(); }
async function load(name = 'voces') {
  if (S[name]) return S[name];
  const o = ort ||= await import('../ai/ort.wasm.min.mjs'); o.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1; o.env.wasm.wasmPaths = new URL('../ai/', import.meta.url).href; o.env.logLevel = 'error';
  return S[name] = await o.InferenceSession.create(new Uint8Array(await bytes(name)), { executionProviders: ['wasm'], graphOptimizationLevel: name === 'voces-hq' ? 'disabled' : 'all', enableCpuMemArena: false, enableMemPattern: false });
}
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) { const a = (inv ? 2 : -2) * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1;
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < h; k++) { const p = i + k, q = p + h, xr = re[q] * cr - im[q] * ci, xi = re[q] * ci + im[q] * cr; re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const N = 4096, H = 1024, B = N / 2 + 1, win = new Float64Array(N);
for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
const step = p => postMessage({ step: 1, p });

async function separate(L, R) {
  const s = await load('voces'), n = L.length, pad = N / 2, nf = Math.floor(n / H) + 1;
  const at = (X, j) => { j -= pad; if (j < 0) j = -j; if (j >= n) j = 2 * (n - 1) - j; return j < 0 || j >= n ? 0 : X[j]; }; /* reflejo en los bordes, como el modelo */
  const SR = [new Float32Array(nf * B), new Float32Array(nf * B)], SI = [new Float32Array(nf * B), new Float32Array(nf * B)], re = new Float64Array(N), im = new Float64Array(N);
  [L, R].forEach((X, c) => { for (let f = 0; f < nf; f++) { const o = f * H; for (let i = 0; i < N; i++) { re[i] = at(X, o + i) * win[i]; im[i] = 0; } fft(re, im, false); for (let k = 0; k < B; k++) { SR[c][f * B + k] = re[k]; SI[c][f * B + k] = im[k]; } } });
  step(.1);
  // el modelo va por tramos de ~12 s, que se pisan un poco y se funden, para no cargar toda la canción de una
  const CH = 512, OV = 48, mask = [new Float32Array(nf * B), new Float32Array(nf * B)], wsum = new Float32Array(nf);
  for (let a = 0; a < nf; a += CH - OV) {
    const b = Math.min(nf, a + CH), m = b - a, inp = new Float32Array(2 * B * m);
    for (let c = 0; c < 2; c++) for (let k = 0; k < B; k++) for (let f = 0; f < m; f++) { const q = (a + f) * B + k; inp[(c * B + k) * m + f] = Math.hypot(SR[c][q], SI[c][q]); }
    const out = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', inp, [1, 2, B, m]) }))[s.outputNames[0]].data;
    for (let f = 0; f < m; f++) { const g = a + f, ww = Math.min(a > 0 ? (f + 1) / OV : 1, b < nf ? (m - f) / OV : 1, 1); wsum[g] += ww;
      for (let c = 0; c < 2; c++) for (let k = 0; k < B; k++) { const i = (c * B + k) * m + f, mix = inp[i]; mask[c][g * B + k] += ww * Math.min(1, out[i] / (mix + 1e-8)); } }
    step(.1 + .8 * b / nf); if (b === nf) break;
  }
  // vuelta al sonido: voz de los dos canales sumada en uno
  const acc = new Float64Array((nf - 1) * H + N), den = new Float64Array(acc.length);
  for (let f = 0; f < nf; f++) {
    for (let k = 0; k < B; k++) { const q = f * B + k, w = wsum[f] || 1, m0 = mask[0][q] / w, m1 = mask[1][q] / w; re[k] = (SR[0][q] * m0 + SR[1][q] * m1) * .5; im[k] = (SI[0][q] * m0 + SI[1][q] * m1) * .5; if (k && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; } }
    fft(re, im, true); const o = f * H; for (let i = 0; i < N; i++) { acc[o + i] += re[i] * win[i]; den[o + i] += win[i] * win[i]; }
  }
  const voz = new Float32Array(n); let pk = 0;
  for (let j = 0; j < n; j++) { const i = j + pad; voz[j] = den[i] > 1e-6 ? acc[i] / den[i] : 0; pk = Math.max(pk, Math.abs(voz[j])); }
  if (pk > 1e-4) { const g = .9 / pk; for (let j = 0; j < n; j++) voz[j] *= g; }
  return voz;
}
// HQ: HTDemucs (MIT), recibe el sonido tal cual en tramos de 343980 muestras y devuelve 4 pistas; la voz es la 4.ª
async function separateHQ(L, R, stereo) {
  const s = await load('voces-hq'), n = L.length, T = 343980, HOP = T * 3 / 4, Q = T / 4, acc = new Float32Array(n + T), den = new Float32Array(n + T), seg = new Float32Array(2 * T), acR = stereo ? new Float32Array(n + T) : null;
  const w = i => Math.min(1, (i + 1) / Q, (T - i) / Q);
  for (let a = 0; a < Math.max(1, n - Q); a += HOP) {
    seg.fill(0); for (let i = 0; i < T && a + i < n; i++) { seg[i] = L[a + i]; seg[T + i] = R[a + i]; }
    const o = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', seg, [1, 2, T]) }))[s.outputNames[0]].data, v0 = 3 * 2 * T;
    for (let i = 0; i < T; i++) { const ww = w(i); if (stereo) { acc[a + i] += o[v0 + i] * ww; acR[a + i] += o[v0 + T + i] * ww; } else acc[a + i] += (o[v0 + i] + o[v0 + T + i]) * .5 * ww; den[a + i] += ww; }
    step(Math.min(1, (a + HOP) / n));
  }
  if (stereo) { const vl = new Float32Array(n), vr = new Float32Array(n); for (let j = 0; j < n; j++) { const d = Math.max(den[j], 1e-6); vl[j] = acc[j] / d; vr[j] = acR[j] / d; } return { L: vl, R: vr }; } /* con su volumen real, para poder restarla de la mezcla */
  const voz = new Float32Array(n); let pk = 0; for (let j = 0; j < n; j++) { voz[j] = acc[j] / Math.max(den[j], 1e-6); pk = Math.max(pk, Math.abs(voz[j])); }
  if (pk > 1e-4) { const g = .9 / pk; for (let j = 0; j < n; j++) voz[j] *= g; } return voz;
}
onmessage = async e => { try { const voz = await (e.data.hq ? separateHQ : separate)(e.data.L, e.data.R, e.data.stereo); if (voz.L) postMessage({ ok: 1, L: voz.L, R: voz.R }, [voz.L.buffer, voz.R.buffer]); else postMessage({ ok: 1, voz }, [voz.buffer]); } catch (err) { postMessage({ ok: 0, error: String(err && err.message || err) }); } };
