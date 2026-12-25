import { GL, M } from './gl.js';
import { SH, ART, PK } from './shaders.js';
import { ai } from './ai.js';
let UID = 1; const uid = () => UID++;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export const rgb2hex = c => '#' + c.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');

// Imagen inmutable: vive en la GPU y, si pasa a ser historia vieja, se baja a un Blob.
class Ref { constructor(tex) { this.id = uid(); this.tex = tex; this.w = tex.w; this.h = tex.h; this.blob = null; } }

export function curveLut(pts) { // interpolación cúbica monótona
  const p = [...pts].sort((a, b) => a[0] - b[0]), n = p.length, out = new Float32Array(256);
  if (n === 1) return out.fill(p[0][1]);
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d[i] = (p[i + 1][1] - p[i][1]) / Math.max(1e-4, p[i + 1][0] - p[i][0]);
  m[0] = d[0]; m[n - 1] = d[n - 2]; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (!d[i]) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; } }
  for (let k = 0; k < 256; k++) {
    const x = k / 255; let i = 0; if (x <= p[0][0]) { out[k] = p[0][1]; continue; } if (x >= p[n - 1][0]) { out[k] = p[n - 1][1]; continue; }
    while (x > p[i + 1][0]) i++; const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t;
    out[k] = clamp((2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1], 0, 1);
  }
  return out;
}

export class Engine {
  constructor(canvas) {
    this.c = canvas; this.gl = new GL(canvas); this.state = null; this.undoS = []; this.redoS = []; this.refs = new Set();
    this.view = { s: 1, x: 0, y: 0 }; this.pad = { t: 60, b: 160 }; this.op = null; this.stroke = null; this.pendMask = null; this.showMask = 1; this.maskUse = 1;
    this.cache = new Map(); this.bg = [.09, .09, .09]; this.tint = [.95, .3, .25]; this.on = {}; this.dirty = false;
    const mem = navigator.deviceMemory || 4; this.maxSide = Math.min(mem >= 4 ? 4096 : 3000, this.gl.maxTex); this.gpuBudget = Math.min((mem >= 6 ? 420 : 260) * 1e6, +(localStorage.getItem('gpub') || Infinity)); this.blobBudget = (mem >= 6 ? 700 : 400) * 1e6; this.gl.poolPx = this.gpuBudget < 300e6 ? 6e6 : 14e6; this.maskCap = 2560;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); console.warn('se perdió la placa gráfica'); this.lost = true; this.gpuBudget = Math.max(120e6, this.gpuBudget * .6); try { localStorage.setItem('gpub', String(this.gpuBudget)); } catch (_) { } this.emit('lost'); });
    canvas.addEventListener('webglcontextrestored', () => this.restoreCtx());
  }
  async restoreCtx() { console.warn('placa gráfica recuperada');
    this.gl.init(); this.cache.clear(); this.stroke = this.pendMask = null; this.op = null; this.thumbT = null; this.lut = this.lutId = this.healT = this.rel = null; this.loading = 0;
    for (const r of this.refs) r.tex = null;
    this.undoS = this.undoS.filter(s => this.refsOf(s).every(r => r.blob)); this.redoS = [];
    this.lost = false; if (this.state) { try { await this.ensure(this.state); } catch (e) { this.emit('fatal'); } } this.emit('change'); this.paint(); this.emit('restored');
  }
  emit(k, ...a) { this.on[k] && this.on[k](...a); }
  P(k) { return this.gl.prog(k, SH[k] || ART[k]); }

  // ---------- documento e historial ----------
  get W() { return this.state.W; } get H() { return this.state.H; }
  get layer() { return this.state.layers[this.state.active]; }
  mkRef(tex) { const r = new Ref(tex); this.refs.add(r); return r; }
  async bitmap(src, max = this.maxSide) {
    let b = await createImageBitmap(src, { premultiplyAlpha: 'premultiply' }); const k = max / Math.max(b.width, b.height);
    if (k < 1) { const n = await createImageBitmap(b, { resizeWidth: Math.round(b.width * k), resizeHeight: Math.round(b.height * k), resizeQuality: 'high', premultiplyAlpha: 'premultiply' }); b.close(); b = n; }
    return b;
  }
  async open(blob) {
    const b = await this.bitmap(blob); this.close(); const t = this.gl.tex(b.width, b.height, b, true); b.close();
    const img = this.mkRef(t); this.orig = img;
    this.state = { W: t.w, H: t.h, active: 0, mask: null, layers: [this.mkLayer(img, 'Foto', { x: t.w / 2, y: t.h / 2, base: true })] };
    this.dirty = false; this.fit(); this.emit('change'); this.paint();
  }
  mkLayer(img, name, o = {}) { return { id: uid(), name, img, x: 0, y: 0, scale: 1, rot: 0, fx: 1, op: 1, blend: 0, vis: true, clip: null, ...o }; }
  close() { this.clearOp(); this.dropStroke(); this.setPendMask(null); for (const r of this.refs) this.gl.del(r.tex); this.refs.clear(); this.undoS = []; this.redoS = []; this.state = null; this.orig = null; this.cache.clear(); this.maskUse = 1; }
  refsOf(s) { const l = s.layers.flatMap(y => y.clip ? [y.img, y.clip] : [y.img]); if (s.mask) l.push(s.mask); return l; }
  commit(ns, label = '') {
    this.undoS.push(this.state); this.state = { ...ns, label }; this.redoS = []; if (this.undoS.length > 40) this.undoS.shift(); this.chk = 1;
    this.dirty = true; this.gc(); this.emit('change'); this.paint(); clearTimeout(this.rp); this.rp = setTimeout(() => this.paint(), 180); /* segundo dibujo: en algunos teléfonos el primero después de un cambio no llega a la pantalla */
  }
  patchLayer(p, label, i = this.state.active) { const layers = this.state.layers.slice(); layers[i] = { ...layers[i], ...p }; this.commit({ ...this.state, layers }, label); }
  live(p, i = this.state.active) { const layers = this.state.layers.slice(); layers[i] = { ...layers[i], ...p }; this.state = { ...this.state, layers }; this.paint(); }
  gc() {
    const keep = new Set([...this.undoS, this.state, ...this.redoS].flatMap(s => this.refsOf(s))); if (this.orig) keep.add(this.orig); if (this.pin) keep.add(this.pin);
    for (const r of this.refs) if (!keep.has(r)) { this.gl.del(r.tex); r.tex = null; r.blob = null; this.refs.delete(r); }
    for (const [k, v] of this.cache) if (![...keep].some(r => k.startsWith(r.id + ':'))) { this.gl.del(v); this.cache.delete(k); }
    this.evict();
  }
  toBlob(r) { if (!r.blob && r.tex) r.blob = new Blob([this.gl.read(r.tex)]); return r.blob; }
  evict() { clearTimeout(this.evT); this.evT = setTimeout(() => this.evictNow(), 500); } // después de mostrar el cambio, no en el medio
  async evictNow() {
    if (this.evRun || this.lost) return; this.evRun = true;
    try {
      const busy = () => { const cur = new Set(this.refsOf(this.state)); let b = 0; for (const r of this.refs) if (r.tex) b += r.w * r.h * 5.3; return [cur, b]; };
      const old = [...this.undoS.flatMap(s => this.refsOf(s)), this.orig, ...this.redoS.slice().reverse().flatMap(s => this.refsOf(s))].filter(Boolean);
      for (const r of old) { const [cur, b] = busy(); if (b <= this.gpuBudget) break; if (cur.has(r) || r === this.pin || !r.tex) continue; if (!r.blob) { const t = r.tex, px = await this.gl.readAsync(t); if (this.lost || r.tex !== t) continue; r.blob = new Blob([px]); } if (!busy()[0].has(r) && r !== this.pin && r.tex) { this.gl.del(r.tex); r.tex = null; } }
    } catch (e) { console.warn('memoria gráfica', e); } finally { this.evRun = false; }
    const blobs = () => { let n = 0; for (const r of this.refs) if (r.blob && !r.tex) n += r.w * r.h * 4; return n; };
    if (blobs() > this.blobBudget && this.undoS.length > 2) { this.undoS.shift(); this.gc(); }
  }
  async ensure(s) { for (const r of this.refsOf(s)) await this.load(r); }
  async load(r) { if (r.tex) return; if (!r.blob) throw new Error('perdida'); const a = new Uint8Array(await r.blob.arrayBuffer()); if (!r.tex) r.tex = this.gl.tex(r.w, r.h, a, true); }
  async step(from, to) {
    if (!from.length || this.busy) return; this.busy = true; const s = from[from.length - 1];
    try { await this.ensure(s); from.pop(); to.push(this.state); const dim = s.W !== this.W || s.H !== this.H; this.state = s; this.dirty = true; if (dim) this.fit(); this.gc(); }
    catch (e) { from.length = 0; this.emit('toast', 'No quedan más pasos guardados'); }
    this.busy = false; this.emit('change'); this.paint();
  }
  undo() { return this.step(this.undoS, this.redoS); } redo() { return this.step(this.redoS, this.undoS); }

  // ---------- matrices ----------
  LM(l) { return M.chain(M.T(l.x, l.y), M.R(l.rot), M.S(l.scale * l.fx, l.scale), M.T(-l.img.w / 2, -l.img.h / 2), M.S(l.img.w, l.img.h)); } // uv capa → px doc
  toDoc(l) { return M.mul(M.S(1 / this.W, 1 / this.H), this.LM(l)); }
  fromM(m) { const X = [m[0], m[1]], Y = [m[3], m[4]], det = X[0] * Y[1] - X[1] * Y[0], s = Math.hypot(...Y); return { scale: s, rot: Math.atan2(-Y[0], Y[1]), fx: det < 0 ? -1 : 1 }; }
  dpr() { return this.c.width / Math.max(1, this.c.clientWidth); }
  resize() { const d = Math.min(devicePixelRatio || 1, 2.5), w = Math.round(this.c.clientWidth * d), h = Math.round(this.c.clientHeight * d); if (w && h && (w !== this.c.width || h !== this.c.height)) { this.c.width = w; this.c.height = h; } }
  fitView(W, H) { this.resize(); const d = this.dpr(), g = 14 * d, w = this.c.width - g * 2, t = this.pad.t * d, h = this.c.height - t - this.pad.b * d - g; const s = Math.min(w / W, h / H); return { s, x: (this.c.width - W * s) / 2, y: t + g / 2 + (h - H * s) / 2 }; }
  fit() { if (this.state) { this.view = this.fitView(this.W, this.H); this.paint(); } }
  s2d(cx, cy) { const d = this.dpr(); return [(cx * d - this.view.x) / this.view.s, (cy * d - this.view.y) / this.view.s]; } // css → doc
  d2s(x, y) { const d = this.dpr(); return [(x * this.view.s + this.view.x) / d, (y * this.view.s + this.view.y) / d]; }
  scr2doc(v = this.view, W = this.W, H = this.H) { return M.chain(M.S(1 / W, 1 / H), M.S(1 / v.s, 1 / v.s), M.T(-v.x, -v.y), M.S(this.c.width, this.c.height)); } // uv pantalla → uv doc

  // ---------- desenfoque base ----------
  shPasses(l) { // sombra de una capa pegada: detrás (corrida) o en el piso (proyectada + contacto)
    const s = l.sh, im = l.img, big = Math.max(im.w, im.h), L = this.LM(l), G = this.gl;
    const mk = bl => { const k = Math.min(1, 384 / big), w = Math.round(im.w * k), h = Math.round(im.h * k), p = Math.ceil(bl * big * k * 2.6) + 2, key = `${im.id}:sh${bl.toFixed(3)}`; let t = this.cache.get(key);
      if (!t) { const a = G.tmp(w + 2 * p, h + 2 * p); G.draw(this.P('region'), a, { uSrc: im.tex, uRegion: [-p / w, -p / h, (w + 2 * p) / w, (h + 2 * p) / h] }); const bt = this.blurTex(a, Math.max(.6, bl * big * k)); t = G.tex(a.w, a.h); G.draw(this.P('copy'), t, { uSrc: bt, uRegion: [0, 0, 1, 1] }); G.rel(a, bt); this.cache.set(key, t); }
      return [t, M.chain(L, M.T(-p / w, -p / h), M.S(1 + 2 * p / w, 1 + 2 * p / h))]; };
    const ang = (s.a || 0) * Math.PI / 180, bl = .004 + s.b * .07;
    if (s.m === 1) { const [t, P] = mk(bl), sz = big * l.scale * s.d * .25; return [[M.mul(M.T(Math.sin(-ang) * sz, Math.cos(ang) * sz), P), t, s.o]]; }
    const A = M.ap(L, .5, s.y ?? 1), y = A[1], k = Math.tan(ang), q = .12 + s.d * .9, [t, P] = mk(bl), [t2, P2] = mk(.014);
    return [[M.mul(M.aff(1, 0, -k, q, k * y, y * (1 - q)), P), t, s.o * .8], [M.mul(M.aff(1, 0, 0, .045, 0, y * .955), P2), t2, s.o * .75]];
  }
  alphaBottom(l = this.layer) { const G = this.gl, im = l.img, k = Math.min(1, 160 / Math.max(im.w, im.h)), w = Math.max(1, Math.round(im.w * k)), h = Math.max(1, Math.round(im.h * k)), t = G.tmp(w, h); G.draw(this.P('copy'), t, { uSrc: im.tex, uRegion: [0, 0, 1, 1], uLod: im.tex.mip ? Math.log2(1 / k) : 0 }); const d = G.read(t); G.rel(t); for (let y = h - 1; y >= 0; y--) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 90) return (y + 1) / h; return 1; }
  blurTex(ref, sigma, cap = 1400) { // sigma en px de la imagen
    const t = ref.tex || ref, key = ref.id ? `${ref.id}:${sigma.toFixed(2)}:${cap}` : null; if (key && this.cache.has(key)) return this.cache.get(key);
    const f = Math.max(1, sigma / 5, Math.max(t.w, t.h) / cap), w = Math.max(2, Math.round(t.w / f)), h = Math.max(2, Math.round(t.h / f)), G = this.gl, sg = Math.max(.35, sigma * w / t.w);
    const a = G.tmp(w, h), b = G.tmp(w, h), o = key ? G.tex(w, h) : G.tmp(w, h);
    G.draw(this.P('copy'), a, { uSrc: t, uRegion: [0, 0, 1, 1], uLod: t.mip ? Math.max(0, Math.log2(f)) : 0 });
    G.draw(this.P('gauss'), b, { uSrc: a, uDir: [1 / w, 0], uSig: sg }); G.draw(this.P('gauss'), o, { uSrc: b, uDir: [0, 1 / h], uSig: sg });
    G.rel(a, b);
    if (key) { this.cache.set(key, o); const mine = [...this.cache.keys()].filter(k => k.startsWith(ref.id + ':')); while (mine.length > 5) { const k = mine.shift(); G.del(this.cache.get(k)); this.cache.delete(k); } }
    return o;
  }

  // ---------- operaciones ----------
  // op = {kind, p:{...}, amount, area?}. Devuelve programa y uniforms.
  opSetup(op, l, full) {
    const img = l.img, big = Math.max(img.w, img.h), p = op.p, cap = full ? 4096 : 1400; let prog, u = {};
    switch (op.kind) {
      case 'adjust': {
        prog = this.P('adjust'); const P = new Float32Array(PK.length); PK.forEach((k, i) => P[i] = p[k] || 0); if (p.sh || p.hi) P[PK.indexOf('spl')] = p.spl ?? 1; if (p.mono) P[PK.indexOf('mono')] = 1;
        u = { P, uSh: p.sh || [0, 0, 0], uHi: p.hi || [0, 0, 0], uMono: p.mono || [.3, .6, .1], uB2: this.blurTex(img, big * .014), uB1: this.blurTex(img, Math.max(1, big * .0022), 2048) };
        if (p.curve || p.curves) {
          const c = p.curves || { rgb: p.curve }, id = JSON.stringify(c);
          if (this.lutId !== id) { const a = curveLut(c.rgb || [[0, 0], [1, 1]]), ch = ['r', 'g', 'b'].map(k => curveLut(c[k] || [[0, 0], [1, 1]])), d = new Uint8Array(1024); for (let i = 0; i < 256; i++) { for (let k = 0; k < 3; k++) d[i * 4 + k] = Math.round(ch[k][Math.round(a[i] * 255)] * 255); d[i * 4 + 3] = 255; } this.gl.del(this.lut); this.lut = this.gl.tex(256, 1, d); this.lutId = id; }
          u.uHasLut = 1; u.uLut = this.lut;
        }
        if (p.hsl) { u.uHasHsl = 1; u.uHsl = new Float32Array(p.hsl.flat()); } break;
      }
      case 'art': prog = this.P(p.id); u = { uT: p.t || 0, uA: p.a, uC: p.c, uK1: p.k1 || [0, 0, 0], uK2: p.k2 || [1, 1, 1], uB1: this.blurTex(img, p.id === 'lapiz' ? big * (.002 + p.a * .008) : p.id === 'tinta' ? big * .003 : p.id === 'neon' ? big * .004 : big * .006) }; break;
      case 'flat': prog = this.P('flat'); u = { uColor: p.color }; break;
      case 'erase': prog = this.P('erase'); break;
      case 'clone': prog = this.P('clone'); u = { uOff: p.off, uHeal: p.heal ? 1 : 0, uHR: p.hr, uH: p.h }; break;
      case 'patch': prog = this.P('patch'); u = { uHR: p.hr, uH: p.h }; break;
      case 'patcha': prog = this.P('patcha'); u = { uHR: p.hr, uH: p.h, uK: p.k ?? 1 }; break;
      case 'restore': prog = this.P('restore'); u = { uH: p.h }; break;
      case 'cutout': prog = this.P('cutout'); u = { uM: p.m, uB1: p.bg, uGhost: p.ghost || 0 }; break;
      case 'ojos': { const A = new Float32Array(96); p.e.slice(0, 24).forEach((q, i) => A.set([q.x * img.w, q.y * img.h, q.r * big, 0], i * 4)); prog = this.P('ojos'); u = { uP: A, uN: Math.min(24, p.e.length), uPet: p.pet ? 1 : 0, uK: p.k, uDk: p.dk }; break; }
      case 'revive': prog = this.P('revive'); u = { uA: p.a, uB: p.b, uO: p.o, uHasB: p.b ? 1 : 0, uB1: p.bl || this.blurTex(img, big * .03), uLo: p.lo, uHi: p.hi, uGam: p.gam, uV: p.v, uTone: p.tone, uShow: p.show ? 1 : 0 }; break;
      case 'liq': prog = this.P('liq'); u = { uT: p.t }; break;
      case 'deglare': prog = this.P('deglare'); u = { uK: p.k, uS: big * .15, uB1: this.blurTex(img, big * .008) }; break;
      case 'lente': prog = this.P('lente'); u = { uRot: p.rot, uK: p.k, uZ: p.z, uAsp: img.w / img.h }; break;
      case 'hdr': prog = this.P('hdr'); u = { uA: p.a, uC: p.c, uSh: p.sh, uHi: p.hi, uSat: p.sat, uB1: this.blurTex(img, big * .035), uB2: this.blurTex(img, big * .004) }; break;
      case 'privado': { const A = new Float32Array(64); p.r.slice(0, 16).forEach((q, i) => A.set([q.x * img.w, q.y * img.h, q.rx * img.w * (q.rect ? -1 : 1), q.ry * img.h], i * 4)); prog = this.P('privado'); u = { uR: A, uN: Math.min(16, p.r.length), uMode: p.mode, uPx: Math.max(4, big * p.px), uB1: this.blurTex(img, big * p.blur) }; break; }
      case 'anima': prog = this.P('anima'); u = { uT: p.t, uAmt: p.amt, uMode: p.mode, uDep: p.dep || this.gl.black }; break;
      case 'blendtex': prog = this.P('blendtex'); u = { uT: p.t, uK: p.k }; break;
      case 'recolor': prog = this.P('recolor'); u = { uM: p.m, uTo: p.to, uKeep: p.keep, uK: p.k, uSkin: p.skin ?? 1, uB1: this.blurTex(img, big * .02) }; break;
      case 'overtex': prog = this.P('overtex'); u = { uT: p.t, uK: p.k ?? 1 }; break;
      case 'skytex': prog = this.P('skytex'); u = { uT: p.t, uO: p.o, uK: p.k, uAmb: p.amb, uTint: p.tint }; break; /* uO: color que tenía el cielo, para sacarlo del borde (sin halo) */
      case 'lightface': { const A = new Float32Array(32); p.f.slice(0, 8).forEach((q, i) => A.set([q.x * img.w, q.y * img.h, q.rx * img.w, q.ry * img.h], i * 4)); prog = this.P('lightface'); u = { uF: A, uN: Math.min(8, p.f.length), uK: p.k, uW: p.w }; break; }
      case 'docfix': prog = this.P('docfix'); u = { uB1: this.blurTex(img, big * .025), uK: p.k, uBw: p.bw, uCt: p.ct }; break;
      case 'premul': prog = this.P('premul'); u = { uPm: p.pm, uHasP: p.pm ? 1 : 0 }; break;
      case 'retrato': prog = this.P('retrato'); u = { uRel: p.rel, uPm: p.pm, uHasP: p.pm ? 1 : 0, uP1: p.b1, uP2: p.b2, uF: p.f, uV: p.v }; break;
      case 'cara': { const E8 = new Float32Array(32), K8 = new Float32Array(32); p.eyes.slice(0, 8).forEach((q, i) => E8.set([q[0] * img.w, q[1] * img.h, q[2] * big, 0], i * 4)); p.cheeks.slice(0, 8).forEach((q, i) => K8.set([q[0] * img.w, q[1] * img.h, q[2] * big, 0], i * 4)); prog = this.P('cara'); u = { uM: p.m, uB1: this.blurTex(img, big * p.sk), uE: E8, uK: K8, uNe: p.v[3] > .001 ? Math.min(8, p.eyes.length) : 0, uNk: Math.min(8, p.cheeks.length), uV: p.v, uLip: p.lip, uBlush: p.blush }; break; }
      case 'bgonly': prog = this.P('bgonly'); u = { uM: p.m }; break;
      case 'edge': prog = this.P('edge'); u = { uB1: this.blurTex(img, Math.max(1, big * p.r * .012)), uT: .35 + p.r * .12 }; break;
      case 'light': prog = this.P('light'); u = { uDir: p.dir }; break;
      case 'blur': { const r = Math.max(.5, p.v * p.v * big * .055); prog = this.P('blur'); u = { uType: p.type, uR: r * (p.type === 1 ? .9 : 1.6), uAng: p.ang || 0, uCen: p.cen || [.5, .5] }; if (p.type === 0) { u.uB1 = this.blurTex(img, r * .35, cap); u.uB2 = this.blurTex(img, r, cap); } break; }
      case 'pixel': prog = this.P('pixel'); u = { uR: Math.max(2, big * (.004 + p.v * p.v * .09)), uType: p.type }; break;
      case 'replace': prog = this.P('replace'); u = { uFrom: p.from, uTo: p.to, uTol: .01 + p.tol * p.tol * .5, uSoft: p.soft, uKeep: p.keep }; break;
      case 'relight': { // luces en px de la capa / lado mayor; 4 como máximo
        prog = this.P('relight'); const inv = M.inv(this.LM(l)), sc = [img.w / big, img.h / big], to = (x, y) => { const q = M.ap(inv, x, y); return [q[0] * sc[0], q[1] * sc[1]]; }, L = p.lights || [], A = new Float32Array(16), B = new Float32Array(16), C = new Float32Array(16), dk = Math.max(this.W, this.H) / (big * l.scale);
        L.slice(0, 4).forEach((q, i) => { const a = to(q.x, q.y), b = to(q.tx ?? q.x, q.ty ?? q.y); A.set([a[0], a[1], q.z, q.type], i * 4); B.set([q.col[0] ** 2.2, q.col[1] ** 2.2, q.col[2] ** 2.2, q.pow], i * 4); C.set([b[0], b[1], q.r * dk, q.soft], i * 4); });
        u = { uRel: p.map, uB1: this.blurTex(img, big * .02), uSc: sc, uN: L.length, uA: A, uC: B, uT: C, uG: [p.amb, p.sh, p.spec, p.haze, p.rel, p.bg], uTint: p.tint || [1, 1, 1], uSteps: full ? 48 : 28 }; break;
      }
      case 'night': {
        prog = this.P('night'); const k = img.id + ':lights'; let li = this.cache.get(k);
        if (!li) { const w = Math.round(img.w * Math.min(1, 700 / big)), h = Math.round(img.h * Math.min(1, 700 / big)), a = this.gl.tmp(w, h), a2 = this.gl.tmp(w, h); this.gl.draw(this.P('copy'), a2, { uSrc: img.tex, uRegion: [0, 0, 1, 1], uLod: Math.max(0, Math.log2(img.w / w)) }); this.gl.draw(this.P('lights'), a, { uSrc: a2, uB: this.blurTex(img, big * .014) }); const b = this.blurTex(a, 14); li = this.gl.tex(b.w, b.h); this.gl.draw(this.P('copy'), li, { uSrc: b, uRegion: [0, 0, 1, 1] }); this.gl.rel(a, a2, b); this.cache.set(k, li); }
        const L = p.lamps || [], R = Math.max(this.W, this.H);
        u = { uB1: li, uB2: this.blurTex(img, big * .014), uN: [p.dark, p.moon, p.sky, p.lights, p.glow, p.stars], uLamps: L.length, uLamp: new Float32Array(32).map((_, i) => { const q = L[i >> 2]; return q ? [q.x, q.y, R * (.08 + p.lr * .5), p.lp * 1.6][i & 3] : 0; }), uLampC: p.warm || [1.25, .72, .34] }; break;
      }
    }
    return { prog, u };
  }
  common(l, reg, op, mask = this.state.mask) {
    const a = op.area; return {
      uSrc: l.img.tex, uRegion: reg, uSize: [l.img.w, l.img.h], uDoc: [this.W, this.H], uToDoc: this.toDoc(l), uAmount: op.amount ?? 1,
      uMaskMode: mask && this.maskUse && !op.noMask ? this.maskUse : 0, uMask: mask && mask.tex, uUseStroke: op.stroke ? 1 : 0, uStrokeUv: op.strokeUv ? 1 : 0, uStroke: op.stroke || null,
      uArea: a && a.t ? a.t : 0, uAreaP: a && a.t ? [a.x, a.y, a.r, a.a || 0] : [0, 0, 1, 0], uAreaQ: a ? [a.soft, a.inv ? 1 : 0, 0] : [0, 0, 0],
    };
  }
  renderOp(op, l, target, reg, full) { const { prog, u } = this.opSetup(op, l, full); this.gl.draw(prog, target, { ...this.common(l, reg, op), ...u }); return target; }
  setOp(op) { this.op = op; this.paint(); }
  clearOp() { this.op = null; this.paint(); }
  bake(op, label) { // aplica a resolución completa y deja un paso en el historial
    if (this.onBake) this.onBake(op, label);
    const l = this.layer, t = this.gl.tex(l.img.w, l.img.h); this.renderOp(op, l, t, [0, 0, 1, 1], true); this.gl.mips(t);
    const p = { img: this.mkRef(t) }; if (l.text) p.text = null; if (l.shp) p.shp = null; this.patchLayer(p, label);
  }
  applyOp(label) { const o = this.op; this.op = null; if (o) this.bake(o, label); }

  // ---------- dibujo en pantalla ----------
  paint() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; try { this.render(); } catch (e) { console.error('dibujo: ' + e.message + ' | ' + String(e.stack || '').slice(0, 300)); } }); }
  compose(state, W, H, s2d, view) { // devuelve temporal WxH con todas las capas
    const G = this.gl; let a = G.tmp(W, H), b = G.tmp(W, H); G.clear(a);
    state.layers.forEach((l, i) => {
      if (!l.vis || !l.img.tex) return;
      if (l.sh && l.sh.m && !l.base) for (const [Sm, tx, op] of this.shPasses(l)) { G.draw(this.P('comp'), b, { uDst: a, uLay: tx, uInv: M.mul(M.inv(Sm), M.mul(M.S(state.W, state.H), s2d)), uToDoc: s2d, uReg: [0, 0, 1, 1], uBlend: 0, uOp: op * l.op, uSh: [...(l.sh.c || [0, 0, 0]), 1] }); [a, b] = [b, a]; } const inv = M.mul(M.inv(this.LM(l)), M.mul(M.S(state.W, state.H), s2d)); let lay = l.img.tex, reg = [0, 0, 1, 1], tmp = null;
      const op = view && i === state.active ? this.op : null;
      if (op) {
        let x0 = 1, y0 = 1, x1 = 0, y1 = 0; // parte visible de la capa
        const di = M.inv(s2d), c0 = M.ap(di, 0, 0), c1 = M.ap(di, 1, 1); const vx0 = Math.max(0, c0[0]), vy0 = Math.max(0, c0[1]), vx1 = Math.min(1, c1[0]), vy1 = Math.min(1, c1[1]);
        for (const [sx, sy] of [[vx0, vy0], [vx1, vy0], [vx0, vy1], [vx1, vy1]]) { const q = M.ap(inv, sx, sy); x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
        const mg = .01; x0 = clamp(x0 - mg, 0, 1); y0 = clamp(y0 - mg, 0, 1); x1 = clamp(x1 + mg, 0, 1); y1 = clamp(y1 + mg, 0, 1);
        if (x1 > x0 && y1 > y0) {
          const k = this.view.s * l.scale; let w = Math.min((x1 - x0) * l.img.w, (x1 - x0) * l.img.w * k), h = Math.min((y1 - y0) * l.img.h, (y1 - y0) * l.img.h * k);
          const q = Math.min(1, Math.sqrt(1.9e6 / (w * h))); tmp = G.tmp(w * q, h * q); reg = [x0, y0, x1 - x0, y1 - y0];
          this.renderOp(op, l, tmp, reg, false); lay = tmp;
        }
      }
      G.draw(this.P('comp'), b, { uDst: a, uLay: lay, uClip: l.clip && l.clip.tex, uHasClip: l.clip ? 1 : 0, uInv: inv, uToDoc: s2d, uReg: reg, uBlend: l.blend, uOp: l.op });
      [a, b] = [b, a]; if (tmp) G.rel(tmp);
    });
    G.rel(b); return a;
  }
  render() {
    if (!this.state || this.lost) return; this.resize(); const G = this.gl; if (!this.c.width) return;
    if (!this.loading && this.refsOf(this.state).some(r => !r.tex)) { this.loading = 1; this.ensure(this.state).then(() => { this.loading = 0; this.paint(); }, () => { this.loading = 0; this.emit('fatal'); }); }
    if (this.warp) return this.renderWarp();
    let st = this.state, s2d = this.scr2doc(), show = this.pendMask || st.mask ? this.showMask : (this.stroke && this.stroke.mask ? 1 : 0);
    if (this.compare) {
      if (this.op || !this.orig) st = this.state; const o = this.orig;
      if (!this.op && o && o.tex) { const v = this.fitView(o.w, o.h); s2d = this.scr2doc(v, o.w, o.h); st = { W: o.w, H: o.h, active: 0, mask: null, layers: [this.mkLayer(o, '', { x: o.w / 2, y: o.h / 2 })] }; }
      show = 0;
    }
    const t = this.compose(st, this.c.width, this.c.height, s2d, !this.compare), sk = this.stroke && this.stroke.mask;
    const mk = this.pendMask || (this.state.mask && this.state.mask.tex) || G.black;
    G.draw(this.P('view'), null, { uSrc: t, uMask: mk, uStroke: this.stroke ? this.stroke.tex : null, uStrokeSign: sk || 0, uToDoc: s2d, uRes: [this.c.width, this.c.height], uDocPx: [this.W, this.H], uBg: this.bg, uTint: this.tint, uShow: show, uOver: .5, uDpr: this.dpr() });
    G.rel(t);
    if (this.chk) { this.chk = 0; const er = G.g.getError(); if (er === G.g.OUT_OF_MEMORY) return this.oom(); if (er) console.warn('webgl error ' + er + ' tras ' + (this.state.label || '')); this.blackCheck(); }
    this.emit('painted');
  }
  blackCheck() { /* después de cada cambio: si la pantalla quedó toda negra, se avisa en el registro y se vuelve a dibujar sin lo guardado en caché */
    try { const g = this.gl.g, W = this.c.width, H = this.c.height, b = new Uint8Array(4); let sum = 0; g.bindFramebuffer(g.FRAMEBUFFER, null);
      for (const [fx, fy] of [[.5, .5], [.3, .4], [.7, .6], [.4, .7], [.6, .3]]) { g.readPixels(Math.floor(W * fx), Math.floor(H * fy), 1, 1, g.RGBA, g.UNSIGNED_BYTE, b); sum += b[0] + b[1] + b[2]; }
      if (sum > 0) { this.blackN = 0; return; }
      const s = this.state; console.warn('pantalla negra tras «' + (s.label || '') + '» capas ' + s.layers.length + ' máscara ' + (s.mask ? s.mask.w + 'x' + s.mask.h + (s.mask.tex ? '' : ' sin textura') : 'no') + ' pend ' + !!this.pendMask + ' trazo ' + !!this.stroke + ' op ' + (this.op && this.op.kind) + ' lienzo ' + W + 'x' + H + ' gpu ' + Math.round(this.gl.bytes / 1e6) + 'MB');
      if ((this.blackN = (this.blackN || 0) + 1) <= 2) { for (const [, v] of this.cache) this.gl.del(v); this.cache.clear(); setTimeout(() => { this.chk = 1; this.paint(); }, 60); }
    } catch (e) { console.warn('control de pantalla negra: ' + e.message); }
  }
  oom() { /* Android se quedó sin memoria gráfica sin avisar: se guarda lo actual y se reinicia la placa */
    if (this.lost) return; console.warn('memoria gráfica llena: se reinicia la placa'); const G = this.gl; this.gpuBudget = Math.max(120e6, this.gpuBudget * .6); G.poolPx = 5e6; try { localStorage.setItem('gpub', String(this.gpuBudget)); } catch (_) { }
    for (const o of G.pool.splice(0)) G.del(o); for (const [, v] of this.cache) G.del(v); this.cache.clear();
    for (const r of this.refsOf(this.state)) { try { this.toBlob(r); } catch (_) { } } if (this.orig) { try { this.toBlob(this.orig); } catch (_) { } }
    const x = G.g.getExtension('WEBGL_lose_context'); if (x) { x.loseContext(); setTimeout(() => x.restoreContext(), 400); } else this.emit('fatal');
  }
  flatten(W = this.W, H = this.H, state = this.state) { return this.compose(state, W, H, M.id(), false); }

  // ---------- máscara ----------
  maskSize() { const k = Math.min(1, this.maskCap / Math.max(this.W, this.H)); return [Math.round(this.W * k), Math.round(this.H * k)]; }
  setPendMask(t) { if (this.pendMask && this.pendMask !== t) this.gl.rel(this.pendMask); this.pendMask = t; this.paint(); }
  mixMask(src, mode, inv = false) { const [w, h] = this.maskSize(), t = this.gl.tmp(w, h), m = this.state.mask; return this.gl.draw(this.P('maskmix'), t, { uX: m && m.tex, uY: src, uHasA: m ? 1 : 0, uMode: mode, uInvB: inv ? 1 : 0 }); }
  setMask(tex, label = 'Máscara') { let ref = null; if (tex) { const t = this.gl.tex(tex.w, tex.h); this.gl.draw(this.P('copy'), t, { uSrc: tex, uRegion: [0, 0, 1, 1] }); this.gl.mips(t); this.gl.rel(tex); ref = this.mkRef(t); } this.pendMask = null; if (!this.state.mask) this.maskUse = 1; this.commit({ ...this.state, mask: ref }, label); }
  commitPendMask() { const p = this.pendMask; if (!p) return; this.pendMask = null; this.setMask(p); }
  maskFromCanvas(cv, mode) { const t = this.gl.tex(cv.width, cv.height, cv); const r = this.mixMask(t, mode); this.gl.del(t); this.setMask(r); }
  invertMask() { if (!this.state.mask) return; this.setMask(this.mixMask(this.state.mask.tex, 0, true), 'Invertir máscara'); }
  growTex(src, ex = 0, co = 0) { // expande y después contrae, en píxeles de la foto. Devuelve una textura temporal
    const G = this.gl, k = src.w / this.W; let t = G.tmp(src.w, src.h); G.draw(this.P('copy'), t, { uSrc: src, uRegion: [0, 0, 1, 1] });
    for (const [px, min] of [[ex, 0], [co, 1]]) { let rem = px * k, acc = 0; while (rem > .01) { const s = Math.min(rem, acc ? Math.max(1.5, acc) : 1.5), n = G.tmp(src.w, src.h); G.draw(this.P('mgrow'), n, { uX: t, uR: [s / src.w, s / src.h], uMin: min }); G.rel(t); t = n; rem -= s; acc += s; } } return t; }
  refineMask(feather, ex, co) { // vista previa
    const m = this.state.mask; if (!m) return; const big = Math.max(m.w, m.h); let t = m.tex, a = null; if (ex || co) t = a = this.growTex(m.tex, ex, co);
    const o = this.gl.tmp(m.w, m.h);
    if (feather > .005) { const src = a || m.tex, b = this.blurTex(src, feather * feather * big * .06 + .6, 1600); this.gl.draw(this.P('copy'), o, { uSrc: b, uRegion: [0, 0, 1, 1] }); this.gl.rel(b); } else this.gl.draw(this.P('copy'), o, { uSrc: t, uRegion: [0, 0, 1, 1] });
    this.gl.rel(a); this.setPendMask(o);
  }
  colorMask({ pts, tol, soft, contig, mode }, l = this.layer) { // pts: [{x,y,c}]
    const G = this.gl, inv = M.mul(M.inv(this.LM(l)), M.S(this.W, this.H)), cols = new Float32Array(18); pts.forEach((p, i) => cols.set(p.c, i * 3));
    const u = { uSrc: l.img.tex, uInv: inv, uCols: cols, uN: pts.length, uTol: .008 + tol * tol * .42, uSoft: soft, uReg: G.white }; let reg = null;
    if (contig) {
      const k = Math.min(1, 900 / Math.max(this.W, this.H)), w = Math.round(this.W * k), h = Math.round(this.H * k), t = G.tmp(w, h); G.draw(this.P('colmask'), t, u); const d = G.read(t), o = new Uint8Array(w * h * 4), st = [];
      const push = i => { if (!o[i * 4] && d[i * 4] > 40) { o[i * 4] = 255; st.push(i); } };
      for (const p of pts) { const x = clamp(Math.floor(p.x * k), 0, w - 1), y = clamp(Math.floor(p.y * k), 0, h - 1); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < w && Y < h) push(Y * w + X); } }
      while (st.length) { const i = st.pop(), x = i % w; if (x) push(i - 1); if (x < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < w * (h - 1)) push(i + w); }
      const o2 = o.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (o[i]) { if (x) o2[i - 4] = 255; if (x < w - 1) o2[i + 4] = 255; if (y) o2[i - w * 4] = 255; if (y < h - 1) o2[i + w * 4] = 255; } }
      G.rel(t); reg = G.tex(w, h, o2); u.uReg = reg;
    }
    const [w, h] = this.maskSize(), t = G.tmp(w, h); G.draw(this.P('colmask'), t, u); G.del(reg); if (mode == null) return t; const r = this.mixMask(t, mode); G.rel(t); return r;
  }
  maskBox(ref = this.state.mask) { // caja en px doc
    if (!ref) return null; const k = Math.min(1, 256 / Math.max(this.W, this.H)), w = Math.max(1, Math.round(this.W * k)), h = Math.max(1, Math.round(this.H * k)), t = this.gl.tmp(w, h); this.gl.draw(this.P('copy'), t, { uSrc: ref.tex, uRegion: [0, 0, 1, 1], uLod: Math.max(0, Math.log2(ref.w / w)) });
    const d = this.gl.read(t); this.gl.rel(t); let a = w, b = h, c = -1, e = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] > 12) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); e = Math.max(e, y); }
    if (c < 0) return null; const X = Math.max(0, (a - 1) / w * this.W), Y = Math.max(0, (b - 1) / h * this.H); return { x: X, y: Y, w: Math.min(this.W, (c + 2) / w * this.W) - X, h: Math.min(this.H, (e + 2) / h * this.H) - Y };
  }

  // ---------- IA local ----------
  aiImage(side) { const k = Math.min(1, side / Math.max(this.W, this.H)), w = Math.max(1, Math.round(this.W * k)), h = Math.max(1, Math.round(this.H * k)), t = this.flatten(w, h), px = this.gl.read(t).slice(); this.gl.rel(t); return { px, w, h, k }; }
  aiKey() { return this.W + 'x' + this.H + this.state.layers.filter(l => l.vis).map(l => [l.img.id, l.x, l.y, l.scale, l.rot, l.op, l.blend].join()).join('|'); }
  prepWand() { // analiza la foto por adelantado para que el primer toque responda rápido
    const key = this.aiKey(); if (this.emb && this.emb.key === key) return this.emb.ready; const k = 1024 / Math.max(this.W, this.H), w = Math.round(this.W * k), h = Math.round(this.H * k), t = this.flatten(w, h), px = this.gl.read(t).slice(); this.gl.rel(t);
    const e = this.emb = { key, px, w, h, k }; e.ready = ai('embed', { px, w, h, slot: 0 }).catch(x => { if (this.emb === e) this.emb = null; throw x; }); this.crop = null; return e.ready;
  }
  // pts en px doc: [x,y,1 incluir|0 excluir]; bx: rectángulo opcional. quick(tex) recibe una primera versión mientras se afina el borde
  async wand(pts, bx, low, quick) {
    await this.prepWand(); const e = this.emb; if (!e) throw new Error('la foto cambió, probá de nuevo'); const sc = (k, ox = 0, oy = 0) => [pts.map(p => [(p[0] - ox) * k, (p[1] - oy) * k, p[2]]), bx && [(bx[0] - ox) * k, (bx[1] - oy) * k, (bx[2] - ox) * k, (bx[3] - oy) * k]];
    const [P, B] = sc(e.k), r = await ai('point', { slot: 0, pts: P, bx: B, low, px: e.px, w: e.w, h: e.h }); if (r.none) return null; const [MW, MH] = this.maskSize(); let c = null; const [x0, y0, x1, y1] = r.b.map(v => v / e.k), bw = x1 - x0, bh = y1 - y0;
    if (Math.max(bw / this.W, bh / this.H) < .62 && Math.max(bw, bh) > 24) { // el objeto es chico en la foto: se mira de cerca
      if (quick) quick(this.grayTex(r.m, r.w || e.w, r.h || e.h)); let q = this.crop; if (!q || q.key !== e.key || x0 < q.x + q.w * .02 && q.x > 1 || y0 < q.y + q.h * .02 && q.y > 1 || x1 > q.x + q.w * .98 && q.x + q.w < this.W - 1 || y1 > q.y + q.h * .98 && q.y + q.h < this.H - 1 || bw < q.w * .3 && bh < q.h * .3) {
        const s = Math.max(bw, bh) * 1.45, w = Math.min(this.W, Math.max(s, bw * 1.3)), h = Math.min(this.H, Math.max(s, bh * 1.3)), x = clamp((x0 + x1 - w) / 2, 0, this.W - w), y = clamp((y0 + y1 - h) / 2, 0, this.H - h), k = Math.min(1024 / Math.max(w, h), 4), pw = Math.round(w * k), ph = Math.round(h * k), t = this.compose(this.state, pw, ph, M.aff(w / this.W, 0, 0, h / this.H, x / this.W, y / this.H), false), px = this.gl.read(t).slice(); this.gl.rel(t); q = this.crop = { key: e.key, x, y, w, h, k, px, pw, ph }; q.ready = ai('embed', { px, w: pw, h: ph, slot: 1 }); }
      try { await q.ready; const [P2, B2] = sc(q.k, q.x, q.y), inside = P2.filter(p => p[0] > 0 && p[1] > 0 && p[0] < q.pw && p[1] < q.ph), pad = Math.max(bw, bh) * .02, r2 = await ai('point', { slot: 1, pts: inside, bx: [(x0 - pad - q.x) * q.k, (y0 - pad - q.y) * q.k, (x1 + pad - q.x) * q.k, (y1 + pad - q.y) * q.k], px: q.px, w: q.pw, h: q.ph, fine: 1 }); if (!r2.none) c = { m: r2.m, w: q.pw, h: q.ph, reg: [q.x / this.W, q.y / this.H, q.w / this.W, q.h / this.H] }; } catch (x) { this.crop = null; }
    }
    const g = await ai('merge', { a: r.m, w: e.w, h: e.h, c: c && c.m, cw: c && c.w, ch: c && c.h, reg: c && c.reg, W: MW, H: MH }); if (!quick || !quick.fast) try { const q = await ai('hair', { px: e.px, w: e.w, h: e.h, key: e.key, m: g.m.slice(), W: g.w, H: g.h }); if (!q.none) g.m = q.m; } catch (x) { } const t = this.grayTex(g.m, g.w, g.h); t.low = r.low; t.fine = g.fine; return t;
  }
  async hairMask() { // afina con IA el borde de la máscara actual o en edición
    const src = this.pendMask || (this.state.mask && this.state.mask.tex); if (!src) return false; await this.ensure(this.state); const G = this.gl, [W, H] = this.maskSize(), t = G.tmp(W, H); G.draw(this.P('copy'), t, { uSrc: src, uRegion: [0, 0, 1, 1] }); const d = G.read(t), m = new Uint8Array(W * H); for (let i = 0; i < m.length; i++) m[i] = d[i * 4]; G.rel(t); const a = this.aiImage(1024); let r = await ai('hair', { px: a.px, w: a.w, h: a.h, m: m.slice(), W, H, any: 2 });
    if (r.none) { // no es una persona: se ajusta al objeto que hay debajo si coincide con lo marcado
      const q = this.maskBox({ tex: src, w: src.w, h: src.h }), st = this.state; if (q) try { const z = await this.wand([], [q.x, q.y, q.x + q.w, q.y + q.h]); if (this.state !== st) { G.del(z); return false; } if (z) { const p = G.tmp(W, H); G.draw(this.P('copy'), p, { uSrc: z, uRegion: [0, 0, 1, 1] }); const e = G.read(p); let u = 0, n = 0; for (let i = 0; i < m.length; i += 7) { const A = e[i * 4] > 127, B = m[i] > 127; if (A && B) u++; if (A || B) n++; } G.rel(p); if (u / Math.max(1, n) > .75) { this.setMask(z, 'Afinar borde'); return 1; } G.del(z); } } catch (x) { }
      r = await ai('hair', { px: a.px, w: a.w, h: a.h, m, W, H, any: 1 }); } if (r.none) return false; const g = this.grayTex(r.m, r.w, r.h); this.setMask(g, 'Afinar borde'); return r.person ? 2 : 1; }
  async smartMask(pts, tol, all, l) { const a = l ? null : this.aiImage(1400), r = await ai('flood', { px: a.px, w: a.w, h: a.h, pts: pts.map(p => [p.x * a.k, p.y * a.k]), tol, all }); return this.grayTex(r.m, r.w, r.h); }
  grayTex(m, w, h) { const d = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = m[i]; d[i * 4 + 3] = 255; } return this.gl.tex(w, h, d); }
  layerPx(max) { // píxeles de la capa activa sobre blanco, como mucho de lado max
    const G = this.gl, img = this.layer.img, k = Math.min(1, max / Math.max(img.w, img.h)), w = Math.max(8, Math.round(img.w * k)), h = Math.max(8, Math.round(img.h * k)), t = G.tmp(w, h); G.draw(this.P('copy'), t, { uSrc: img.tex, uRegion: [0, 0, 1, 1], uLod: Math.max(0, Math.log2(1 / k)), uUn: 1 }); const px = G.read(t).slice(); G.rel(t); return { px, w, h, k }; }
  regionPx(reg, max) { // píxeles de una zona de la capa activa (reg en uv de capa), como mucho de lado max
    const G = this.gl, img = this.layer.img, rw = reg[2] * img.w, rh = reg[3] * img.h, k = Math.min(1, max / Math.max(rw, rh)), w = Math.max(8, Math.round(rw * k)), h = Math.max(8, Math.round(rh * k)), t = G.tmp(w, h); G.draw(this.P('region'), t, { uSrc: img.tex, uRegion: reg }); const px = G.read(t).slice(); G.rel(t); return { px, w, h, k }; }
  redAt(x, y, rad) { // busca la pupila roja cerca de (x, y) en uv de capa; rad relativo al lado mayor
    const G = this.gl, img = this.layer.img, big = Math.max(img.w, img.h), R = Math.max(6, rad * big), n = Math.min(160, Math.max(24, Math.round(R * 2))), t = G.tmp(n, n), sx = R * 2 / img.w, sy = R * 2 / img.h; G.draw(this.P('copy'), t, { uSrc: img.tex, uRegion: [x - sx / 2, y - sy / 2, sx, sy], uLod: Math.max(0, Math.log2(R * 2 / n)), uUn: 1 }); const d = G.read(t).slice(); G.rel(t);
    const m = new Uint8Array(n * n); for (let i = 0; i < m.length; i++) { const r = d[i * 4], g = Math.max(d[i * 4 + 1], d[i * 4 + 2]); if (r > 55 && (r - g) / r > .4 && Math.hypot(i % n - n / 2, (i / n | 0) - n / 2) < n / 2) m[i] = 1; }
    let best = null; const st = []; for (let i = 0; i < m.length; i++) { if (m[i] !== 1) continue; let c = 0, X = 0, Y = 0, a = n, b = n, e = 0, f = 0; st.push(i); m[i] = 2; while (st.length) { const j = st.pop(), u = j % n, v = j / n | 0; c++; X += u; Y += v; a = Math.min(a, u); e = Math.max(e, u); b = Math.min(b, v); f = Math.max(f, v); for (const [q, w] of [[u - 1, v], [u + 1, v], [u, v - 1], [u, v + 1]]) if (q >= 0 && w >= 0 && q < n && w < n && m[w * n + q] === 1) { m[w * n + q] = 2; st.push(w * n + q); } } const W = e - a + 1, H = f - b + 1; if (c < 5 || Math.max(W, H) / Math.min(W, H) > 2.6 || c / (W * H) < .4) continue; const D = Math.hypot(X / c - n / 2, Y / c - n / 2) / n, s = Math.sqrt(c) / n * (1 - D * 1.5); if (!best || s > best.s) best = { s, x: X / c, y: Y / c, r: Math.max(W, H) / 2 }; }
    if (!best) return null; const k = 2 * R / n; return { x: x + ((best.x + .5) / n - .5) * sx, y: y + ((best.y + .5) / n - .5) * sy, r: (best.r + 1) * k * 1.3 / big }; }
  async reliefMap() { // relieve de la capa activa, se guarda mientras no cambie
    const l = this.layer, img = l.img, key = img.id; if (this.rel && this.rel.key === key && this.rel.tex.t) return this.rel; const k = Math.min(1, 1024 / Math.max(img.w, img.h)), w = Math.max(16, Math.round(img.w * k)), h = Math.max(16, Math.round(img.h * k)), t = this.gl.tmp(w, h); this.gl.draw(this.P('copy'), t, { uSrc: img.tex, uRegion: [0, 0, 1, 1], uLod: Math.max(0, Math.log2(1 / k)) }); const px = this.gl.read(t).slice(); this.gl.rel(t);
    const r = await ai('depth', { px, w, h }); if (this.rel) this.gl.del(this.rel.tex); return this.rel = { key, tex: this.gl.texF(r.w, r.h, r.d), w: r.w, h: r.h, d: r.d, raw: r.raw, head: r.head }; }
  async subject(force, obj) { // detecta al sujeto y repasa su borde con el modelo de objetos
    const st = this.state, k = Math.min(1, 1280 / Math.max(this.W, this.H)), w = Math.max(1, Math.round(this.W * k)), h = Math.max(1, Math.round(this.H * k)), t = this.flatten(w, h, { ...st, layers: st.layers.filter(l => !/^Marco/.test(l.name || '')) }), px = this.gl.read(t).slice(); this.gl.rel(t);
    const r = await ai('subject', { px, w, h, force, obj }); if (r.none) return null; const raw = this.grayTex(r.m, r.w, r.h); if (r.person || !r.parts || !r.parts.length) return raw;
    const G = this.gl, S = 192, small = tex => { const q = G.tmp(S, S); G.draw(this.P('copy'), q, { uSrc: tex, uRegion: [0, 0, 1, 1] }); const d = G.read(q).slice(); G.rel(q); return d; }, base = small(raw); let out = null; const fail = () => { G.del(out); return raw; };
    try { for (const p of r.parts) { const m = await this.wand([[p.pt[0] / k, p.pt[1] / k, 1]], p.box.map(v => v / k)); if (this.state !== st || !m) { G.del(m); return fail(); } const d = small(m); let u = 0, n = 0; const [x0, y0, x1, y1] = p.box.map((v, i) => v / (i % 2 ? h : w) * S); for (let y = Math.floor(y0); y < Math.min(S, y1 + 1); y++) for (let x = Math.floor(x0); x < Math.min(S, x1 + 1); x++) { const i = (y * S + x) * 4, A = d[i] > 127, B = base[i] > 127; if (A && B) u++; if (A || B) n++; } if (u / Math.max(1, n) < .62) { G.del(m); return fail(); } if (!out) out = m; else { const z = G.tex(m.w, m.h); G.draw(this.P('maskmix'), z, { uX: out, uY: m, uHasA: 1, uMode: 1, uInvB: 0 }); G.del(out); G.del(m); out = z; } } } catch (e) { return fail(); }
    G.del(raw); return out; }
  cutBg(m) { const l = this.layer, G = this.gl, k = Math.min(1, 1024 / Math.max(l.img.w, l.img.h)), t = G.tmp(l.img.w * k, l.img.h * k); this.renderOp({ kind: 'bgonly', p: { m }, noMask: true }, l, t, [0, 0, 1, 1], false); const bg = this.blurTex(t, Math.max(t.w, t.h) * .012); G.rel(t); return bg; }
  cutout(m, label) { // recorta la capa activa por la máscara (en uv de capa) y limpia el color del fondo que queda pegado al borde
    const l = this.layer, G = this.gl, k = Math.min(1, 1024 / Math.max(l.img.w, l.img.h)), t = G.tmp(l.img.w * k, l.img.h * k); this.renderOp({ kind: 'bgonly', p: { m }, noMask: true }, l, t, [0, 0, 1, 1], false); const bg = this.blurTex(t, Math.max(t.w, t.h) * .012); G.rel(t); this.bake({ kind: 'cutout', p: { m, bg }, noMask: true }, label); G.rel(bg); }
  toLayerMask(tex, l = this.layer) { const im = l.img, k = Math.min(1, 2048 / Math.max(im.w, im.h)), t = this.gl.tmp(im.w * k, im.h * k); return this.gl.draw(this.P('warp'), t, { uSrc: tex, uA: this.toDoc(l), uSize: [tex.w, tex.h] }); }
  async inpaint(maskTex, { best = false, grow = .3, remote = null, label = 'Eliminar objeto' } = {}) { // quita lo cubierto por maskTex (espacio doc) de la capa activa
    const G = this.gl, l = this.layer, img = l.img, big = Math.max(this.W, this.H), tmp = { id: uid(), tex: maskTex, w: maskTex.w, h: maskTex.h }, [mw, mh] = this.maskSize();
    const wide = G.tmp(mw, mh), bl = this.blurTex(maskTex, Math.max(1.2, Math.max(maskTex.w, maskTex.h) * (.0015 + grow * .032))); G.draw(this.P('maskth'), wide, { uX: bl, uT: .1 }); G.rel(bl); const q = this.maskBox({ tex: wide, w: mw, h: mh }); if (!q) { G.rel(wide); return false; }
    const inv = M.inv(this.LM(l)), c = [[q.x, q.y], [q.x + q.w, q.y], [q.x, q.y + q.h], [q.x + q.w, q.y + q.h]].map(p => M.ap(inv, ...p)); let x0 = Math.min(...c.map(p => p[0])) * img.w, x1 = Math.max(...c.map(p => p[0])) * img.w, y0 = Math.min(...c.map(p => p[1])) * img.h, y1 = Math.max(...c.map(p => p[1])) * img.h; const side = Math.max((x1 - x0) * 2.1, (y1 - y0) * 2.1, Math.min(512, Math.max(img.w, img.h))), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const fitAx = (c, n) => { const s = Math.min(side, n), a = clamp(c - s / 2, 0, n - s); return [a, s]; }; const [rx, rw] = fitAx(cx, img.w), [ry, rh] = fitAx(cy, img.h), k = Math.min(1, 1536 / Math.max(rw, rh)), w = Math.max(16, Math.round(rw * k)), h = Math.max(16, Math.round(rh * k)), reg = [rx / img.w, ry / img.h, rw / img.w, rh / img.h];
    const a = G.tmp(w, h); G.draw(this.P('region'), a, { uSrc: img.tex, uRegion: reg }); const px = G.read(a).slice(), D = this.toDoc(l), A = M.mul(D, M.aff(reg[2], 0, 0, reg[3], reg[0], reg[1])); G.draw(this.P('warp'), a, { uSrc: wide, uA: A, uSize: [mw, mh] }); const mr = G.read(a), mk = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) mk[i] = mr[i * 4]; G.rel(a);
    let r; try { r = remote ? await remote({ px, mk, w, h }) : await ai('inpaint', { px, mk, w, h, best }); } catch (e) { G.rel(wide); throw e; } if (this.layer !== l) { G.rel(wide); return false; } const T = G.tex(w, h, r.o), soft = this.blurTex(wide, Math.max(1, mw * .0012)); this.bake({ kind: 'patch', p: { h: T, hr: reg }, stroke: soft, noMask: true }, label); G.rel(soft, wide); G.del(T); return true;
  }

  // ---------- trazos ----------
  beginStroke(b, x, y) { // b:{rad,hard,op?,mask?}
    this.dropStroke(); const [w, h] = this.maskSize(), tex = this.gl.tmp(w, h); this.gl.clear(tex); this.stroke = { ...b, tex, x, y, x0: x, y0: y, x1: x, y1: y, lx: x, ly: y }; if (b.make) { this.op = { ...b.make(this.stroke), stroke: tex }; } this.strokeTo(x, y);
  }
  strokeTo(x, y) {
    const s = this.stroke; if (!s) return; const k = s.tex.w / this.W, r = s.rad + 2 / k, X0 = Math.min(s.lx, x) - r, Y0 = Math.min(s.ly, y) - r, X1 = Math.max(s.lx, x) + r, Y1 = Math.max(s.ly, y) + r;
    const sx = clamp(Math.floor(X0 * k), 0, s.tex.w), sy = clamp(Math.floor(Y0 * k), 0, s.tex.h), sw = clamp(Math.ceil(X1 * k), 0, s.tex.w) - sx, sh = clamp(Math.ceil(Y1 * k), 0, s.tex.h) - sy;
    if (sw > 0 && sh > 0) this.gl.draw(this.P('stroke'), s.tex, { uDoc: [this.W, this.H], uP0: [s.lx, s.ly], uP1: [x, y], uRad: Math.max(s.rad, .7 / k), uHard: s.hard }, { scissor: [sx, sy, sw, sh], max: true });
    s.lx = x; s.ly = y; s.x0 = Math.min(s.x0, x); s.y0 = Math.min(s.y0, y); s.x1 = Math.max(s.x1, x); s.y1 = Math.max(s.y1, y); this.paint();
  }
  dropStroke() { if (this.stroke) { this.gl.rel(this.stroke.tex); if (this.op && this.op.stroke) this.op = null; this.stroke = null; this.paint(); } }
  endStroke(label) {
    const s = this.stroke; if (!s) return; if (s.mask) { const m = this.mixMask(s.tex, s.mask > 0 ? 1 : 2); this.dropStroke(); return this.setMask(m); }
    let op = this.op; if (s.heal) { op = this.healOp(s); if (!op) { this.dropStroke(); return; } op.stroke = s.tex; }
    this.op = null; this.bake(op, label); this.dropStroke();
  }
  healOp(s) { // busca una zona parecida alrededor y funde sus bordes con la membrana de diferencias
    const l = this.layer, img = l.img, G = this.gl, inv = M.inv(this.LM(l)); const pts = [[s.x0 - s.rad, s.y0 - s.rad], [s.x1 + s.rad, s.y0 - s.rad], [s.x0 - s.rad, s.y1 + s.rad], [s.x1 + s.rad, s.y1 + s.rad]].map(p => M.ap(inv, ...p));
    const bx0 = Math.min(...pts.map(p => p[0])) * img.w, by0 = Math.min(...pts.map(p => p[1])) * img.h, bx1 = Math.max(...pts.map(p => p[0])) * img.w, by1 = Math.max(...pts.map(p => p[1])) * img.h;
    const bw = bx1 - bx0, bh = by1 - by0, big = Math.max(bw, bh), mg = big * 1.6 + 8, rx = bx0 - mg, ry = by0 - mg, rw = bw + mg * 2, rh = bh + mg * 2, k = Math.min(1, 220 / Math.max(rw, rh)), w = Math.max(8, Math.round(rw * k)), h = Math.max(8, Math.round(rh * k));
    const reg = [rx / img.w, ry / img.h, rw / img.w, rh / img.h], a = G.tmp(w, h); G.draw(this.P('region'), a, { uSrc: img.tex, uRegion: reg }); const P = G.read(a).slice();
    const d0 = M.ap(this.toDoc(l), reg[0], reg[1]), d1 = M.ap(this.toDoc(l), reg[0] + reg[2], reg[1]), d2 = M.ap(this.toDoc(l), reg[0], reg[1] + reg[3]);
    const A = [d1[0] - d0[0], d1[1] - d0[1], 0, d2[0] - d0[0], d2[1] - d0[1], 0, d0[0], d0[1], 1]; G.draw(this.P('warp'), a, { uSrc: s.tex, uA: A, uSize: [s.tex.w, s.tex.h] }); const Q = G.read(a); G.rel(a);
    const mk = new Uint8Array(w * h), ring = []; for (let i = 0; i < w * h; i++) mk[i] = Q[i * 4] > 4 ? 1 : 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (mk[i]) continue; let n = 0; for (let dy = -2; dy <= 2 && !n; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && mk[Y * w + X]) { n = 1; break; } } if (n) ring.push([x, y]); }
    if (!ring.length) return null; const inside = []; for (let i = 0; i < w * h; i++) if (mk[i]) inside.push(i);
    let best = null, bs = 1e18; const sw = bw * k, sh = bh * k, stp = Math.max(1, ring.length / 160 | 0), sti = Math.max(1, inside.length / 160 | 0);
    for (let q = 0; q < 24; q++) for (const f of [1.08, 1.3, 1.55]) {
      const an = q / 24 * Math.PI * 2, c = Math.cos(an), sn = Math.sin(an), m = Math.max(Math.abs(c), Math.abs(sn)); const dx = Math.round(c / m * (sw + 3) * f), dy = Math.round(sn / m * (sh + 3) * f); let e = 0, n = 0, bad = 0, v = 0, mu = 0, c2 = 0;
      for (let i = 0; i < ring.length; i += stp) { const [x, y] = ring[i], X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h || mk[Y * w + X] || P[(Y * w + X) * 4 + 3] < 250) { bad++; continue; } const a4 = (y * w + x) * 4, b4 = (Y * w + X) * 4; for (let z = 0; z < 3; z++) { const t = P[a4 + z] - P[b4 + z]; e += t * t; } n++; }
      for (let i = 0; i < inside.length; i += sti) { const j = inside[i], X = j % w + dx, Y = (j / w | 0) + dy; if (X < 0 || Y < 0 || X >= w || Y >= h || mk[Y * w + X] || P[(Y * w + X) * 4 + 3] < 250) { bad++; continue; } const g = P[(Y * w + X) * 4 + 1]; mu += g; v += g * g; c2++; }
      if (!n || bad > (n + c2) * .12) continue; e = e / n + (c2 ? (v / c2 - (mu / c2) ** 2) * .25 : 0); if (e < bs) { bs = e; best = [dx, dy]; }
    }
    if (!best) { this.emit('toast', 'No encontré una zona limpia cerca: probá con un pincel más chico'); return null; }
    const [dx, dy] = best, D = new Float32Array(w * h * 3), fixed = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) { if (mk[i]) continue; const x = i % w, y = i / w | 0, X = clamp(x + dx, 0, w - 1), Y = clamp(y + dy, 0, h - 1), j = Y * w + X; for (let z = 0; z < 3; z++) D[i * 3 + z] = P[i * 4 + z] - P[j * 4 + z]; fixed[i] = 1; }
    let av = [0, 0, 0]; for (const [x, y] of ring) for (let z = 0; z < 3; z++) av[z] += D[(y * w + x) * 3 + z] / ring.length; for (const i of inside) for (let z = 0; z < 3; z++) D[i * 3 + z] = av[z];
    for (let it = 0; it < 180; it++) for (const i of inside) { const x = i % w, y = i / w | 0; if (!x || !y || x === w - 1 || y === h - 1) continue; for (let z = 0; z < 3; z++) { const v = (D[(i - 1) * 3 + z] + D[(i + 1) * 3 + z] + D[(i - w) * 3 + z] + D[(i + w) * 3 + z]) * .25; D[i * 3 + z] += (v - D[i * 3 + z]) * 1.6; } }
    const T = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { for (let z = 0; z < 3; z++) T[i * 4 + z] = clamp(Math.round(128 + D[i * 3 + z] / 2), 0, 255); T[i * 4 + 3] = 255; }
    if (this.healT) G.del(this.healT); this.healT = G.tex(w, h, T); return { kind: 'clone', p: { off: [dx / k / img.w, dy / k / img.h], heal: true, hr: reg, h: this.healT } };
  }
  fill(x, y, tol, contig, color, amount) { const c = this.pick(x, y, true); if (!c) return; const t = this.colorMask({ pts: [{ x, y, c }], tol, soft: .4, contig }); this.bake({ kind: 'flat', p: { color }, amount, stroke: t }, 'Rellenar'); this.gl.rel(t); }
  pick(x, y, layerOnly) { // color bajo un punto doc
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return null; const st = layerOnly ? { ...this.state, layers: [this.layer] } : this.state, n = 3 / Math.max(1e-3, Math.min(1, this.view.s)); const s2d = M.aff(n / this.W, 0, 0, n / this.H, (x - n / 2) / this.W, (y - n / 2) / this.H);
    const t = this.compose(st, 3, 3, s2d, false), d = this.gl.read(t); this.gl.rel(t); let r = [0, 0, 0], a = 0; for (let i = 0; i < 9; i++) { a += d[i * 4 + 3]; for (let k = 0; k < 3; k++) r[k] += d[i * 4 + k]; } return a > 20 ? r.map(v => v / a) : null;
  }

  // ---------- capas ----------
  async addImage(blob, inMask) {
    const b = await this.bitmap(blob, Math.min(this.maxSide, 3000)), t = this.gl.tex(b.width, b.height, b, true); b.close(); const img = this.mkRef(t), m = this.state.mask; let o = { x: this.W / 2, y: this.H / 2, scale: Math.min(this.W / t.w, this.H / t.h) * .7 };
    if (inMask && m) { const q = this.maskBox(m); if (q) o = { x: q.x + q.w / 2, y: q.y + q.h / 2, scale: Math.max(q.w / t.w, q.h / t.h) * 1.02 }; o.clip = m; }
    this.push(this.mkLayer(img, 'Imagen', o), inMask ? 'Imagen en máscara' : 'Insertar imagen', inMask ? null : m);
  }
  push(l, label, mask = this.state.mask) { const layers = this.state.layers.slice(); layers.splice(this.state.active + 1, 0, l); this.commit({ ...this.state, layers, mask, active: this.state.active + 1 }, label); }
  addCanvas(cv, name, o, label) { return this.push(this.mkLayer(this.mkRef(this.gl.tex(cv.width, cv.height, cv, true)), name, o), label); }
  cut(erase) { // copia lo seleccionado (o la capa entera) al portapapeles interno
    const l = this.layer, m = this.maskUse ? this.state.mask : null, q = m ? this.maskBox(m) : { x: 0, y: 0, w: this.W, h: this.H }; if (!q) return false; const x = Math.floor(q.x), y = Math.floor(q.y), w = Math.ceil(q.w), h = Math.ceil(q.h);
    const G = this.gl, s2d = M.aff(w / this.W, 0, 0, h / this.H, x / this.W, y / this.H); let mm = m;
    if (m && this.maskUse === 2) { const t = G.tex(w, h); }
    const st = { ...this.state, layers: [{ ...l, op: 1, blend: 0, vis: true }] }, c = this.compose(st, w, h, s2d, false); let r = c;
    if (mm) { r = G.tex(w, h); const id = this.mkLayer({ tex: c, w, h }, '', { x: x + w / 2, y: y + h / 2, clip: mm }); const k = this.compose({ ...this.state, layers: [id] }, w, h, s2d, false); G.draw(this.P('copy'), r, { uSrc: k, uRegion: [0, 0, 1, 1] }); G.rel(c, k); } else { r = G.tex(w, h); G.draw(this.P('copy'), r, { uSrc: c, uRegion: [0, 0, 1, 1] }); G.rel(c); }
    this.clip = { blob: new Blob([G.read(r)]), w, h, x: x + w / 2, y: y + h / 2 }; G.del(r); if (erase) this.bake({ kind: 'erase', p: {} }, 'Cortar'); return true;
  }
  async maskToObject() { // lo marcado pasa a ser una capa nueva en el mismo lugar, sin tocar el portapapeles
    const keep = this.clip, mu = this.maskUse; if (!mu) this.maskUse = 1; let ok = false; try {
      // de qué capa se saca: la activa si tiene imagen bajo la máscara; si no (por ejemplo quedó activo el objeto anterior), la que más tenga, casi siempre la foto
      const a0 = this.state.active, L0 = this.state.layers; this.objSrc = a0;
      if (L0.length > 1) { const cov = async i => { if (!L0[i] || L0[i].vis === false) return 0; this.state = { ...this.state, active: i }; if (!this.cut(false)) return 0; const px = new Uint8Array(await this.clip.blob.arrayBuffer()); let k = 0; for (let j = 3; j < px.length; j += 16) if (px[j] > 20) k++; return k; };
        const C = []; for (let i = 0; i < L0.length; i++) C[i] = await cov(i); const mx = Math.max(...C); this.objSrc = C[a0] >= mx * .5 && C[a0] > 0 ? a0 : C.lastIndexOf(mx); this.state = { ...this.state, active: this.objSrc }; }
      ok = this.cut(false); if (ok) { await this.paste(); const i = this.state.active; this.patchLayer({ name: 'Objeto' }, 'Crear objeto', i); } } finally { this.clip = keep; this.maskUse = mu; } return ok; }
  objectToMask() { // la silueta de la capa activa (lo que no es transparente) pasa a ser la máscara
    const l = this.layer; if (!l || l.base) return false; const [w, h] = this.maskSize(), G = this.gl, c = this.compose({ ...this.state, layers: [{ ...l, op: 1, blend: 0, vis: true, clip: l.clip }] }, w, h, M.id(), false), px = G.read(c); G.rel(c);
    const d = new Uint8Array(w * h * 4); let any = 0; for (let i = 0; i < w * h; i++) { const a = px[i * 4 + 3]; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = a; d[i * 4 + 3] = 255; any |= a > 8; } if (!any) return false; this.setMask(G.tex(w, h, d), 'Máscara desde objeto'); return true; }
  async paste() { const c = this.clip; if (!c) return; const t = this.gl.tex(c.w, c.h, new Uint8Array(await c.blob.arrayBuffer()), true), k = Math.min(1, this.W / c.w, this.H / c.h); this.push(this.mkLayer(this.mkRef(t), 'Pegado', { x: k < 1 ? this.W / 2 : clamp(c.x, 0, this.W), y: k < 1 ? this.H / 2 : clamp(c.y, 0, this.H), scale: k }), 'Pegar', null); }
  copyMask() { const m = this.state.mask; if (m) this.maskClip = { blob: new Blob([this.gl.read(m.tex)]), w: m.w, h: m.h }; return !!m; }
  async pasteMask(mode) { const c = this.maskClip; if (!c) return; const t = this.gl.tex(c.w, c.h, new Uint8Array(await c.blob.arrayBuffer())); const r = this.mixMask(t, mode); this.gl.del(t); this.setMask(r, 'Pegar máscara'); }
  setActive(i) { this.state = { ...this.state, active: i }; this.emit('change'); this.paint(); }
  delLayer(i) { const layers = this.state.layers.filter((_, k) => k !== i); this.commit({ ...this.state, layers, active: clamp(this.state.active >= i ? this.state.active - 1 : this.state.active, 0, layers.length - 1) }, 'Eliminar capa'); }
  moveLayer(i, d) { const j = i + d; if (i < 1 || j < 1 || j >= this.state.layers.length) return; const layers = this.state.layers.slice();[layers[i], layers[j]] = [layers[j], layers[i]]; this.commit({ ...this.state, layers, active: j }, 'Ordenar capas'); }
  dupLayer(i) { const l = this.state.layers[i], layers = this.state.layers.slice(); layers.splice(i + 1, 0, { ...l, id: uid(), base: false, name: l.name + ' copia', x: l.x + (l.base ? 0 : this.W * .04), y: l.y + (l.base ? 0 : this.H * .04) }); this.commit({ ...this.state, layers, active: i + 1 }, 'Duplicar capa'); }
  mergeAll() { const t = this.flatten(), o = this.gl.tex(this.W, this.H); this.gl.draw(this.P('copy'), o, { uSrc: t, uRegion: [0, 0, 1, 1] }); this.gl.rel(t); this.gl.mips(o); this.commit({ ...this.state, active: 0, layers: [this.mkLayer(this.mkRef(o), 'Foto', { x: this.W / 2, y: this.H / 2, base: true })] }, 'Combinar capas'); }

  // ---------- encuadre ----------
  // A: uv nuevo → uv viejo (3x3). bg: {mode 0 nada,1 color,2 desenfoque}
  transform(W, H, A, label, bg = { mode: 0 }, cubic = false) {
    W = Math.max(1, Math.round(W)); H = Math.max(1, Math.round(H)); const G = this.gl, s = this.state, proj = Math.abs(A[2]) + Math.abs(A[5]) > 1e-6; if (proj && s.layers.length > 1) { this.mergeAll(); this.undoS.pop(); return this.transform2(W, H, A, label, bg, cubic, s); } return this.transform2(W, H, A, label, bg, cubic, s);
  }
  transform2(W, H, A, label, bg, cubic, prev) {
    const G = this.gl, s = this.state, warp = (ref, w, h, b, cu) => { const t = G.tex(w, h), src = ref.tex; G.draw(this.P('warp'), t, { uSrc: src, uA: A, uSize: [ref.w, ref.h], uCubic: cu ? 1 : 0, ...b }); return this.mkRef(G.mips(t)); };
    let bu = {}; if (bg.mode) { bu = { uBgMode: bg.mode, uBgC: bg.color ? [...bg.color, 1] : [0, 0, 0, 0] }; if (bg.mode === 2) { bu.uBgT = this.blurTex(s.layers[0].img, Math.max(s.W, s.H) * .03); bu.uBgA = this.coverA(W, H, s.W, s.H); } }
    const mk = Math.min(1, this.maskCap / Math.max(W, H)), mw = Math.round(W * mk), mh = Math.round(H * mk); const inv = M.chain(M.S(W, H), M.inv(A), M.S(1 / s.W, 1 / s.H)); // px viejo → px nuevo
    const layers = s.layers.map((l, i) => { if (l.base) return { ...l, img: warp(l.img, W, H, bu, cubic), x: W / 2, y: H / 2 }; const c = M.ap(inv, l.x, l.y), m = M.chain(inv, M.T(l.x, l.y), M.R(l.rot), M.S(l.scale * l.fx, l.scale)); return { ...l, ...this.fromM(m), x: c[0], y: c[1], clip: l.clip ? warp(l.clip, mw, mh) : null }; });
    this.state = prev; this.commit({ ...s, W, H, layers, mask: s.mask ? warp(s.mask, mw, mh) : null }, label); this.fit();
  }
  coverA(W, H, w, h) { const a = W / H, b = w / h, sx = a > b ? 1 : a / b, sy = a > b ? b / a : 1; return M.chain(M.T(.5, .5), M.S(sx, sy), M.T(-.5, -.5)); }
  enlarge(W, H, px, pw, ph) { // nuevo tamaño con la imagen ampliada por la IA en la capa base
    const G = this.gl; this.transform(W, H, M.id(), 'Ampliar con IA', undefined, true); const t = G.tex(pw, ph, px), o = G.tex(W, H); G.draw(this.P('copy'), o, { uSrc: t, uRegion: [0, 0, 1, 1] }); G.del(t); const s = this.state, L = s.layers.slice(); L[0] = { ...L[0], img: this.mkRef(G.mips(o)) }; this.state = { ...s, layers: L }; this.gc && this.gc(); this.paint(); }
  resizeTo(W, H) { this.transform(W, H, M.id(), 'Tamaño', undefined, W > this.W || H > this.H); }
  quick(k) { const A = { cw: [0, -1, 0, 1, 0, 0, 0, 1, 1], ccw: [0, 1, 0, -1, 0, 0, 1, 0, 1], h: [-1, 0, 0, 0, 1, 0, 1, 0, 1], v: [1, 0, 0, 0, -1, 0, 0, 1, 1] }[k], r = k === 'cw' || k === 'ccw'; this.transform(r ? this.H : this.W, r ? this.W : this.H, A, r ? 'Girar' : 'Espejar'); }
  // vista previa de recorte/encaje: {A(uv marco→uv doc), W,H del marco, bg}
  setWarp(w) { if (w && !this.warpSrc) { const k = Math.min(1, 1800 / Math.max(this.W, this.H)), t = this.flatten(this.W * k, this.H * k), o = this.gl.tex(t.w, t.h); this.gl.draw(this.P('copy'), o, { uSrc: t, uRegion: [0, 0, 1, 1] }); this.gl.rel(t); this.warpSrc = this.gl.mips(o); } if (!w && this.warpSrc) { this.gl.del(this.warpSrc); this.warpSrc = null; } this.warp = w; this.paint(); }
  renderWarp() {
    const w = this.warp, G = this.gl, v = this.fitView(w.W, w.H); this.warpView = v; const t = G.tmp(this.c.width, this.c.height), s2f = M.chain(M.S(1 / w.W, 1 / w.H), M.S(1 / v.s, 1 / v.s), M.T(-v.x, -v.y), M.S(this.c.width, this.c.height)); const bg = w.bg || { mode: 0 };
    G.draw(this.P('warp'), t, { uSrc: this.warpSrc, uA: M.mul(w.A, s2f), uSize: [this.warpSrc.w, this.warpSrc.h], uBgMode: bg.mode, uBgC: bg.color ? [...bg.color, 1] : [0, 0, 0, 0], uBgT: bg.mode === 2 ? this.blurTex(this.state.layers[0].img, Math.max(this.W, this.H) * .03) : null, uBgA: M.mul(this.coverA(w.W, w.H, this.W, this.H), s2f) });
    G.draw(this.P('view'), null, { uSrc: t, uToDoc: s2f, uRes: [this.c.width, this.c.height], uBg: this.bg, uShow: 0, uDpr: this.dpr() }); G.rel(t); this.emit('painted');
  }

  layerCanvas(l = this.layer, max = 1400) { const G = this.gl, k = Math.min(1, max / Math.max(l.img.w, l.img.h)), w = Math.max(1, Math.round(l.img.w * k)), h = Math.max(1, Math.round(l.img.h * k)), t = G.tmp(w, h); G.draw(this.P('copy'), t, { uSrc: l.img.tex, uRegion: [0, 0, 1, 1], uLod: Math.max(0, Math.log2(1 / k)), uUn: 1 }); const d = new Uint8ClampedArray(G.read(t).buffer); G.rel(t); const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(d, w, h), 0, 0); c.k = k; return c; }
  eraseLayerMask(m, w, h, label) { const t = this.grayTex(m, w, h); this.bake({ kind: 'erase', p: {}, stroke: t, strokeUv: 1, noMask: true }, label); this.gl.del(t); }
  layerBg(max = 2048) { // la capa activa y lo que queda debajo de ella, los dos en el espacio de la capa
    const G = this.gl, i = this.state.active, l = this.layer, img = l.img, k = Math.min(1, max / Math.max(img.w, img.h)), w = Math.max(8, Math.round(img.w * k)), h = Math.max(8, Math.round(img.h * k)), t = G.tmp(w, h);
    G.draw(this.P('copy'), t, { uSrc: img.tex, uRegion: [0, 0, 1, 1], uLod: Math.max(0, Math.log2(1 / k)), uUn: 1 }); const lay = G.read(t).slice(); G.rel(t);
    const c = this.compose({ ...this.state, layers: this.state.layers.slice(0, i) }, w, h, this.toDoc(l), false), bg = G.read(c).slice(); G.rel(c); return { lay, bg, w, h, k }; }
  swapLayer(cv, dx, dy, label, i = this.state.active) { // cambia la imagen manteniendo su lugar; dx,dy: corrimiento del centro en px de la imagen vieja
    const l = this.state.layers[i], c = Math.cos(l.rot), s = Math.sin(l.rot), X = dx * l.scale * l.fx, Y = dy * l.scale; this.patchLayer({ img: this.mkRef(this.gl.tex(cv.width, cv.height, cv, true)), x: l.x + X * c - Y * s, y: l.y + X * s + Y * c, text: null, shp: null }, label, i); }

  // ---------- lectura ----------
  stats() { // muestra chica para automático e histograma
    const l = this.layer, k = Math.min(1, 200 / Math.max(l.img.w, l.img.h)), t = this.gl.tmp(l.img.w * k, l.img.h * k); this.gl.draw(this.P('copy'), t, { uSrc: l.img.tex, uRegion: [0, 0, 1, 1], uLod: Math.max(0, Math.log2(1 / k)) }); const d = this.gl.read(t); this.gl.rel(t);
    const h = new Uint32Array(256), m = [0, 0, 0]; let n = 0, sat = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 200) continue; const r = d[i], g = d[i + 1], b = d[i + 2]; h[Math.round(.2126 * r + .7152 * g + .0722 * b)]++; m[0] += r; m[1] += g; m[2] += b; sat += (Math.max(r, g, b) - Math.min(r, g, b)) / 255; n++; }
    const pc = q => { let a = 0; for (let i = 0; i < 256; i++) { a += h[i]; if (a >= n * q) return i / 255; } return 1; }; return { h, n, m: m.map(v => v / Math.max(1, n) / 255), sat: sat / Math.max(1, n), lo: pc(.01), hi: pc(.99), md: pc(.5) };
  }
  auto() { const s = this.stats(), p = {}; const c = (v, a) => Math.round(clamp(v, -a, a) * 100) / 100; p.exp = c((.46 - s.md) * .5, .3); p.con = c((.86 - (s.hi - s.lo)) * .6, .35); if (p.con < 0) p.con = 0; p.whi = c((.97 - s.hi) * 1.2, .5); p.bla = c((.03 - s.lo) * 2, .5); if (p.bla > 0) p.bla = 0; p.sha = c((.42 - s.md) * .9, .4); if (p.sha < 0) p.sha = 0; p.tem = c((s.m[2] - s.m[0]) * .45, .2); p.tin = c((s.m[1] - (s.m[0] + s.m[2]) / 2) * .6, .15); p.vib = c((.28 - s.sat) * .9, .3); if (p.vib < 0) p.vib = 0; p.cla = .08; return p; }
  thumbs(list, size, cb) { // miniaturas de filtros sobre la capa activa
    const l = this.layer, G = this.gl, m = Math.min(l.img.w, l.img.h), k = size * 1.0 / m, w = Math.round(l.img.w * k), h = Math.round(l.img.h * k), t = G.tex(w, h); G.draw(this.P('copy'), t, { uSrc: l.img.tex, uRegion: [0, 0, 1, 1], uLod: Math.max(0, Math.log2(1 / k)) }); G.mips(t);
    const img = { id: uid(), tex: t, w, h }, fl = { ...l, img }, r = [(w - size) / 2 / w, (h - size) / 2 / h, size / w, size / h], o = G.tmp(size, size), buf = new Uint8Array(size * size * 4); let i = 0, stop = false;
    const go = () => { if (stop || this.lost) { fin(); return; } const t0 = performance.now(); while (i < list.length && performance.now() - t0 < 12) { this.renderOp({ ...list[i], noMask: true, amount: 1 }, fl, o, r, false); G.read(o, 0, 0, size, size, buf); cb(i, new ImageData(new Uint8ClampedArray(buf), size, size)); i++; } i < list.length ? requestAnimationFrame(go) : fin(); };
    const fin = () => { G.rel(o); G.del(t); for (const [k2, v] of this.cache) if (k2.startsWith(img.id + ':')) { G.del(v); this.cache.delete(k2); } this.paint(); }; go(); return () => { stop = true; };
  }
  async exportCanvas(W, H, white) {
    await this.ensure(this.state); const G = this.gl; let t; if (W === this.W && H === this.H) t = this.flatten(); else { const f = this.flatten(), m = G.tex(this.W, this.H); G.draw(this.P('copy'), m, { uSrc: f, uRegion: [0, 0, 1, 1] }); G.rel(f); G.mips(m); t = G.tmp(W, H); G.draw(this.P('warp'), t, { uSrc: m, uA: M.id(), uSize: [this.W, this.H], uCubic: W > this.W ? 1 : 0 }); G.del(m); }
    const u = G.tmp(W, H); if (white) G.draw(this.P('warp'), u, { uSrc: t, uA: M.id(), uSize: [W, H], uCubic: 0, uBgMode: 1, uBgC: [1, 1, 1, 1] }); else G.draw(this.P('copy'), u, { uSrc: t, uRegion: [0, 0, 1, 1], uUn: 1 }); G.rel(t);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d', { willReadFrequently: true }), st = 512; for (let y = 0; y < H; y += st) { const h = Math.min(st, H - y), d = G.read(u, 0, y, W, h); x.putImageData(new ImageData(new Uint8ClampedArray(d.buffer), W, h), 0, y); } G.del(u); this.paint(); return cv;
  }
  // ---------- borrador automático ----------
  snapshot() { if (!this.state || this.lost) return null; const s = this.state; for (const r of this.refsOf(s)) this.toBlob(r); if (this.orig) this.toBlob(this.orig); const rf = r => r && { id: r.id, w: r.w, h: r.h, blob: r.blob }; return { v: 1, W: s.W, H: s.H, active: s.active, mask: rf(s.mask), orig: rf(this.orig), layers: s.layers.map(l => ({ ...l, img: rf(l.img), clip: rf(l.clip) })) }; }
  async revive(d) { this.close(); const mp = new Map(), rf = o => { if (!o) return null; if (mp.has(o.id)) return mp.get(o.id); const r = { id: uid(), w: o.w, h: o.h, blob: o.blob, tex: null }; this.refs.add(r); mp.set(o.id, r); return r; }; const st = { W: d.W, H: d.H, active: d.active, mask: rf(d.mask), layers: d.layers.map(l => ({ ...l, id: uid(), img: rf(l.img), clip: rf(l.clip) })) }; this.orig = rf(d.orig); await this.ensure(st); await this.load(this.orig); this.state = st; this.dirty = true; this.fit(); this.emit('change'); this.paint(); }
}
