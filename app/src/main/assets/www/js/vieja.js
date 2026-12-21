// Fotos viejas: encuentra rayas y polvo por su forma, y los rellena con lo que tienen alrededor.
const ext = (s, w, h, r, f) => { const t = new Float32Array(w * h), o = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = s[y * w + x]; for (let k = Math.max(0, x - r), e = Math.min(w - 1, x + r); k <= e; k++) v = f(v, s[y * w + k]); t[y * w + x] = v; } for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { let v = t[y * w + x]; for (let k = Math.max(0, y - r), e = Math.min(h - 1, y + r); k <= e; k++) v = f(v, t[k * w + x]); o[y * w + x] = v; } return o; };
export function scratches(px, w, h, sens, faces = []) { // sens 0..1 → máscara 0/1
  const n = w * h, big = Math.max(w, h), L = new Float32Array(n), out = new Uint8Array(n); if (sens <= 0) return out; for (let i = 0; i < n; i++) L[i] = px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11;
  const r = Math.max(2, Math.round(big * .004)), op = ext(ext(L, w, h, r, Math.min), w, h, r, Math.max), cl = ext(ext(L, w, h, r, Math.max), w, h, r, Math.min), T = new Float32Array(n), hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) { const a = L[i] - op[i], b = cl[i] - L[i]; T[i] = a > b ? a : -b; hist[Math.min(255, Math.abs(T[i])) | 0]++; }
  let c = 0, md = 0; while (md < 255 && (c += hist[md]) < n * .5) md++; const th = Math.max(58 - sens * 46, md * (5.5 - sens * 3)), lab = new Uint8Array(n), st = new Int32Array(n);
  for (let i0 = 0; i0 < n; i0++) {
    if (lab[i0] || Math.abs(T[i0]) < th * .6) continue; const sg = Math.sign(T[i0]); let s = 0, m = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0; const P = []; st[s++] = i0; lab[i0] = 1;
    while (s) { const i = st[--s], x = i % w, y = i / w | 0; P.push(i); m++; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (!lab[j] && T[j] * sg > th * .4) { lab[j] = 1; st[s++] = j; } } }
    const mx = sx / m, my = sy / m, a = xx / m - mx * mx + .08, b = yy / m - my * my + .08, k = xy / m - mx * my, q = Math.sqrt((a - b) ** 2 / 4 + k * k), l1 = Math.sqrt(12 * ((a + b) / 2 + q)), l2 = Math.sqrt(12 * Math.max(.05, (a + b) / 2 - q));
    const pk = P.reduce((q, i) => Math.max(q, Math.abs(T[i])), 0); let keep = pk >= th && l1 > big * (.095 - sens * .06) && l1 / l2 > 10 - sens * 4;
    if (keep) { // una raya tiene lo mismo a los dos lados; el borde de un objeto, no
      const an = .5 * Math.atan2(2 * k, a - b), nx = -Math.sin(an), ny = Math.cos(an), of = r + l2 * .5 + 1.5; let u = 0, z = 0, t = 0; for (let i = 0; i < P.length; i += 3) { const x = P[i] % w, y = P[i] / w | 0, X = Math.round(x + nx * of), Y = Math.round(y + ny * of), X2 = Math.round(x - nx * of), Y2 = Math.round(y - ny * of); if (X < 0 || Y < 0 || X2 < 0 || Y2 < 0 || X >= w || Y >= h || X2 >= w || Y2 >= h) continue; u += L[Y * w + X] - L[Y2 * w + X2]; t += Math.abs(T[P[i]]); z++; } if (z && Math.abs(u) > t * .55) keep = false; }
    if (!keep && pk >= th && sens >= .3 && l1 > big * .17 && l2 < l1 * .3 && m / l1 < r * 1.7) keep = true; // rayas que se cruzan
    if (!keep && sens > .25 && m >= 2 && l1 < r * 3.2) { // mota: solo si alrededor es liso, para no tocar ojos ni texturas
      const R = r * 4, X = Math.round(mx), Y = Math.round(my); let u = 0, v = 0, z = 0; for (let y = Math.max(0, Y - R); y <= Math.min(h - 1, Y + R); y += 2) for (let x = Math.max(0, X - R); x <= Math.min(w - 1, X + R); x += 2) { if (Math.hypot(x - X, y - Y) < l1 * .7 + 2) continue; const t = L[y * w + x]; u += t; v += t * t; z++; } const sd = Math.sqrt(Math.max(0, v / z - (u / z) ** 2)); keep = sd < 9 + sens * 13 && pk > sd * (4.4 - sens * 2); }
    if (keep) for (const f of faces) { // en una cara no se tocan ojos ni boca, y solo se quitan rayas que la cruzan
      const dx = (mx - f.x) / f.w, dy = (my - f.y) / f.h; if (Math.abs(dx) > .62 || Math.abs(dy) > .7) continue; if (l1 > f.w * .75) continue; if (l1 > r * 3.2 || dy > .12 && Math.abs(dx) < .4 || f.eyes.some(e => Math.hypot(mx - e[0], my - e[1]) < f.w * .2)) { keep = false; break; } }
    if (keep) for (const i of P) out[i] = 1;
  }
  return ext(out, w, h, Math.max(1, Math.round(r * .75)), Math.max);
}
export function fill(px, m, w, h) { // completa de afuera hacia adentro promediando vecinos sanos
  const o = new Uint8Array(px); let F = []; const ok = new Uint8Array(w * h); for (let i = 0; i < ok.length; i++) { ok[i] = m[i] ? 0 : 1; if (m[i]) F.push(i); }
  for (let it = 0; F.length && it < 60; it++) { const N = [], D = []; for (const i of F) { const x = i % w, y = i / w | 0; let a = 0, b = 0, c = 0, s = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (!ok[j]) continue; const k = 1 / (dx * dx + dy * dy); a += o[j * 4] * k; b += o[j * 4 + 1] * k; c += o[j * 4 + 2] * k; s += k; } if (s) D.push([i, a / s, b / s, c / s]); else N.push(i); } for (const [i, a, b, c] of D) { o[i * 4] = a; o[i * 4 + 1] = b; o[i * 4 + 2] = c; ok[i] = 1; } if (!D.length) break; F = N; }
  for (let p = 0; p < 2; p++) { const s = o.slice(); for (let i = 0; i < ok.length; i++) if (m[i]) { const x = i % w, y = i / w | 0; for (let c = 0; c < 3; c++) { let a = 0, k = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; a += s[(Y * w + X) * 4 + c]; k++; } o[i * 4 + c] = a / k; } } }
  return o;
}
export function tone(px, w, h) { // rango de cada color y si la foto es de un solo tono
  const H = [0, 1, 2].map(() => new Uint32Array(256)); let n = 0, cr = 0, cb = 0, rr = 0, bb = 0; for (let y = Math.round(h * .03); y < h * .97; y += 2) for (let x = Math.round(w * .03); x < w * .97; x += 2) { const i = (y * w + x) * 4; if (px[i + 3] < 200) continue; for (let c = 0; c < 3; c++) H[c][px[i + c]]++; const L = px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11, a = px[i] - L, b = px[i + 2] - L; cr += a; cb += b; rr += a * a; bb += b * b; n++; } n = n || 1;
  // ¿un solo tono? se mide cuánto se aparta el color de una recta según la luz, en bloques para que el grano no cuente
  const B = Math.max(4, Math.round(Math.max(w, h) / 90)); let N = 0, sL = 0, sLL = 0; const Q = []; for (let y = 0; y + B <= h; y += B) for (let x = 0; x + B <= w; x += B) { let r = 0, g = 0, b = 0, k = 0; for (let j = 0; j < B; j += 1) for (let i = 0; i < B; i += 1) { const q = ((y + j) * w + x + i) * 4; r += px[q]; g += px[q + 1]; b += px[q + 2]; k++; } r /= k; g /= k; b /= k; const L = r * .3 + g * .59 + b * .11; Q.push([L, r - L, b - L]); sL += L; sLL += L * L; N++; }
  let res = 0; for (const c of [1, 2]) { let s = 0, sl = 0; for (const q of Q) { s += q[c]; sl += q[c] * q[0]; } const m = (N * sl - sL * s) / (N * sLL - sL * sL + 1e-6), o = (s - m * sL) / N; let e = 0; for (const q of Q) e += (q[c] - m * q[0] - o) ** 2; res += e / N; } const sp = Math.sqrt(res);
  const at = (q, p) => { let s = 0; for (let i = 0; i < 256; i++) if ((s += q[i]) >= n * p) return i / 255; return 1; }, lo = H.map(q => at(q, .004)), hi = H.map(q => at(q, .996)), md = H.map(q => at(q, .5));
  return { lo, hi, md, mono: sp < 4.5, sp, warm: (cr - cb) / n };
}
