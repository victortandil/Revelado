// Cielo nuevo: encuentra el cielo con la profundidad (lo más lejano y pegado al borde de arriba) y el color,
// y dibuja un cielo de reemplazo hecho por código (degradé, nubes, sol, estrellas).
import { guided } from './vision.js';

// px: RGBA w×h; d: profundidad dw×dh (relieve: no se sabe de antemano si más es lejos o cerca)
export function skyMask(px, w, h, d, dw, dh) {
  const n = w * h, F = new Float32Array(n);
  let top = 0, bot = 0, ct = 0, cb = 0; for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) { const v = d[y * dw + x]; if (y < dh * .12) { top += v; ct++; } else if (y > dh * .88) { bot += v; cb++; } }
  const far = top / ct < bot / cb ? -1 : 1, srt = Float32Array.from(d, v => v * -far).sort(), lo = srt[Math.floor(srt.length * .01)], hi = srt[Math.floor(srt.length * .99)]; /* far=-1: valores chicos son lejos; se ignoran los extremos */
  const rng = Math.max(1e-6, hi - lo);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const sx = Math.min(dw - 1, x * dw / w | 0), sy = Math.min(dh - 1, y * dh / h | 0); F[y * w + x] = Math.min(1, Math.max(0, 1 - (d[sy * dw + sx] * -far - lo) / rng)); } /* 1 = lo más lejano */
  const L = new Float32Array(n), skyish = new Uint8Array(n); for (let i = 0; i < n; i++) { const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2]; L[i] = r * .3 + g * .59 + b * .11; skyish[i] = (b >= r - 12 && L[i] > 60) || L[i] > 175 ? 1 : 0; }
  const grad = i => { const x = i % w, y = i / w | 0; if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return 0; return Math.abs(L[i + 1] - L[i - 1]) + Math.abs(L[i + w] - L[i - w]); };
  // semillas: franja de arriba, lejana y con color de cielo
  const M = new Uint8Array(n), q = []; let sr = 0, sg = 0, sb = 0, ns = 0;
  for (let y = 0; y < Math.max(2, h * .08); y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (F[i] > .75 && skyish[i] && grad(i) < 40) { M[i] = 1; q.push(i); sr += px[i * 4]; sg += px[i * 4 + 1]; sb += px[i * 4 + 2]; ns++; } }
  if (ns < w * .15) return null; sr /= ns; sg /= ns; sb /= ns;
  // crece por vecinos lejanos, parejos y de color parecido (el color de referencia es el del vecino, así sigue degradés)
  while (q.length) { const i = q.pop(), x = i % w, y = i / w | 0; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) { if (j < 0 || M[j]) continue; const dc = Math.abs(px[j * 4] - px[i * 4]) + Math.abs(px[j * 4 + 1] - px[i * 4 + 1]) + Math.abs(px[j * 4 + 2] - px[i * 4 + 2]); if (F[j] > .62 && dc < 30 && grad(j) < 60 && (skyish[j] || F[j] > .9)) { M[j] = 1; q.push(j); } } }
  // huecos entre ramas y cables: lejos y de color de cielo, aunque no estén conectados por una línea de píxeles
  const m = new Float32Array(n); let cnt = 0; for (let i = 0; i < n; i++) { const dc = Math.abs(px[i * 4] - sr) + Math.abs(px[i * 4 + 1] - sg) + Math.abs(px[i * 4 + 2] - sb); m[i] = M[i] || (F[i] > .85 && skyish[i] && dc < 70 && (i / w | 0) < h * .75) ? 1 : 0; cnt += m[i]; }
  if (cnt < n * .03) return null;
  const r = Math.max(2, Math.round(Math.max(w, h) / 160)); const g = guided(px, m, w, h, r, 1e-3); /* el borde se pega a los bordes reales de la foto */
  let horizon = 0; for (let y = h - 1; y >= 0; y--) { let s = 0; for (let x = 0; x < w; x++) s += g[y * w + x]; if (s > w * .25) { horizon = (y + 1) / h; break; } }
  // color que tenía el cielo, fila por fila (para sacarlo del borde de pelos y ramas y que no quede un halo)
  const old = new Uint8Array(n * 4); let last = [sr, sg, sb];
  for (let y = 0; y < h; y++) { let R = 0, G = 0, B = 0, W = 0; for (let x = 0; x < w; x++) { const i = y * w + x, k = g[i] > .9 ? 1 : 0; R += px[i * 4] * k; G += px[i * 4 + 1] * k; B += px[i * 4 + 2] * k; W += k; } if (W > 8) last = [R / W * .5 + last[0] * .5, G / W * .5 + last[1] * .5, B / W * .5 + last[2] * .5]; for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; old[o] = last[0]; old[o + 1] = last[1]; old[o + 2] = last[2]; old[o + 3] = 255; } }
  return { m: g, old, horizon: Math.max(.15, horizon), color: [sr, sg, sb] };
}

const hash = (x, y, s) => { let t = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041); t = Math.imul(t ^ (t >>> 13), 1274126177); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, s) { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy); const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
const fbm = (x, y, s, o = 5) => { let t = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { t += a * noise(x * f, y * f, s + i * 17); f *= 2.03; a *= .5; } return t; };
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hex = s => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

export const SKIES = {
  azul: { n: 'Celeste con nubes', top: '#2a63c9', mid: '#5f9be6', hor: '#cfe3f7', cl: '#ffffff', cov: .45, sh: '#9fb3cc' },
  atardecer: { n: 'Atardecer', top: '#28306e', mid: '#d0577a', hor: '#ffc46b', cl: '#ffb394', cov: .4, sh: '#7a4a6a', sun: [.62, .92, '#fff1c4'] },
  dorado: { n: 'Hora dorada', top: '#4f86c9', mid: '#f0b77a', hor: '#ffe2a8', cl: '#fff3dc', cov: .3, sh: '#c69c7a', sun: [.3, .9, '#fff8e0'] },
  noche: { n: 'Noche estrellada', top: '#03081a', mid: '#0b1638', hor: '#22396b', cl: '#3a4a72', cov: .12, sh: '#0a1020', stars: 1, moon: [.75, .25] },
  tormenta: { n: 'Tormenta', top: '#3a4049', mid: '#5c636e', hor: '#8b929b', cl: '#c9cdd2', cov: .8, sh: '#2c3138' },
  rosa: { n: 'Pastel', top: '#8fb6ea', mid: '#e7b7d6', hor: '#ffe0e6', cl: '#ffffff', cov: .35, sh: '#d2a6c0' },
};

// cielo de w×h; el horizonte (0..1 del alto) es donde termina el cielo en la foto. seed cambia las nubes
export function makeSky(kind, w, h, horizon, seed = 1) {
  const S = SKIES[kind] || SKIES.azul, top = hex(S.top), mid = hex(S.mid), hor = hex(S.hor), cl = hex(S.cl), sh = hex(S.sh), out = new Uint8ClampedArray(w * h * 4), H0 = Math.max(.1, horizon) * h, sc = 3.2 / Math.max(w, H0);
  const sun = S.sun && { x: S.sun[0] * w, y: S.sun[1] * H0, c: hex(S.sun[2]) }, moon = S.moon && { x: S.moon[0] * w, y: S.moon[1] * H0, r: Math.max(w, h) * .03 };
  // las nubes se calculan a un cuarto del tamaño y se agrandan (rápido y suave)
  const cw = Math.ceil(w / 4) + 1, ch = Math.ceil(h / 4) + 1, C = new Float32Array(cw * ch), Sh = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const X = x * 4 * sc, Y = y * 4 * sc * 2.2; const v = fbm(X, Y, seed), cv = Math.max(0, Math.min(1, (v - (1 - S.cov) * .72) * 3.2)); const ny = Math.min(1, y * 4 / H0); C[y * cw + x] = cv * (.35 + .65 * ny * (1 - ny) * 4 * .9 + .1); Sh[y * cw + x] = Math.max(0, Math.min(1, (fbm(X + .08, Y + .14, seed) - v) * 6 + .5)); }
  const samp = (A, x, y) => { const fx = x / 4, fy = y / 4, xi = Math.min(cw - 2, fx | 0), yi = Math.min(ch - 2, fy | 0), u = fx - xi, v = fy - yi, i = yi * cw + xi; return A[i] * (1 - u) * (1 - v) + A[i + 1] * u * (1 - v) + A[i + cw] * (1 - u) * v + A[i + cw + 1] * u * v; };
  for (let y = 0; y < h; y++) { const t = Math.min(1, y / H0), base = t < .55 ? mixc(top, mid, t / .55) : mixc(mid, hor, (t - .55) / .45);
    for (let x = 0; x < w; x++) { let c = base; if (sun) { const dd = Math.hypot(x - sun.x, (y - sun.y) * 1.2) / Math.max(w, h); c = mixc(c, sun.c, Math.min(1, Math.exp(-dd * 9) * .85 + (dd < .022 ? 1 : 0))); }
      if (moon) { const dd = Math.hypot(x - moon.x, y - moon.y); if (dd < moon.r) c = mixc([236, 238, 226], [200, 204, 196], noise(x / moon.r * 3, y / moon.r * 3, 9) * .6); else c = mixc(c, [120, 140, 190], Math.exp(-(dd - moon.r) / (moon.r * 2.5)) * .35); }
      if (S.stars && y < H0 * .95) { const hs = hash(x, y, seed + 3); if (hs > .9985) c = mixc(c, [255, 255, 245], .5 + hash(x, y, 5) * .5); }
      const a = samp(C, x, y); if (a > .001) { const s2 = samp(Sh, x, y), lit = mixc(sh, cl, s2), cc = sun ? mixc(lit, sun.c, Math.exp(-Math.hypot(x - sun.x, y - sun.y) / Math.max(w, h) * 4) * .5) : lit; c = mixc(c, cc, Math.min(1, a)); }
      const o = (y * w + x) * 4; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255; } }
  return { px: out, tint: hor.map(v => v / 255), avg: mixc(mid, hor, .5) };
}
