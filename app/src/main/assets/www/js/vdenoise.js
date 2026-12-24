// Quitar ruido de fondo (viento, motor, zumbido) de la voz: compuerta espectral.
// Se mide el ruido en los momentos más silenciosos de cada frecuencia y se baja lo que no supera ese piso.
function fft(re, im, inv) { // FFT compleja en el lugar, tamaño potencia de 2
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (inv ? 2 : -2) * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1;
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < h; k++) { const p = i + k, q = p + h, xr = re[q] * cr - im[q] * ci, xi = re[q] * ci + im[q] * cr; re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

// x: un canal; s: fuerza 0..1. Devuelve un canal nuevo del mismo largo.
export function denoise1(x, s = .7) {
  const N = 1024, H = 256, B = N / 2 + 1, nf = Math.max(1, Math.ceil((x.length + N) / H)), win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
  const mag = new Float32Array(nf * B), RE = new Float32Array(nf * B), IM = new Float32Array(nf * B), re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < nf; f++) { const o = f * H - N; for (let i = 0; i < N; i++) { const j = o + i; re[i] = j >= 0 && j < x.length ? x[j] * win[i] : 0; im[i] = 0; } fft(re, im, false); for (let k = 0; k < B; k++) { const q = f * B + k; RE[q] = re[k]; IM[q] = im[k]; mag[q] = Math.hypot(re[k], im[k]); } }
  // piso de ruido por frecuencia: promedio de los cuadros más silenciosos (10 %)
  const en = new Float32Array(nf); for (let f = 0; f < nf; f++) { let e = 0; for (let k = 2; k < B; k++) e += mag[f * B + k]; en[f] = e; }
  const ord = [...en.keys()].sort((a, b) => en[a] - en[b]), m = Math.max(3, Math.round(nf * .1)), noise = new Float32Array(B);
  for (let r = 0; r < m && r < nf; r++) { const f = ord[r]; for (let k = 0; k < B; k++) noise[k] += mag[f * B + k] / m; }
  const over = 1 + 2 * s, floor = Math.max(.04, .35 - .3 * s), g = new Float32Array(B), prev = new Float32Array(B).fill(1);
  const out = new Float32Array(x.length), acc = new Float32Array(nf * H + N);
  for (let f = 0; f < nf; f++) {
    for (let k = 0; k < B; k++) { const q = f * B + k, mg = mag[q] + 1e-9; let v = 1 - over * noise[k] / mg; v = Math.max(floor, Math.min(1, v)); g[k] = v; }
    for (let k = 1; k < B - 1; k++) g[k] = (g[k - 1] + 2 * g[k] + g[k + 1]) / 4; // suaviza entre frecuencias (menos "agüita")
    for (let k = 0; k < B; k++) { const v = g[k] > prev[k] ? g[k] : prev[k] * .7 + g[k] * .3; prev[k] = v; g[k] = v; } // baja despacio: evita cortes bruscos
    for (let k = 0; k < B; k++) { const q = f * B + k; re[k] = RE[q] * g[k]; im[k] = IM[q] * g[k]; if (k && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; } }
    fft(re, im, true); const o = f * H; for (let i = 0; i < N; i++) acc[o + i] += re[i] * win[i];
  }
  for (let j = 0; j < x.length; j++) out[j] = acc[j + N] / 1.5; // Hann² con salto N/4 suma 1,5
  return out;
}

export function denoise(ch, s) { return ch.map(c => denoise1(c, s)); }
