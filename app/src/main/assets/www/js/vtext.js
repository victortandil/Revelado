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
export const ANIM_IN = [['', 'Ninguna'], ['fade', 'Fundido'], ['up', 'Sube'], ['down', 'Baja'], ['left', 'Desde la derecha'], ['right', 'Desde la izquierda'], ['zoom', 'Crece'], ['pop', 'Rebota'], ['spin', 'Gira'], ['type', 'Máquina de escribir'], ['drop', 'Cae']];
export const ANIM_OUT = [['', 'Ninguna'], ['fade', 'Fundido'], ['up', 'Sube'], ['down', 'Baja'], ['left', 'Hacia la izquierda'], ['right', 'Hacia la derecha'], ['zoom', 'Se achica'], ['spin', 'Gira']];
export const ANIM_LOOP = [['', 'Quieto'], ['pulse', 'Late'], ['float', 'Flota'], ['shake', 'Tiembla'], ['swing', 'Se mece'], ['glow', 'Titila']];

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
const ease = p => p < 0 ? 0 : p > 1 ? 1 : 1 - Math.pow(1 - p, 3);
const back = p => { p = Math.min(1, Math.max(0, p)); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };
// estado animado en el tiempo tt: desplazamiento (fracción de pantalla), escala, giro, opacidad y revelado (máquina de escribir)
export function animAt(it, tt) {
  const L = Math.max(.01, it.t1 - it.t0), d = Math.min(.5, L / 3), a = (tt - it.t0) / d, b = (it.t1 - tt) / d; let dx = 0, dy = 0, s = 1, r = 0, k = 1, rev = 1;
  const pi = ease(a), po = ease(b);
  switch (it.ai) { case 'fade': k *= pi; break; case 'up': dy += (1 - pi) * .12; k *= pi; break; case 'down': dy -= (1 - pi) * .12; k *= pi; break; case 'left': dx += (1 - pi) * .6; break; case 'right': dx -= (1 - pi) * .6; break; case 'zoom': s *= Math.max(.01, pi); break; case 'pop': s *= Math.max(.01, back(a)); k *= Math.min(1, a * 3); break; case 'spin': r += (1 - pi) * Math.PI; s *= Math.max(.01, pi); break; case 'type': rev = Math.min(1, Math.max(0, (tt - it.t0) / Math.min(L * .6, .07 * String(it.s || '').length + .2))); break; case 'drop': dy -= (1 - back(a)) * .3; k *= Math.min(1, a * 2); break; }
  switch (it.ao) { case 'fade': k *= po; break; case 'up': dy -= (1 - po) * .12; k *= po; break; case 'down': dy += (1 - po) * .12; k *= po; break; case 'left': dx -= (1 - po) * .6; break; case 'right': dx += (1 - po) * .6; break; case 'zoom': s *= Math.max(.01, po); break; case 'spin': r -= (1 - po) * Math.PI; s *= Math.max(.01, po); break; }
  const u = tt - it.t0;
  switch (it.lp) { case 'pulse': s *= 1 + .06 * Math.sin(u * 6); break; case 'float': dy += .012 * Math.sin(u * 2.4); break; case 'shake': dx += .006 * Math.sin(u * 47); dy += .005 * Math.sin(u * 39); break; case 'swing': r += .09 * Math.sin(u * 2.6); break; case 'glow': k *= .75 + .25 * Math.sin(u * 7); break; }
  return { dx, dy, s, r, k: Math.max(0, Math.min(1, k)), rev };
}
// palabras con tiempo para subtítulos: si no hay tiempos por palabra se reparten por largo
export function wordTimes(it) { if (it.w && it.w.length) return it.w; const ws = String(it.s).split(/\s+/).filter(Boolean), tot = ws.reduce((x, w) => x + w.length + 1, 0) || 1; let t = it.t0; return ws.map(w => { const d = (it.t1 - it.t0) * (w.length + 1) / tot, o = { s: w, t0: t, t1: t + d }; t += d; return o; }); }
