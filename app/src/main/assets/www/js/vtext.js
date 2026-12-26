// Textos del video (títulos, subtítulos, plantillas): estilos dibujados en un lienzo y animaciones de entrada, salida y movimiento.
import { loadFont } from './draw.js';

// estilo: fuente, relleno, borde, sombra, caja, mayúsculas
export const TSTYLES = [
  ['clasico', 'Clásico', { f: 'lilita-one', fill: '#ffffff', stroke: '#000000', sw: .16 }],
  ['redes', 'Redes', { f: 'luckiest-guy', fill: '#ffffff', stroke: '#000000', sw: .22, up: 1, shadow: 1 }],
  ['amarillo', 'Amarillo', { f: 'lilita-one', fill: '#ffe23d', stroke: '#000000', sw: .18 }],
  ['caja', 'Caja negra', { f: 'instrument', fill: '#ffffff', box: '#000000b8', pad: .35 }],
  ['resaltado', 'Resaltado', { f: 'lilita-one', fill: '#111111', box: '#ffe23d', pad: .3 }],
  ['rosa', 'Rosa', { f: 'chewy', fill: '#ffffff', box: '#ff4f9a', pad: .3 }],
  ['neon', 'Neón', { f: 'righteous', fill: '#eaffff', glow: '#20e3ff' }],
  ['fuego', 'Fuego', { f: 'bungee', fill: ['#fff25c', '#ff7a1a', '#ff2a2a'], stroke: '#3a0000', sw: .12 }],
  ['degradado', 'Degradado', { f: 'titan-one', fill: ['#7cf7ff', '#b96bff', '#ff6bd5'], stroke: '#ffffff', sw: .1 }],
  ['elegante', 'Elegante', { f: 'playfair', fill: '#ffffff', shadow: 1, it: 1 }],
  ['firma', 'Firma', { f: 'great-vibes', fill: '#ffffff', shadow: 1 }],
  ['cartel', 'Cartel', { f: 'bebas', fill: '#ffffff', stroke: '#000000', sw: .1, up: 1, sp: .06 }],
  ['maquina', 'Máquina', { f: 'special-elite', fill: '#ffffff', box: '#00000099', pad: .3 }],
  ['historieta', 'Historieta', { f: 'bangers', fill: '#ffd400', stroke: '#000000', sw: .2, sp: .03, shadow: 1 }],
  ['sombra', 'Sombra larga', { f: 'russo-one', fill: '#ffffff', long: '#00000088' }],
  ['contorno', 'Contorno', { f: 'luckiest-guy', fill: '#00000000', stroke: '#ffffff', sw: .1, up: 1 }],
];
export const TS = Object.fromEntries(TSTYLES.map(([k, , s]) => [k, s]));
const wrap = (x, s, maxW) => { const out = []; for (const par of String(s).split('\n')) { let line = ''; for (const w of par.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (line && x.measureText(t).width > maxW) { out.push(line); line = w; } else line = t; } out.push(line); } return out; };
// dibuja el texto en un lienzo ajustado. hl: índice de palabra resaltada (karaoke)
export const fontsReady = sts => Promise.all([...new Set(sts.map(k => (TS[k] || TS.clasico).f))].map(f => loadFont(f)));
export function textCanvas(it, W, H, hl = -1) {
  const st = TS[it.st] || TS.clasico, fam = st.f;
  const px = Math.max(10, Math.round(Math.min(W, H) * (it.size || .07))), c = document.createElement('canvas'), x = c.getContext('2d');
  const font = `${st.it ? 'italic ' : ''}${st.f === 'instrument' ? 700 : 400} ${px}px "${fam}", sans-serif`; x.font = font; if (st.sp) x.letterSpacing = `${st.sp * px}px`;
  const txt = st.up ? String(it.s).toUpperCase() : String(it.s), lines = wrap(x, txt, W * (it.wrap || .86)), lh = px * 1.18, sw = (st.sw || 0) * px, pad = (st.pad || 0) * px, gl = st.glow ? px * .5 : 0, lg = st.long ? px * .5 : 0;
  const lw = lines.map(l => x.measureText(l).width), tw = Math.max(1, ...lw), w = Math.ceil(tw + 2 * (sw + pad + gl) + lg + 4), hh = Math.ceil(lines.length * lh + 2 * (sw + pad + gl) + lg + 4);
  c.width = w; c.height = hh; x.font = font; if (st.sp) x.letterSpacing = `${st.sp * px}px`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  const cx = (w - lg) / 2, y0 = (hh - lg) / 2 - (lines.length - 1) * lh / 2; let wi = 0;
  lines.forEach((l, i) => {
    const y = y0 + i * lh;
    if (st.box) { x.fillStyle = st.box; const bw = lw[i] + 2 * pad, bh = lh + pad * .6, r = Math.min(bh / 2, px * .35); x.beginPath(); x.roundRect(cx - bw / 2, y - bh / 2, bw, bh, r); x.fill(); }
    if (st.long) { x.fillStyle = st.long; for (let k = lg; k > 0; k -= Math.max(1, px / 40)) x.fillText(l, cx + k, y + k); }
    if (st.shadow) { x.shadowColor = '#000c'; x.shadowBlur = px * .18; x.shadowOffsetY = px * .06; }
    if (sw) { x.strokeStyle = st.stroke; x.lineWidth = sw * 2; x.strokeText(l, cx, y); x.shadowColor = 'transparent'; }
    if (st.glow) { x.shadowColor = st.glow; x.shadowBlur = gl; for (let k = 0; k < 2; k++) { x.fillStyle = st.glow; x.fillText(l, cx, y); } }
    let fill = st.fill; if (Array.isArray(fill)) { const g = x.createLinearGradient(0, y - px / 2, 0, y + px / 2); fill.forEach((q, j) => g.addColorStop(j / (fill.length - 1), q)); fill = g; }
    x.fillStyle = it.color || fill;
    if (hl >= 0) { // karaoke: palabra por palabra con la actual en color
      const ws = l.split(' '), full = x.measureText(l).width; let xx = cx - full / 2; x.textAlign = 'left';
      for (const wd of ws) { x.fillStyle = wi === hl ? (it.hl || '#ffe23d') : (it.color || (Array.isArray(st.fill) ? fill : st.fill)); x.fillText(wd, xx, y); xx += x.measureText(wd + ' ').width; wi++; }
      x.textAlign = 'center';
    } else x.fillText(l, cx, y);
    x.shadowColor = 'transparent'; x.shadowBlur = 0; x.shadowOffsetY = 0;
  });
  return c;
}
/** Lugar de cada letra, palabra y renglón, con las mismas medidas que textCanvas. */
const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('es', { granularity: 'grapheme' }) : null;
export function layoutText(it, W, H) {
  const st = TS[it.st] || TS.clasico, px = Math.max(10, Math.round(Math.min(W, H) * (it.size || .07))), x = document.createElement('canvas').getContext('2d'), font = `${st.it ? 'italic ' : ''}${st.f === 'instrument' ? 700 : 400} ${px}px "${st.f}", sans-serif`; x.font = font; if (st.sp) x.letterSpacing = `${st.sp * px}px`;
  const LS = wrap(x, st.up ? String(it.s).toUpperCase() : String(it.s), W * (it.wrap || .86)), lh = px * 1.18, sw = (st.sw || 0) * px, pad = (st.pad || 0) * px, gl = st.glow ? px * .5 : 0, lg = st.long ? px * .5 : 0, lw = LS.map(l => x.measureText(l).width), w = Math.ceil(Math.max(1, ...lw) + 2 * (sw + pad + gl) + lg + 4), h = Math.ceil(LS.length * lh + 2 * (sw + pad + gl) + lg + 4), cx = (w - lg) / 2, y0 = (h - lg) / 2 - (LS.length - 1) * lh / 2, G = [], words = [], lines = []; let nw = 0;
  LS.forEach((l, li) => { const y = y0 + li * lh, x0 = cx - lw[li] / 2; lines.push({ x: cx, y, w: lw[li] }); let pre = '', inW = false; for (const ch of SEG ? [...SEG.segment(l)].map(q => q.segment) : Array.from(l)) { const a = x.measureText(pre).width; pre += ch; const b = x.measureText(pre).width; if (ch.trim()) { if (!inW) { inW = true; words.push({ x0: x0 + a, x1: x0 + b, y }); nw++; } words[nw - 1].x1 = x0 + b; G.push({ ch, x: x0 + (a + b - (st.sp || 0) * px) / 2, y, w: b - a, wi: nw - 1, li }); } else inW = false; } });
  for (const q of words) q.x = (q.x0 + q.x1) / 2; return { it: { ...it }, st, px, font, lh, sw, pad, gl, lg, w, h, G, words, lines, nw: Math.max(1, nw) }; }
const ease = p => p < 0 ? 0 : p > 1 ? 1 : 1 - Math.pow(1 - p, 3);
const back = p => { p = Math.min(1, Math.max(0, p)); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };
const bnc = p => { p = Math.min(1, Math.max(0, p)); const n = 7.5625, d = 2.75; if (p < 1 / d) return n * p * p; if (p < 2 / d) return n * (p -= 1.5 / d) * p + .75; if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + .9375; return n * (p -= 2.625 / d) * p + .984375; };
const elast = p => { p = Math.min(1, Math.max(0, p)); return p === 0 || p === 1 ? p : Math.pow(2, -10 * p) * Math.sin((p * 10 - .75) * 2 * Math.PI / 3) + 1; };
const flick = (u, k) => { const x = Math.sin(Math.floor(u * 24) * 78.23 + k) * 43758.5; return x - Math.floor(x); };
// estado animado en el tiempo tt del texto, sticker o video entero: desplazamiento (fracción de pantalla), escala, giro, opacidad y revelado
export function animAt(it, tt) {
  const L = Math.max(.01, it.t1 - it.t0), dI = it.ad > 0 ? Math.min(it.ad, L * .9) : Math.min(.5, L / 3), dO = it.od > 0 ? Math.min(it.od, L * .9) : Math.min(.5, L / 3), a = (tt - it.t0) / dI, b = (it.t1 - tt) / dO, txt = it.s != null; let dx = 0, dy = 0, s = 1, sx = 1, sy = 1, r = 0, k = 1, rev = 1;
  const one = (key, p, out) => { /* p: 0 afuera, 1 en su lugar; la salida es la entrada al revés, salvo los sentidos */
    const e = ease(p), q = 1 - e, c = Math.min(1, Math.max(0, p)), g = out ? -1 : 1; switch (key) {
      case 'fade': k *= e; break; case 'up': dy += q * .12 * g; k *= e; break; case 'down': dy -= q * .12 * g; k *= e; break; case 'left': dx += q * .6 * g; k *= Math.min(1, c * 4); break; case 'right': dx -= q * .6 * g; k *= Math.min(1, c * 4); break; case 'zoom': s *= Math.max(.01, e); break; case 'zoomout': s *= 1 + q * 2.4; k *= e; break;
      case 'pop': s *= Math.max(.01, back(p)); k *= Math.min(1, c * 3); break; case 'elastic': s *= Math.max(.01, elast(p)); k *= Math.min(1, c * 4); break; case 'slam': s *= 1 + (1 - Math.min(1, c * 2.2)) * 3.5; k *= Math.min(1, c * 5); if (c > .45 && c < .95) { dx += Math.sin(c * 95) * .012 * (1 - c); dy += Math.cos(c * 80) * .012 * (1 - c); } break;
      case 'spin': r += q * Math.PI * g; s *= Math.max(.01, e); break; case 'spiral': { const w = q * 7; dx += Math.cos(w) * q * .3; dy += Math.sin(w) * q * .2; r += q * 5; s *= Math.max(.01, e); break; } case 'roll': dx -= q * .7 * g; r -= q * 6.283 * g; k *= Math.min(1, c * 5); break;
      case 'drop': if (out) { dy += (1 - c) * (1 - c) * .7; r += (1 - c) * .5; k *= Math.min(1, c * 3); } else { dy -= (1 - back(p)) * .3; k *= Math.min(1, c * 2); } break; case 'bounce': dy -= (1 - bnc(p)) * .4; k *= Math.min(1, c * 6); break;
      case 'flipx': sx *= Math.cos(q * Math.PI * .5 * 3) || .01; k *= Math.min(1, c * 5); break; case 'flipy': sy *= Math.max(.01, back(p)); k *= Math.min(1, c * 5); break; case 'stretch': sx *= 1 + q * 2.2; sy *= Math.max(.03, e); k *= Math.min(1, c * 3); break;
      case 'swingin': r += Math.sin(c * 13) * (1 - c) * .7; k *= Math.min(1, c * 5); break; case 'corner': dx -= q * .5 * g; dy -= q * .5 * g; k *= e; break; case 'arc': dx -= q * .5 * g; dy -= Math.sin(Math.min(1, e) * Math.PI) * .16; k *= Math.min(1, c * 4); break;
      case 'flicker': if (c < 1) k *= flick(tt, 3) < c * 1.15 ? 1 : .08; break; case 'flash': if (c <= 0) k = 0; else if (c < .5) s *= 1 + (.5 - c) * .3; break; case 'type': if (!out && !txt) rev = c; break; } };
  if (it.ai && a < 1) one(it.ai, a, false); if (it.ao && b < 1) one(it.ao, b, true);
  const u = (tt - it.t0) * (it.lv || 1), S = Math.sin;
  switch (it.lp) { case 'pulse': s *= 1 + .06 * S(u * 6); break; case 'heart': { const q = u * 1.25 % 1; s *= 1 + .14 * Math.exp(-Math.pow((q - .1) / .06, 2)) + .09 * Math.exp(-Math.pow((q - .32) / .07, 2)); break; } case 'float': dy += .012 * S(u * 2.4); break; case 'drift': dx += .035 * S(u * 1.7); break; case 'shake': dx += .006 * S(u * 47); dy += .005 * S(u * 39); break; case 'quake': dx += .016 * S(u * 53) * (.6 + .4 * S(u * 3)); dy += .014 * S(u * 61); r += .03 * S(u * 44); break;
    case 'swing': r += .09 * S(u * 2.6); break; case 'tilt': r += .14 * Math.sign(S(u * 3.4)) * Math.min(1, Math.abs(S(u * 3.4)) * 3); break; case 'hop': dy -= .035 * Math.abs(S(u * 5)); sy *= 1 - .1 * Math.max(0, 1 - Math.abs(S(u * 5)) * 4); break; case 'spin3d': sx *= Math.cos(u * 2.6) || .01; break; case 'turn': r += u * 1.8; break; case 'orbit': dx += .025 * Math.cos(u * 3); dy += .025 * S(u * 3); break; case 'jelly': sx *= 1 + .08 * S(u * 9); sy *= 1 - .08 * S(u * 9); break; case 'grow': s *= 1 + Math.min(.5, u * .05); break;
    case 'glow': k *= .75 + .25 * S(u * 7); break; case 'blink': k *= u * 1.6 % 1 < .62 ? 1 : 0; break; case 'neon': if (u % 2.3 < .5) k *= flick(u, 8) > .5 ? 1 : .3; break; }
  return { dx, dy, s, sx, sy, r, k: Math.max(0, Math.min(1, k)), rev };
}
// palabras con tiempo para subtítulos: si no hay tiempos por palabra se reparten por largo
export function wordTimes(it) { if (it.w && it.w.length) return it.w; const ws = String(it.s).split(/\s+/).filter(Boolean), tot = ws.reduce((x, w) => x + w.length + 1, 0) || 1; let t = it.t0; return ws.map(w => { const d = (it.t1 - it.t0) * (w.length + 1) / tot, o = { s: w, t0: t, t1: t + d }; t += d; return o; }); }
