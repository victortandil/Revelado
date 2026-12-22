// Cambiar caras sin internet: la cara nueva se deforma por triángulos para calzar en los 468 puntos de la cara de destino,
// se le pasa la luz y el tono de piel de la foto de destino y se funde con un borde suave.
export const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

// Delaunay (Bowyer-Watson); con 468 puntos es instantáneo
export function delaunay(P) {
  const n = P.length; let mx = Infinity, my = Infinity, Mx = -Infinity, My = -Infinity; for (const [x, y] of P) { mx = Math.min(mx, x); my = Math.min(my, y); Mx = Math.max(Mx, x); My = Math.max(My, y); }
  const d = Math.max(Mx - mx, My - my) * 20, cx = (mx + Mx) / 2, cy = (my + My) / 2, V = P.concat([[cx - d, cy - d], [cx + d, cy - d], [cx, cy + d]]);
  const circ = (a, b, c) => { const [ax, ay] = V[a], [bx, by] = V[b], [qx, qy] = V[c], D = 2 * (ax * (by - qy) + bx * (qy - ay) + qx * (ay - by)); if (Math.abs(D) < 1e-12) return [0, 0, Infinity]; const ux = ((ax * ax + ay * ay) * (by - qy) + (bx * bx + by * by) * (qy - ay) + (qx * qx + qy * qy) * (ay - by)) / D, uy = ((ax * ax + ay * ay) * (qx - bx) + (bx * bx + by * by) * (ax - qx) + (qx * qx + qy * qy) * (bx - ax)) / D; return [ux, uy, (ax - ux) ** 2 + (ay - uy) ** 2]; };
  let T = [[n, n + 1, n + 2, circ(n, n + 1, n + 2)]];
  for (let i = 0; i < n; i++) {
    const [x, y] = V[i], bad = [], keep = []; for (const t of T) ((x - t[3][0]) ** 2 + (y - t[3][1]) ** 2 < t[3][2] ? bad : keep).push(t);
    const E = new Map(); for (const t of bad) for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) { const k = a < b ? a + ',' + b : b + ',' + a; E.set(k, E.has(k) ? null : [a, b]); }
    T = keep; for (const e of E.values()) if (e) T.push([e[0], e[1], i, circ(e[0], e[1], i)]);
  }
  return T.filter(t => t[0] < n && t[1] < n && t[2] < n).map(t => [t[0], t[1], t[2]]);
}

// desenfoque de caja separable (3 pasadas ≈ gaussiano), en el lugar
function blur1(a, w, h, r) {
  if (r < 1) return a; const t = new Float32Array(Math.max(w, h)); r = Math.round(r);
  for (let p = 0; p < 3; p++) {
    for (let y = 0; y < h; y++) { const o = y * w; let s = 0; for (let x = -r; x <= r; x++) s += a[o + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[x] = s / (2 * r + 1); s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } a.set(t.subarray(0, w), o); }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += a[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { t[y] = s / (2 * r + 1); s += a[Math.min(h - 1, y + r + 1) * w + x] - a[Math.max(0, y - r) * w + x]; } for (let y = 0; y < h; y++) a[y * w + x] = t[y]; }
  }
  return a;
}
function poly(m, w, h, Q) { // relleno de polígono por filas
  for (let y = 0; y < h; y++) { const yc = y + .5, xs = []; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) { const [ax, ay] = Q[i], [bx, by] = Q[j]; if ((ay > yc) !== (by > yc)) xs.push(ax + (yc - ay) / (by - ay) * (bx - ax)); } xs.sort((a, b) => a - b); for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - .5)); x < Math.min(w, xs[k + 1] - .5); x++) m[y * w + x] = 1; }
}

// T: {px,w,h} recorte de destino (RGBA) · pairs: [{tp: puntos en el recorte, D: {px,w,h}, dp: puntos en D}] · o: {color, feather, grow} de 0 a 1 (grow de -1 a 1)
// semejanza (giro + escala + traslado) que mejor lleva los puntos A a los B, por mínimos cuadrados
function similarity(A, B, idx) {
  let ax = 0, ay = 0, bx = 0, by = 0; for (const i of idx) { ax += A[i][0]; ay += A[i][1]; bx += B[i][0]; by += B[i][1]; } const n = idx.length; ax /= n; ay /= n; bx /= n; by /= n;
  let sa = 0, sb = 0, sxx = 0; for (const i of idx) { const x = A[i][0] - ax, y = A[i][1] - ay, u = B[i][0] - bx, v = B[i][1] - by; sa += x * u + y * v; sb += x * v - y * u; sxx += x * x + y * y; }
  const a = sa / sxx, b = sb / sxx; return ([x, y]) => [a * (x - ax) - b * (y - ay) + bx, b * (x - ax) + a * (y - ay) + by];
}
const ANCHOR = [33, 133, 362, 263, 1, 4, 61, 291, 152, 10, 234, 454], ONOVAL = new Set(OVAL);
export function swapFaces({ T, pairs, o }) {
  const { w, h } = T, out = new Uint8Array(T.px), A = new Float32Array(w * h);
  for (const { tp, D, dp } of pairs) {
    // la cara nueva conserva sus rasgos (solo se gira y escala) y el contorno toma la forma de la de destino; «fit» acerca los rasgos a la expresión de destino
    const Sm = similarity(dp, tp, ANCHOR), fit = o.fit ?? .35, q = dp.map((p, i) => { if (ONOVAL.has(i)) return tp[i]; const s2 = Sm(p); return [s2[0] + (tp[i][0] - s2[0]) * fit, s2[1] + (tp[i][1] - s2[1]) * fit]; });
    const tri = delaunay(q), W = new Float32Array(w * h * 3), cov = new Uint8Array(w * h), dw = D.w, dh = D.h, dpx = D.px;
    for (const [a, b, c] of tri) { // deformación por triángulos: cada píxel de destino busca su lugar en la cara nueva
      const [x0, y0] = q[a], [x1, y1] = q[b], [x2, y2] = q[c], den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2); if (Math.abs(den) < 1e-6) continue;
      const X0 = Math.max(0, Math.floor(Math.min(x0, x1, x2))), X1 = Math.min(w - 1, Math.ceil(Math.max(x0, x1, x2))), Y0 = Math.max(0, Math.floor(Math.min(y0, y1, y2))), Y1 = Math.min(h - 1, Math.ceil(Math.max(y0, y1, y2)));
      for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
        const px = x + .5, py = y + .5, l0 = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) / den, l1 = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) / den, l2 = 1 - l0 - l1; if (l0 < -1e-3 || l1 < -1e-3 || l2 < -1e-3) continue;
        const i = y * w + x; if (cov[i]) continue; const rx = l0 * dp[a][0] + l1 * dp[b][0] + l2 * dp[c][0] - .5, ry = l0 * dp[a][1] + l1 * dp[b][1] + l2 * dp[c][1] - .5; if (rx < 0 || ry < 0 || rx > dw - 1.001 || ry > dh - 1.001) continue; cov[i] = 1; // fuera de la foto de origen: queda la cara original
        const sx = rx, sy = ry, ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, q = (iy * dw + ix) * 4;
        for (let k = 0; k < 3; k++) W[i * 3 + k] = (dpx[q + k] * (1 - fx) + dpx[q + 4 + k] * fx) * (1 - fy) + (dpx[q + dw * 4 + k] * (1 - fx) + dpx[q + dw * 4 + 4 + k] * fx) * fy;
      }
    }
    // contorno: el óvalo de la cara de destino, un poco hacia adentro para no tocar pelo ni orejas
    let cx = 0, cy = 0; for (const i of OVAL) { cx += tp[i][0]; cy += tp[i][1]; } cx /= OVAL.length; cy /= OVAL.length;
    const fw = Math.hypot(tp[454][0] - tp[234][0], tp[454][1] - tp[234][1]), R = Math.max(1, fw * (.015 + o.feather * .07)), sc = .96 + o.grow * .08 - R / (fw * .55);
    const hard = new Uint8Array(w * h); poly(hard, w, h, OVAL.map(i => [cx + (tp[i][0] - cx) * sc, cy + (tp[i][1] - cy) * sc])); for (let i = 0; i < w * h; i++) hard[i] &= cov[i];
    const m = new Float32Array(w * h), cs = new Float32Array(w * h); for (let i = 0; i < w * h; i++) { m[i] = hard[i]; cs[i] = cov[i]; } blur1(m, w, h, R / 1.7); blur1(cs, w, h, R / 2.5); for (let i = 0; i < w * h; i++) m[i] *= cov[i] * Math.min(1, Math.max(0, cs[i] * 2 - 1));
    // luz y tono: diferencia de baja frecuencia entre la piel de destino y la cara nueva, medida solo dentro de la cara
    if (o.color > 0) {
      const r = Math.max(2, fw * .09), wm = new Float32Array(w * h), big = new Uint8Array(w * h); poly(big, w, h, OVAL.map(i => [cx + (tp[i][0] - cx) * .92, cy + (tp[i][1] - cy) * .92])); for (let i = 0; i < w * h; i++) wm[i] = big[i] & cov[i]; const nm = blur1(wm.slice(), w, h, r);
      for (let k = 0; k < 3; k++) { const a = new Float32Array(w * h), b = new Float32Array(w * h); for (let i = 0; i < w * h; i++) { a[i] = T.px[i * 4 + k] * wm[i]; b[i] = W[i * 3 + k] * wm[i]; } blur1(a, w, h, r); blur1(b, w, h, r); for (let i = 0; i < w * h; i++) if (cov[i]) { const n = Math.max(nm[i], 1e-3); W[i * 3 + k] += o.color * (a[i] - b[i]) / n; } }
    }
    for (let i = 0; i < w * h; i++) if (m[i] > A[i]) { for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.max(0, Math.min(255, W[i * 3 + k] + .5)); A[i] = m[i]; }
  }
  for (let i = 0; i < w * h; i++) out[i * 4 + 3] = Math.round(A[i] * 255);
  return { px: out, w, h };
}
