// Texto con tu letra: aprende letras escritas a mano de la foto y arma un texto nuevo con esos mismos trazos.
// Todo trabaja sobre recortes RGBA (sin premultiplicar) en píxeles del documento.

// Separa la tinta del papel en un recorte de una línea. Devuelve las letras (de izquierda a derecha), la máscara de tinta y medidas.
export function segment(d, w, h) {
  const n = w * h, lum = new Float32Array(n), hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) { const l = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2]; lum[i] = l; hist[l | 0]++; }
  const pct = q => { let s = 0; for (let v = 0; v < 256; v++) { s += hist[v]; if (s >= n * q) return v; } return 255; };
  // umbral de Otsu entre tinta y papel
  let sum = 0; for (let v = 0; v < 256; v++) sum += v * hist[v]; let sb = 0, wb = 0, best = 0, thr = 128;
  for (let v = 0; v < 256; v++) { wb += hist[v]; if (!wb) continue; const wf = n - wb; if (!wf) break; sb += v * hist[v]; const mb = sb / wb, mf = (sum - sb) / wf, bt = wb * wf * (mb - mf) * (mb - mf); if (bt > best) { best = bt; thr = v; } }
  let below = 0; for (let v = 0; v <= thr; v++) below += hist[v];
  const dark = below <= n / 2; // tinta oscura sobre papel claro (lo normal); si no, tiza sobre pizarrón
  const paper = dark ? pct(.75) : pct(.25), ink = dark ? pct(.03) : pct(.97), span = Math.abs(paper - ink);
  if (span < 24) return { glyphs: [], alpha: new Uint8Array(n), w, h, flat: true };
  const a = new Uint8Array(n), lo = span * .22, hi = span * .7;
  for (let i = 0; i < n; i++) { const k = dark ? paper - lum[i] : lum[i] - paper; a[i] = k <= lo ? 0 : k >= hi ? 255 : Math.round((k - lo) / (hi - lo) * 255); }
  // manchas de tinta (8 vecinos)
  const lab = new Int32Array(n), comps = [], st = new Int32Array(n); let id = 0;
  for (let i = 0; i < n; i++) { if (a[i] < 96 || lab[i]) continue; id++; let sp = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, ar = 0; st[sp++] = i; lab[i] = id;
    while (sp) { const p = st[--sp], x = p % w, y = (p - x) / w; ar++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const q = Y * w + X; if (a[q] >= 96 && !lab[q]) { lab[q] = id; st[sp++] = q; } } }
    comps.push({ id, x0, x1, y0, y1, ar }); }
  const big = Math.max(...comps.map(c => c.y1 - c.y0 + 1), 1), keep = comps.filter(c => c.ar >= Math.max(4, big * big * .004));
  // letras: las manchas que se pisan a lo ancho van juntas (punto de la i, acentos, el signo =)
  keep.sort((p, q) => p.x0 - q.x0); const G = [];
  for (const c of keep) { const g = G[G.length - 1]; if (g) { const ov = Math.min(g.x1, c.x1) - Math.max(g.x0, c.x0) + 1, nar = Math.min(g.x1 - g.x0, c.x1 - c.x0) + 1; if (ov > nar * .45) { g.x0 = Math.min(g.x0, c.x0); g.x1 = Math.max(g.x1, c.x1); g.y0 = Math.min(g.y0, c.y0); g.y1 = Math.max(g.y1, c.y1); g.ids.add(c.id); continue; } } G.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, ids: new Set([c.id]) }); }
  if (!G.length) return { glyphs: [], alpha: a, w, h };
  const med = L => { const s = [...L].sort((p, q) => p - q); return s[s.length >> 1]; };
  const base = med(G.map(g => g.y1)), gaps = G.slice(1).map((g, i) => g.x0 - G[i].x1 - 1).filter(x => x >= 0), gap = gaps.length ? med(gaps) : Math.round(big * .12);
  // color de la tinta: promedio de lo bien cubierto
  let r = 0, gg = 0, b = 0, m = 0; for (let i = 0; i < n; i++) if (a[i] > 200) { r += d[i * 4]; gg += d[i * 4 + 1]; b += d[i * 4 + 2]; m++; } const col = m ? [r / m, gg / m, b / m] : [20, 20, 30];
  const pad = 2, glyphs = G.map(g => { const X0 = Math.max(0, g.x0 - pad), Y0 = Math.max(0, g.y0 - pad), X1 = Math.min(w - 1, g.x1 + pad), Y1 = Math.min(h - 1, g.y1 + pad), gw = X1 - X0 + 1, gh = Y1 - Y0 + 1, ga = new Uint8Array(gw * gh);
    // se lleva la tinta propia y su borde suave, no la de las letras vecinas
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const i = y * w + x; if (!a[i]) continue; let mine = g.ids.has(lab[i]); if (!mine && !lab[i]) for (let dy = -2; dy <= 2 && !mine; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && g.ids.has(lab[Y * w + X])) { mine = true; break; } } if (mine) ga[(y - Y0) * gw + (x - X0)] = a[i]; }
    return { w: gw, h: gh, a: ga, col, dy: Y0 - base, x: X0, y: Y0, bw: g.x1 - g.x0 + 1, bh: g.y1 - g.y0 + 1 }; });
  return { glyphs, alpha: a, w, h, base, gap, size: big, col };
}

// Banco de letras aprendidas
export const bank = { map: new Map(), gaps: [], sizes: [] };
export function learn(seg, labels) { let k = 0; seg.glyphs.forEach((g, i) => { const t = (labels[i] || '').trim(); if (!t) return; if (!bank.map.has(t)) bank.map.set(t, []); bank.map.get(t).push(g); k++; }); if (k) { bank.gaps.push(seg.gap); bank.sizes.push(seg.size); } return k; }
export const known = () => [...bank.map.keys()].sort((p, q) => p.localeCompare(q, 'es'));
export const forget = () => { bank.map.clear(); bank.gaps = []; bank.sizes = []; };
const med = L => { const s = [...L].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };
const find = (txt, i) => { for (let L = Math.min(3, txt.length - i); L >= 1; L--) { const s = txt.substr(i, L); if (bank.map.has(s)) return [s, L]; } for (let L = Math.min(3, txt.length - i); L >= 1; L--) { const s = txt.substr(i, L), k = [...bank.map.keys()].find(q => q.toLowerCase() === s.toLowerCase()); if (k) return [k, L]; } return null; };
export function missing(txt) { const out = new Set(); for (let i = 0; i < txt.length;) { if (/\s/.test(txt[i])) { i++; continue; } const f = find(txt, i); if (f) i += f[1]; else { out.add(txt[i]); i++; } } return [...out]; }

// Arma el texto con las letras aprendidas. seed cambia qué muestra de cada letra se usa. Devuelve {w, h, d (RGBA), base}
export function compose(txt, o = {}) {
  const scale = o.scale || 1, gap = (med(bank.gaps) + (o.gap || 0) * med(bank.sizes) / 100) * scale, size = med(bank.sizes) || 20, space = size * .45 * scale; let seed = (o.seed || 1) * 7919;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, items = []; let x = 2, top = 0, bot = 0;
  for (let i = 0; i < txt.length;) { if (/\s/.test(txt[i])) { x += space; i++; continue; } const f = find(txt, i); if (!f) { x += space * .8; i++; continue; } const L = bank.map.get(f[0]), g = L[Math.floor(rnd() * L.length) % L.length], gw = g.w * scale, gh = g.h * scale, wob = (rnd() - .5) * size * .04 * scale; /* un temblor mínimo para que no quede de imprenta */
    items.push({ g, x, y: g.dy * scale + wob, gw, gh }); top = Math.min(top, g.dy * scale + wob); bot = Math.max(bot, g.dy * scale + wob + gh); x += gw - 4 * scale + gap; i += f[1]; }
  if (!items.length) return null; const W = Math.ceil(x + 4), H = Math.ceil(bot - top + 4), d = new Uint8ClampedArray(W * H * 4), y0 = 2 - top;
  for (const it of items) { const { g } = it, X0 = Math.round(it.x), Y0 = Math.round(it.y + y0), gw = Math.max(1, Math.round(it.gw)), gh = Math.max(1, Math.round(it.gh));
    for (let y = 0; y < gh; y++) { const Y = Y0 + y; if (Y < 0 || Y >= H) continue; const sy = Math.min(g.h - 1, y / scale), ya = Math.floor(sy), yb = Math.min(g.h - 1, ya + 1), fy = sy - ya;
      for (let xx = 0; xx < gw; xx++) { const X = X0 + xx; if (X < 0 || X >= W) continue; const sx = Math.min(g.w - 1, xx / scale), xa = Math.floor(sx), xb = Math.min(g.w - 1, xa + 1), fx = sx - xa;
        const al = (g.a[ya * g.w + xa] * (1 - fx) + g.a[ya * g.w + xb] * fx) * (1 - fy) + (g.a[yb * g.w + xa] * (1 - fx) + g.a[yb * g.w + xb] * fx) * fy; if (al < 1) continue; const q = (Y * W + X) * 4; if (al > d[q + 3]) { d[q] = g.col[0]; d[q + 1] = g.col[1]; d[q + 2] = g.col[2]; d[q + 3] = al; } } } }
  return { w: W, h: H, d, base: y0 };
}

// Parche de papel: tapa la tinta del recorte con el color del papel de alrededor. Devuelve RGBA del tamaño del recorte.
export function patch(d, w, h, alpha) {
  const n = w * h, ink = new Uint8Array(n), R = Math.max(2, Math.round(Math.min(w, h) * .03));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] > 20) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) ink[Y * w + X] = 1; }
  // promedio del papel cercano (sin tinta) con desenfoques de caja repetidos
  const ch = [0, 1, 2].map(c => { const f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = ink[i] ? 0 : d[i * 4 + c]; return f; }), wt = new Float32Array(n); for (let i = 0; i < n; i++) wt[i] = ink[i] ? 0 : 1;
  const box = (f, r) => { const t = new Float32Array(n); for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += f[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[y * w + x] = s; s += f[y * w + Math.min(w - 1, x + r + 1)] - f[y * w + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { f[y * w + x] = s; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } } };
  const r = Math.max(4, Math.round(Math.min(w, h) * .22)); for (let k = 0; k < 2; k++) { ch.forEach(f => box(f, r)); box(wt, r); }
  const soft = new Float32Array(n); for (let i = 0; i < n; i++) soft[i] = ink[i]; box(soft, 1); const out = new Uint8ClampedArray(n * 4);
  let seed = 12345; const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - .5) * 5; /* un grano leve: el papel nunca es liso */
  for (let i = 0; i < n; i++) { const s = Math.min(1, soft[i] / 9 * 1.4); if (s <= 0 || wt[i] <= 0) continue; const g = noise(); out[i * 4] = ch[0][i] / wt[i] + g; out[i * 4 + 1] = ch[1][i] / wt[i] + g; out[i * 4 + 2] = ch[2][i] / wt[i] + g; out[i * 4 + 3] = s * 255; }
  return out;
}
