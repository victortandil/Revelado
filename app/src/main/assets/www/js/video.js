// Editor de video: clips en una línea de tiempo con transiciones, vista previa con los efectos y exportación con WebCodecs.
// Cada cuadro pasa por el mismo motor gráfico de las fotos (ajustes, filtros, tapar caras) y después se graba en MP4.
import { Engine } from './engine.js';
import { M } from './gl.js';
import { readMp4, blobReader, urlReader } from './vmp4.js';
import { h, clamp, params, seg, chips } from './widgets.js';
import { icon } from './icons.js';
import { ai, rest } from './ai.js';
import { TSTYLES, ANIM_IN, ANIM_OUT, ANIM_LOOP, textCanvas, animAt, wordTimes, fontsReady } from './vtext.js';
import { TPL, TRANS, MOM, beatOf } from './vtpl.js';
import { FILTERS } from './presets.js';
import { denoise } from './vdenoise.js';
import { VFX, voiceFx } from './vvoice.js';

const $ = s => document.querySelector(s);
const FMT = { orig: null, '9:16': 9 / 16, '16:9': 16 / 9, '1:1': 1, '4:5': .8, '3:4': .75, '4:3': 4 / 3, '21:9': 21 / 9 };
const FMTN = { orig: 'Como el primer clip', '9:16': 'Vertical 9:16 · TikTok, Reels, estados de WhatsApp', '16:9': 'Horizontal 16:9 · YouTube, TV', '1:1': 'Cuadrado 1:1 · Instagram, Facebook', '4:5': 'Instagram 4:5 · publicación vertical', '3:4': 'Vertical 3:4 · foto de celular', '4:3': 'Horizontal 4:3 · foto clásica', '21:9': 'Cine 21:9 · panorámico' };
const RM = { 0: M.id(), 90: M.aff(0, -1, 1, 0, 0, 1), 180: M.aff(-1, 0, 0, -1, 1, 1), 270: M.aff(0, 1, -1, 0, 1, 0) }; // uv mostrado → uv antes de girar (giro horario)
const FL = M.aff(-1, 0, 0, 1, 1, 0), PPS = 46, SR = 48000, sleep = ms => new Promise(r => setTimeout(r, ms));
const fmtT = s => { s = Math.max(0, s); const m = Math.floor(s / 60), x = s - m * 60; return `${m}:${x < 10 ? '0' : ''}${x.toFixed(1)}`; };
const OK_FX = new Set(['adjust', 'art', 'hdr', 'lente', 'night', 'blur', 'pixel', 'replace', 'edge', 'light']);
export const videoOp = op => OK_FX.has(op.kind) && !op.stroke; // qué efectos del editor de fotos sirven para todo el video
const filterOp = name => { for (const grp of FILTERS) for (const f of grp.items || []) if (f.name === name) return { kind: 'adjust', p: { ...f.p } }; return null; };
let uidN = 1; const uid = () => uidN++;

// ---------- lectura de un clip cuadro por cuadro ----------
const cfgOf = v => ({ codec: v.codec, codedWidth: v.cw, codedHeight: v.ch, ...(v.desc ? { description: v.desc } : {}), ...(globalThis.__vsw ? { hardwareAcceleration: 'prefer-software' } : {}) }); /* __vsw: solo para el emulador, cuyo decodificador del anfitrión se cae */
const STATS = { re: 0, sw: false, rd: 0, gpu: 0, enc: 0 };
class Reader { // hacia adelante: devuelve el cuadro que se ve en el tiempo t (en segundos del archivo)
  constructor(src) { this.s = src; this.v = src.meta.video; this.q = []; this.cur = null; this.err = null; this.end = false; this.dec = null; }
  async open(t0) { const S = this.v.samples; let i = 0; for (let k = 0; k < S.length; k++) if (S[k].k && S[k].t <= t0 + 1e-3) i = k; this.i = i; this.last = performance.now(); const dec = this.dec = new VideoDecoder({ output: f => { if (this.dec !== dec) { f.close(); return; } this.q.push(f); this.last = performance.now(); }, error: e => { if (this.dec === dec) this.err = e; } }); dec.configure(this.sw ? { ...cfgOf(this.v), hardwareAcceleration: 'prefer-software' } : cfgOf(this.v)); }
  async recover(t) { /* el decodificador del teléfono se trabó (pasa si se le retienen cuadros): se reabre por software desde el cuadro clave anterior */ this.hw = (this.hw || 0) + 1; const soft = this.hw > 2; console.warn('video: decodificador trabado, se reabre' + (soft ? ' por software (más lento)' : '')); STATS.re++; if (soft) STATS.sw = true; for (const f of this.q) f.close(); this.q = []; try { this.dec.close(); } catch (_) { } this.sw = soft; /* primero se reabre el del teléfono (rápido); por software solo si se traba de nuevo: un 4K por software tarda más de un segundo por cuadro */ this.end = false; this.err = null; await this.open(t); }
  async feed() {
    const S = this.v.samples, a = this.i; let b = a + 1, sz = S[a].s; while (b < S.length && b - a < 4 && S[b].o === S[b - 1].o + S[b - 1].s && sz + S[b].s < 6e6) { sz += S[b].s; b++; }
    const buf = await this.s.read(S[a].o, S[b - 1].o + S[b - 1].s), o0 = S[a].o;
    for (let k = a; k < b; k++) { const q = S[k]; this.dec.decode(new EncodedVideoChunk({ type: q.k ? 'key' : 'delta', timestamp: Math.round(q.t * 1e6), duration: Math.round(q.dur * 1e6), data: buf.subarray(q.o - o0, q.o - o0 + q.s) })); }
    this.i = b;
  }
  async at(t) {
    const T = Math.round(t * 1e6), half = Math.round(.5e6 / Math.max(1, this.v.fps)); let guard = 0; this.last = performance.now(); /* el tiempo sin cuadros se cuenta desde este pedido */
    for (;;) {
      if (this.err) throw this.err; this.q.sort((x, y) => x.timestamp - y.timestamp);
      while (this.q.length && this.q[0].timestamp <= T + half) { if (this.cur) this.cur.close(); this.cur = this.q.shift(); }
      if (this.q.length || this.end) break;
      if (this.i < this.v.samples.length) { if (this.dec.decodeQueueSize > 3) await sleep(3); else await this.feed(); await sleep(0); } else { await Promise.race([this.dec.flush().catch(() => { }), sleep(4000)]); this.end = true; }
      if (performance.now() - this.last > 3500) { if (this.tries = (this.tries || 0) + 1, this.tries > 3) throw new Error('el video no se pudo leer: el decodificador del teléfono no responde'); await this.recover(t); continue; }
      if (++guard > 200000) throw new Error('el video no se pudo leer');
    }
    if (!this.cur && this.q.length) this.cur = this.q.shift();
    return this.cur;
  }
  close() { for (const f of this.q) f.close(); this.q = []; if (this.cur) this.cur.close(); this.cur = null; try { this.dec && this.dec.state !== 'closed' && this.dec.close(); } catch (_) { } }
}
class RevReader { // hacia atrás: decodifica cada grupo entre cuadros clave y lo recorre al revés
  constructor(src, maxSide) { this.s = src; this.v = src.meta.video; this.max = maxSide; this.list = []; this.g = -1; }
  async load(t) {
    const S = this.v.samples, K = []; S.forEach((q, i) => q.k && K.push(i)); let g = 0; for (let j = 0; j < K.length; j++) if (S[K[j]].t <= t + 1e-3) g = j; if (g === this.g) return; this.g = g;
    for (const f of this.list) f.b.close(); this.list = []; const a = K[g], b = g + 1 < K.length ? K[g + 1] : S.length, out = [], k = Math.min(1, this.max / Math.max(this.v.cw, this.v.ch));
    const mk = f => createImageBitmap(f, k < 1 ? { resizeWidth: Math.max(2, Math.round(f.displayWidth * k)), resizeHeight: Math.max(2, Math.round(f.displayHeight * k)) } : {}).then(b2 => ({ t: f.timestamp / 1e6, b: b2 }), () => null).finally(() => f.close()); // se copia y se suelta enseguida
    const dec = new VideoDecoder({ output: f => out.push(mk(f)), error: () => { } }); dec.configure(cfgOf(this.v));
    const buf = await this.s.read(S[a].o, S[b - 1].o + S[b - 1].s), o0 = S[a].o; for (let i = a; i < b; i++) { const q = S[i]; dec.decode(new EncodedVideoChunk({ type: q.k ? 'key' : 'delta', timestamp: Math.round(q.t * 1e6), data: buf.subarray(q.o - o0, q.o - o0 + q.s) })); }
    await dec.flush(); dec.close(); this.list = (await Promise.all(out)).filter(Boolean).sort((x, y) => x.t - y.t);
  }
  async at(t) { await this.load(t); let r = this.list[0]; for (const f of this.list) if (f.t <= t + .02) r = f; return r && r.b; }
  close() { for (const f of this.list) f.b.close(); this.list = []; }
}
async function clipAudio(c) { /* sonido del clip, con el ruido quitado si se pidió (se guarda para no repetirlo) */
  const pcm = await decodeAudio(c.src, c.a, c.b); if (!pcm || !(c.dn > 0 || c.vfx)) return pcm; const m = c.src.dnC ||= new Map(), k = c.a.toFixed(3) + '|' + c.b.toFixed(3) + '|' + (c.dn || 0) + '|' + (c.vfx || ''); if (!m.has(k)) { if (m.size > 6) m.clear(); let ch = c.dn > 0 ? denoise(pcm.ch, c.dn) : pcm.ch; if (c.vfx) ch = ch.map(x => voiceFx(x, pcm.sr, c.vfx)); m.set(k, { ...pcm, ch }); } return m.get(k); }
async function decodeAudio(src, a, b) { // PCM del tramo [a,b] del archivo
  const A = src.meta.audio; if (!A || !A.codec || typeof AudioDecoder === 'undefined') return null;
  const S = A.samples.filter(q => q.t + q.dur >= a - .05 && q.t <= b + .05); if (!S.length) return null; const parts = [];
  const dec = new AudioDecoder({ output: d => { const n = d.numberOfFrames, ch = []; for (let c = 0; c < d.numberOfChannels; c++) { const x = new Float32Array(n); d.copyTo(x, { planeIndex: c, format: 'f32-planar' }); ch.push(x); } parts.push({ t: d.timestamp / 1e6, sr: d.sampleRate, ch }); d.close(); }, error: () => { } });
  try { dec.configure({ codec: A.codec, sampleRate: A.sr, numberOfChannels: A.ch, ...(A.desc ? { description: A.desc } : {}) }); } catch (e) { return null; }
  for (let i = 0; i < S.length; i += 64) { const L = S.slice(i, i + 64), buf = await src.read(L[0].o, L[L.length - 1].o + L[L.length - 1].s), o0 = L[0].o; for (const q of L) { if (q.o < o0 || q.o + q.s > o0 + buf.length) continue; dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(q.t * 1e6), duration: Math.round(q.dur * 1e6), data: buf.subarray(q.o - o0, q.o - o0 + q.s) })); } }
  try { await dec.flush(); } catch (_) { } dec.close(); if (!parts.length) return null;
  const sr = parts[0].sr, nc = parts[0].ch.length, n = parts.reduce((x, p) => x + p.ch[0].length, 0), ch = Array.from({ length: nc }, () => new Float32Array(n)); let o = 0; for (const p of parts) { for (let c = 0; c < nc; c++) ch[c].set(p.ch[Math.min(c, p.ch.length - 1)], o); o += p.ch[0].length; }
  return { t0: parts[0].t, sr, ch };
}
const decodeFile = async ab => { const ctx = new OfflineAudioContext(2, 1, SR); return ctx.decodeAudioData(ab); };

export function mountVideo(D) { // D: sheet, closeSheet, toast, busy, bt, row, home, nat, editFrame, openPhoto, bitmap, mark, markInput, S, keep, cancelled
  const root = $('#vid'), cv = $('#vcv'), dock = $('#vdock'), tl = $('#vtl'), track = $('#vtrack'), tlab = $('#vtime'), playB = $('#vplay');
  /* la vista previa entra entera en su marco, sin recortarse (el CSS solo no alcanzaba dentro de la grilla) */
  const fitCv = () => { const b = cv.parentElement, W = cv.width, H = cv.height, bw = b.clientWidth - 16, bh = b.clientHeight; if (!W || !H || bw <= 0 || bh <= 0) return; const k = Math.min(bw / W, bh / H); cv.style.width = Math.floor(W * k) + 'px'; cv.style.height = Math.floor(H * k) + 'px'; };
  try { new ResizeObserver(fitCv).observe(cv.parentElement); new MutationObserver(fitCv).observe(cv, { attributes: true, attributeFilter: ['width', 'height'] }); } catch (e) { addEventListener('resize', fitCv); }
  let VE = null, G = null, g = null, n = 0; const boot = () => { if (VE) return; VE = new Engine(cv); G = VE.gl; g = G.g; }; /* el motor del video se crea recién al abrirlo (ahorra memoria gráfica) */ const ups = [null, null], ovT = new WeakMap(), txC = new Map();
  let lsel = null, P = null, hist = [], sel = 0, tab = 'Cortar', t = 0, playing = false, raf = 0, pmode = null, drag = null, lastNow = 0, music = null, scrollLock = 0, rid = 0, actx = null, vsrc = [], lib = null;
  const fresh = () => ({ clips: [], fmt: 'orig', z: 1, cx: .5, cy: .5, rot: 0, flip: false, kb: true, layers: [], subs: [], sub: { mode: 'linea', st: 'clasico', y: .84, size: .055 }, voices: [], fi: 0, fo: 0, music: null });
  const copy = p => ({ ...p, clips: p.clips.map(c => ({ ...c, tr: c.tr && { ...c.tr }, tin: c.tin && { ...c.tin }, tout: c.tout && { ...c.tout }, ...(c.cells ? { cells: c.cells.map(x => ({ ...x, r: [...x.r], c: x.c && { ...x.c } })) } : {}) })), layers: p.layers.map(l => ({ ...l })), subs: p.subs.map(x => ({ ...x })), sub: { ...p.sub }, voices: p.voices.map(v => ({ ...v })), music: p.music && { ...p.music } });
  const LK = (...k) => P.layers.filter(l => k.includes(l.k)), addL = l => { const x = { id: uid(), t0: 0, t1: total(), ...l }; P.layers.push(x); return x; }, delL = l => { const i = P.layers.indexOf(l); if (i >= 0) P.layers.splice(i, 1); };
  const snap = () => { hist.push(copy(P)); if (hist.length > 40) hist.shift(); $('#vundo').disabled = false; };

  // ---------- tiempos: los clips se superponen durante las transiciones ----------
  const clen = c => c.k === 'p' || c.k === 'g' ? c.d : (c.b - c.a) / c.sp;
  const trd = i => { if (!P || i <= 0 || i >= P.clips.length) return 0; const c = P.clips[i]; if (!c.tr || c.tr.k == null) return 0; return Math.min(c.tr.d, clen(c) * .45, clen(P.clips[i - 1]) * .45); };
  const starts = () => { const S = []; let s = 0; P.clips.forEach((c, i) => { if (i) s -= trd(i); S.push(s); s += clen(c); }); return S; };
  const total = () => { if (!P || !P.clips.length) return 0; const S = starts(), i = S.length - 1; return S[i] + clen(P.clips[i]); };
  const startOf = i => starts()[i] || 0;
  const locate = tt => { const S = starts(); let i = 0; while (i + 1 < S.length && S[i + 1] <= tt + 1e-9) i++; const c = P.clips[i], r = { c, i, st: S[i], lt: clamp(tt - S[i], 0, clen(c)) }; const d = trd(i); if (d > 0 && tt < S[i] + d) { const pc = P.clips[i - 1]; r.prev = { c: pc, lt: clamp(tt - S[i - 1], 0, clen(pc)), p: clamp((tt - S[i]) / d, 0, 1), k: c.tr.k }; } return r; };
  const srcT = (c, lt) => c.rev ? c.b - lt * c.sp : c.a + lt * c.sp;
  const base = c => c.k === 'v' ? [c.src.meta.video.w, c.src.meta.video.h] : [c.src.w, c.src.h]; // collage ('g'): src = {w, h}
  const upr = c => { const [w, hh] = base(c); return P.rot % 180 ? [hh, w] : [w, hh]; };
  const aspect = () => { const c = P.clips[0]; if (!c) return 1; const [w, hh] = upr(c); return FMT[P.fmt] || w / hh; };
  const dims = Q => { const c = P.clips[0]; if (!c) return [2, 2]; const [w, hh] = upr(c), ar = aspect(), s = Math.min(Q, Math.min(w, hh)); let W, H; if (ar >= 1) { H = s; W = s * ar; } else { W = s; H = s / ar; } return [Math.max(2, Math.round(W / 2) * 2), Math.max(2, Math.round(H / 2) * 2)]; };
  const crop = (c, lt) => { const [uw, uh] = upr(c), ar = aspect(), ur = uw / uh; let cw = 1, ch = 1; if (ur > ar) cw = ar / ur; else ch = ur / ar; const so = stabAt(c, lt), tk = trkAt(c, lt), z = (c.z ?? P.z) * (c.k === 'p' && P.kb && !c.frz ? 1 + .1 * lt / Math.max(.1, clen(c)) : 1) * so[2]; cw /= z; ch /= z; return { x: clamp((tk ? tk[0] : (c.cx ?? P.cx)) + so[0] - cw / 2, 0, 1 - cw), y: clamp((c.cy ?? P.cy) + so[1] - ch / 2, 0, 1 - ch), w: cw, h: ch }; };
  const trkAt = (c, lt) => { const st = c.k === 'v' && c.trk; if (!st) return null; const q = clamp((srcT(c, lt) - st.s0) / st.dt, 0, st.x.length - 1), i = Math.floor(q), f = q - i, j = Math.min(st.x.length - 1, i + 1); return [st.x[i] * (1 - f) + st.x[j] * f, st.y[i] * (1 - f) + st.y[j] * f]; }; /* reencuadre automático: el centro sigue a la persona */
  const stabAt = (c, lt) => { const st = c.k === 'v' && c.stab; if (!st) return [0, 0, 1]; const q = clamp((srcT(c, lt) - st.s0) / st.dt, 0, st.x.length - 1), i = Math.floor(q), f = q - i, j = Math.min(st.x.length - 1, i + 1); return [st.x[i] * (1 - f) + st.x[j] * f, st.y[i] * (1 - f) + st.y[j] * f, st.z]; }; /* estabilizar: el recorte sigue al temblor para cancelarlo */ // cada clip puede tener su propio encuadre (c.cx, c.cy, c.z)
  const mat = (c, lt, raw) => { const r = crop(c, lt); return M.chain(RM[raw && c.k === 'v' ? c.src.meta.video.rot : 0], RM[P.rot], P.flip ? FL : M.id(), M.aff(r.w, 0, 0, r.h, r.x, r.y)); };
  const fadeK = tt => { const T = total(); let k = 1; if (P.fi > 0) k = Math.min(k, tt / P.fi); if (P.fo > 0) k = Math.min(k, (T - 1 / 30 - tt) / P.fo); return clamp(k, 0, 1); }; // el último cuadro queda del todo en el color
  const zoneBoxes = (z, tt) => { if (!z.track) return z.r; const T = z.track; if (!T.length) return []; let i = 0; while (i < T.length - 1 && T[i + 1].t <= tt) i++; const a = T[i], b = T[Math.min(T.length - 1, i + 1)]; if (a === b || a.r.length !== b.r.length || b.t <= a.t) return (Math.abs(tt - a.t) <= Math.abs(tt - b.t) ? a : b).r; const k = clamp((tt - a.t) / (b.t - a.t), 0, 1), B = [...b.r].sort((x, y) => x.x - y.x); return [...a.r].sort((x, y) => x.x - y.x).map((q, j) => ({ x: q.x + (B[j].x - q.x) * k, y: q.y + (B[j].y - q.y) * k, rx: Math.max(q.rx, B[j].rx), ry: Math.max(q.ry, B[j].ry) })); };

  // ---------- un cuadro: fuente → encuadre → transición → efectos → tapar → textos → subtítulos → fundido ----------
  const upload = (src, w, hh, slot = 0) => { let u = ups[slot]; if (!u || !u.t || u.w !== w || u.h !== hh) { G.del(u); u = ups[slot] = G.tex(w, hh); } g.bindTexture(g.TEXTURE_2D, u.t); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, src); g.generateMipmap(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); return u; };
  const bmpTex = s => s.tex && s.tex.t ? s.tex : (s.tex = G.tex(s.w, s.h, s.bmp, true));
  // ---------- collage de videos y fotos: cada recuadro muestra su foto o su video (los videos se repiten si son más cortos) ----------
  const cellT = (x, lt) => { const L2 = clen(x.c); return srcT(x.c, L2 > .05 ? lt % L2 : 0); };
  const cellRect = (g0, j) => { const [x, y, w, hh] = g0.cells[j].r, gp = g0.gap || 0, W = g0.src.w, H = g0.src.h, m = Math.min(W, H) * gp; return [x + (x <= 1e-3 ? m / W : m / 2 / W), y + (y <= 1e-3 ? m / H : m / 2 / H), w - (x <= 1e-3 ? m / W : m / 2 / W) - (x + w >= 1 - 1e-3 ? m / W : m / 2 / W), hh - (y <= 1e-3 ? m / H : m / 2 / H) - (y + hh >= 1 - 1e-3 ? m / H : m / 2 / H)]; };
  const cellMat = (g0, j, raw) => { const x = g0.cells[j], [rx, ry, rw, rh] = cellRect(g0, j), [bw, bh] = base(x.c), rot = raw && x.c.k === 'v' ? x.c.src.meta.video.rot : 0, up = rot % 180 ? [bh, bw] : [bw, bh];
    const ca = rw * g0.src.w / (rh * g0.src.h), sa = up[0] / up[1]; let cw = 1, ch = 1; if (x.fit) { if (sa > ca) ch = sa / ca; else cw = ca / sa; } else if (sa > ca) cw = ca / sa; else ch = sa / ca; const z = x.z || 1; cw /= z; ch /= z;
    const cx = cw > 1 ? (1 - cw) / 2 : clamp((x.ox ?? .5) - cw / 2, 0, 1 - cw), cy = ch > 1 ? (1 - ch) / 2 : clamp((x.oy ?? .5) - ch / 2, 0, 1 - ch);
    return M.chain(RM[rot], M.aff(cw, 0, 0, ch, cx, cy), M.aff(1 / rw, 0, 0, 1 / rh, -rx / rw, -ry / rh)); };
  const hex3 = c => { const v = parseInt((c || '#ffffff').slice(1), 16); return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255]; };
  async function gridTex(g0, lt, texOfCell, raw) { // arma el collage en una textura del tamaño del collage
    const W = g0.src.w, H = g0.src.h; let a = G.tmp(W, H); G.draw(VE.P('vfill'), a, { uC: hex3(g0.bg) });
    for (let j = 0; j < g0.cells.length; j++) { const x = g0.cells[j]; if (!x.c) continue; const tx = await texOfCell(x, j); if (!tx) continue; const b = G.tmp(W, H); G.draw(VE.P('vcell'), b, { uSrc: tx, uPrev: a, uM: cellMat(g0, j, raw), uR: cellRect(g0, j), uRad: (g0.rad || 0) * Math.min(W, H) / H * .5, uAsp: W / H }); G.rel(a); a = b; }
    return a;
  }
  const gridPreview = g0 => { let out = null; const W = g0.src.w, H = g0.src.h; let a = G.tmp(W, H); G.draw(VE.P('vfill'), a, { uC: hex3(g0.bg) }); // sincrónico, para la vista previa
    g0.cells.forEach((x, j) => { if (!x.c) return; const tx = x.c.k === 'v' ? elTex(x.c, 2 + j) : bmpTex(x.c.src); if (!tx) return; const b = G.tmp(W, H); G.draw(VE.P('vcell'), b, { uSrc: tx, uPrev: a, uM: cellMat(g0, j, false), uR: cellRect(g0, j), uRad: (g0.rad || 0) * Math.min(W, H) / H * .5, uAsp: W / H }); G.rel(a); a = b; });
    if (g0.ptex && g0.ptex.t && (g0.ptex.w !== W || g0.ptex.h !== H)) { G.del(g0.ptex); g0.ptex = null; } if (!g0.ptex || !g0.ptex.t) g0.ptex = G.tex(W, H); G.draw(VE.P('vwarp'), g0.ptex, { uSrc: a, uA: M.id() }); G.rel(a); return g0.ptex; };
  const ovTex = v => { let x = ovT.get(v); if (!x || !x.t) { x = G.tex(v.bmp.width, v.bmp.height, v.bmp, true); ovT.set(v, x); } return x; };
  const op1 = (o, a, W, H) => { const ref = { id: 'vf' + (++n), tex: a, w: W, h: H }, l = VE.mkLayer(ref, '', { x: W / 2, y: H / 2, base: true }); VE.state = { W, H, active: 0, mask: null, layers: [l] }; const b = G.tmp(W, H); VE.renderOp({ ...o, noMask: true, stroke: null }, l, b, [0, 0, 1, 1], true); G.rel(a); for (const [k, v] of VE.cache) if (k.startsWith(ref.id + ':')) { G.del(v); VE.cache.delete(k); } return b; };
  const mkC = new Map(), maskTex = (mk, q) => { /* máscara del cuadro q (se sube una sola vez por cuadro) */ const key = mk.m[q]; let x = mkC.get(key); if (x && x.t) return x; if (mkC.size > 12) { for (const [k, v] of mkC) { G.del(v); mkC.delete(k); if (mkC.size <= 8) break; } } const d = new Uint8Array(mk.w * mk.h * 4); for (let i = 0; i < mk.w * mk.h; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = key[i]; d[i * 4 + 3] = 255; } x = G.tex(mk.w, mk.h, d); mkC.set(key, x); return x; };
  const patchC = new WeakMap(), patchTex = F => { let x = patchC.get(F); if (!x || !x.t) { const w = F.c.width, hh = F.c.height, c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'); g.drawImage(F.c, 0, 0); const d = g.getImageData(0, 0, w, hh).data, u = new Uint8Array(d.length); for (let i = 0; i < d.length; i += 4) { const k = d[i + 3] / 255; u[i] = d[i] * k; u[i + 1] = d[i + 1] * k; u[i + 2] = d[i + 2] * k; u[i + 3] = d[i + 3]; } x = G.tex(w, hh, u); patchC.set(F, x); } return x; }; /* con alfa premultiplicado, como espera la mezcla */
  const KP = ['x', 'y', 'size', 'rot', 'osc', 'orot', 'ox', 'oy', 'op'];
  const kfAt = (l, tt) => { /* puntos clave: entre dos puntos se pasa de a poco (con suavizado) */ const K = l.kf; let i = 0; while (i < K.length && K[i].t <= tt) i++; const A = K[Math.max(0, i - 1)], B2 = K[Math.min(K.length - 1, i)]; let f = A === B2 ? 0 : clamp((tt - A.t) / Math.max(1e-3, B2.t - A.t), 0, 1); f = f * f * (3 - 2 * f); const o = { ...l }; for (const k of KP) { const a = A[k] ?? l[k], b = B2[k] ?? l[k]; if (a != null && b != null) o[k] = a + (b - a) * f; } if (o.size != null) o.size = Math.round(o.size * 2000) / 2000; return o; };
  const kfPut = (l, tt) => { /* guarda cómo está la capa ahora como punto clave en este momento */ l.kf ||= []; let k = l.kf.find(q => Math.abs(q.t - tt) < .08); if (!k) { k = { t: tt }; l.kf.push(k); l.kf.sort((a, b) => a.t - b.t); } for (const p of KP) if (l[p] != null) k[p] = l[p]; return k; };
  const pass = (a, W, H, prog, u) => { const b = G.tmp(W, H); G.draw(VE.P(prog), b, { uSrc: a, ...u }); G.rel(a); return b; };
  const txTex = (it, W, H, hl, sub) => { // textos ya dibujados, guardados por contenido y tamaño
    const st = sub ? { ...it, st: P.sub.st, size: P.sub.size } : it, key = `${st.s}|${st.st}|${st.size}|${st.color || ''}|${W}x${H}|${hl}`; let x = txC.get(key);
    if (!x || !x.tex.t) { const c = textCanvas(st, W, H, hl); x = { tex: G.tex(c.width, c.height, c, false), w: c.width, h: c.height, used: 0 }; c.width = c.height = 1; txC.set(key, x); }
    x.used = n; if (txC.size > 60) for (const [k, v] of txC) if (n - v.used > 30) { G.del(v.tex); txC.delete(k); } return x;
  };
  const drawItem = (a, W, H, tex, cw, chh, Px, Py, Cx, Cy, an) => { if (an.k <= .001 || an.s <= .001) return a; const m = M.chain(M.S(1 / cw, 1 / chh), M.T(Cx, Cy), M.S(1 / an.s, 1 / an.s), M.R(-an.r), M.T(-Px - an.dx * W, -Py - an.dy * H), M.S(W, H)); return pass(a, W, H, 'vovera', { uO: tex, uM: m, uK: an.k, uRev: an.rev >= 1 ? 2 : an.rev }); };
  const pvT = (l, tt) => { const L2 = clen(l.c); return srcT(l.c, L2 > .05 ? Math.max(0, tt - l.t0) % L2 : 0); };
  const pvTex = (l, tt) => l.c.k === 'p' ? bmpTex(l.c.src) : elTex(l.c, 60 + P.layers.indexOf(l));
  function subAt(tt) { for (const it of P.subs) if (tt >= it.t0 && tt < it.t1) return it; return null; }
  function drawLayer(l0, a, W, H, tt, o) { // dibuja una capa sobre a y devuelve el resultado
    const l = l0.kf && l0.kf.length ? kfAt(l0, tt) : l0;
      if (l.k === 'fx') { if (o.fx !== false) a = op1(l.op.kind === 'art' ? { ...l.op, p: { ...l.op.p, t: tt } } : l.op, a, W, H); }
      else if (l.k === 'mo') { if (o.fx !== false) a = pass(a, W, H, l.e >= 18 ? 'vmom2' : 'vmom', { uE: l.e, uP: Math.min(1, Math.max(0, (tt - l.t0) / Math.max(.05, l.t1 - l.t0))), uF: l.f ?? .8, uT: tt, uAsp: W / H }); }
      else if (l.k === 'hide' && l.mode === 3) { if (l.fill && l.fill.c) { const F = l.fill, pt = patchTex(F), r = F.r; if (F.ib) { const M = F.mv && simAt(F.mv, tt); let fw = [1, 0, 0], fv = [0, 1, 0], iw2 = [1, 0, 0], iv = [0, 1, 0]; if (M) { const mw = F.mv.mw || 1, mh = F.mv.mh || 1, d = M[0] * M[0] + M[1] * M[1], a2 = M[0] / d, b2 = -M[1] / d, tx2 = -(a2 * M[2] - b2 * M[3]), ty2 = -(b2 * M[2] + a2 * M[3]); fw = [M[0], -M[1] * mh / mw, M[2] / mw]; fv = [M[1] * mw / mh, M[0], M[3] / mh]; iw2 = [a2, -b2 * mh / mw, tx2 / mw]; iv = [b2 * mw / mh, a2, ty2 / mh]; } /* el parche se mueve, gira y se acerca con el paisaje */ let ib = F.ib; if (F.tb) { const T = F.tb, n = T.c.length, q = clamp((tt - T.t0) / T.dt, 0, n - 1), i = Math.floor(q), f = q - i, j = Math.min(n - 1, i + 1), cx = T.c[i][0] * (1 - f) + T.c[j][0] * f, cy = T.c[i][1] * (1 - f) + T.c[j][1] * f; ib = [(cx - T.hw - r[0]) / r[2], (cy - T.hh - r[1]) / r[3], 2 * T.hw / r[2], 2 * T.hh / r[3]]; } /* solo se borra donde está el objeto en este momento */ a = pass(a, W, H, 'vpatch', { uO: pt, uR: r, uI: ib, uF: F.fe, uA: iw2, uB: iv, uC: fw, uD: fv }); } else a = drawItem(a, W, H, pt, pt.w, pt.h, (r[0] + r[2] / 2) * W, (r[1] + r[3] / 2) * H, pt.w / 2, pt.h / 2, { s: r[2] * W / pt.w, r: 0, k: 1, dx: 0, dy: 0, rev: 1 }); } } /* borrar objeto: se pega el fondo calculado */
      else if (l.k === 'hide') { if (o.hides !== false) { const r = zoneBoxes(l, tt); if (r.length) a = op1({ kind: 'privado', p: { r: r.slice(0, 16), mode: l.mode, px: .006 + l.f * .03, blur: .004 + l.f * .02 } }, a, W, H); } }
      else if (o.ov !== false && l.k === 'ov') { const an = animAt(l, tt), [px, py] = l.piv || [.5, .5]; a = drawItem(a, W, H, ovTex(l0), W, H, (px + (l.ox || 0)) * W, (py + (l.oy || 0)) * H, px * W, py * H, l.osc || l.orot ? { ...an, s: an.s * (l.osc || 1), r: an.r + (l.orot || 0) * Math.PI / 180 } : an); }
      else if (o.ov !== false && l.k === 'pv') { let tx = o.pv ? o.pv.get(l0) : pvTex(l0, tt), kt = null; if (tx && l.c.mk) { const mk = l.c.mk, s2 = l.c.k === 'v' ? pvT(l0, tt) : 0, q = clamp(Math.round((s2 - mk.s0) / mk.dt), 0, mk.m.length - 1), mt = maskTex(mk, q); kt = G.tmp(tx.w, tx.h); G.draw(VE.P('vmaska'), kt, { uSrc: tx, uM: mt }); tx = kt; } /* fondo quitado con IA */ if (tx && l.key) { const k2 = G.tmp(tx.w, tx.h); G.draw(VE.P('vkey'), k2, { uSrc: tx, uC: l.key.c, uT: l.key.t, uS: l.key.s }); if (kt) G.rel(kt); kt = tx = k2; } /* pantalla verde */ if (tx) { const an = animAt(l, tt), sc = l.fill ? Math.max(W / tx.w, H / tx.h) * (l.size || 1) : (l.size || .4) * W / tx.w; a = drawItem(a, W, H, tx, tx.w, tx.h, l.x * W, l.y * H, tx.w / 2, tx.h / 2, { ...an, s: an.s * sc, r: an.r + (l.rot || 0) * Math.PI / 180, k: an.k * (l.op ?? 1) }); } if (kt) G.rel(kt); }
      else if (o.ov !== false && l.k === 'text') { const x = txTex(l, W, H, -1), an = animAt(l, tt); a = drawItem(a, W, H, x.tex, x.w, x.h, l.x * W, l.y * H, x.w / 2, x.h / 2, l.rot ? { ...an, r: an.r + l.rot * Math.PI / 180 } : an); }
    return a;
  }
  function frame(src, A, W, H, tt, o = {}, tr = null) {
    let a = G.tmp(W, H); G.draw(VE.P('vwarp'), a, { uSrc: src, uA: A }); const Lf = o.fade === false ? null : locate(tt);
    const cfade = (x, c, lt) => { if (!c) return x; const d = clen(c); let kc = 1; if (c.fi > 0) kc = Math.min(kc, lt / c.fi); if (c.fo > 0) kc = Math.min(kc, (d - 1 / 30 - lt) / c.fo); kc = clamp(kc, 0, 1); return kc < 1 ? pass(x, W, H, 'vfade', { uK: kc, uC: c.fcol === 'w' ? [1, 1, 1] : [0, 0, 0] }) : x; }; /* cada clip hace su fundido antes de mezclarse con el otro en una transición */
    if (Lf) a = cfade(a, Lf.c, Lf.lt);
    if (Lf && (Lf.c.tin || Lf.c.tout)) { /* entrada y salida del clip: una transición desde o hacia un color */ const c = Lf.c, d = clen(c), mk = () => { const q = G.tmp(W, H); G.draw(VE.P('vfill'), q, { uC: c.tcol === 'w' ? [1, 1, 1] : [0, 0, 0] }); return q; };
      const tw = (A2, B2, p2, k2) => { const r = G.tmp(W, H); G.draw(VE.P(k2 >= 32 ? 'vtrans2' : 'vtrans'), r, { uA: A2, uB: B2, uP: p2, uK: k2, uAsp: W / H }); return r; };
      if (c.tin && Lf.lt < c.tin.d && !Lf.prev) { const q = mk(), r = tw(q, a, clamp(Lf.lt / c.tin.d, 0, 1), c.tin.k); G.rel(q, a); a = r; }
      if (c.tout && d - Lf.lt < c.tout.d) { const q = mk(), r = tw(a, q, clamp(1 - (d - 1 / 30 - Lf.lt) / c.tout.d, 0, 1), c.tout.k); G.rel(q, a); a = r; } }
    if (tr) { let b = G.tmp(W, H); G.draw(VE.P('vwarp'), b, { uSrc: tr.src, uA: tr.A }); if (Lf && Lf.prev) b = cfade(b, Lf.prev.c, Lf.prev.lt); const c = G.tmp(W, H); G.draw(VE.P(tr.k >= 32 ? 'vtrans2' : 'vtrans'), c, { uA: b, uB: a, uP: tr.p, uK: tr.k, uAsp: W / H }); G.rel(a, b); a = c; }
    for (const l of P.layers) { // capas en orden: cada una se dibuja sobre lo de abajo (un filtro afecta a todo lo que tiene debajo)
      if (tt < l.t0 - 1e-3 || tt > l.t1 + 1e-3) continue;
      const inA = l.tin && tt < l.t0 + l.tin.d, outA = l.tout && tt > l.t1 - l.tout.d; let bef = null; if (inA || outA) { bef = G.tmp(W, H); G.draw(VE.P('vwarp'), bef, { uSrc: a, uA: M.id() }); } /* entrada y salida de la capa: una transición entre lo de abajo sin la capa y con la capa */
      a = drawLayer(l, a, W, H, tt, o);
      if (bef) { const k2 = inA ? l.tin.k : l.tout.k, p2 = inA ? clamp((tt - l.t0) / l.tin.d, 0, 1) : clamp(1 - (l.t1 - tt) / l.tout.d, 0, 1), r = G.tmp(W, H); G.draw(VE.P(k2 >= 32 ? 'vtrans2' : 'vtrans'), r, inA ? { uA: bef, uB: a, uP: p2, uK: k2, uAsp: W / H } : { uA: a, uB: bef, uP: p2, uK: k2, uAsp: W / H }); G.rel(a, bef); a = r; }
    }

    if (o.ov !== false) {


      const sb = subAt(tt);
      if (sb) { const ws = wordTimes(sb); let it = sb, hl = -1, wi = ws.findIndex(w => tt < w.t1); if (wi < 0) wi = ws.length - 1; const g0 = Math.floor(wi / 3) * 3; if (P.sub.mode === 'karaoke') hl = wi; else if (P.sub.mode === 'palabras') it = { ...sb, s: ws.slice(g0, g0 + 3).map(w => w.s).join(' ') }; const x = txTex(it, W, H, hl, true), pop = P.sub.mode === 'palabras' ? 1 + .08 * Math.max(0, 1 - (tt - (ws[g0] || sb).t0) * 8) : 1; a = drawItem(a, W, H, x.tex, x.w, x.h, .5 * W, P.sub.y * H, x.w / 2, x.h / 2, { dx: 0, dy: 0, s: pop, r: 0, k: 1, rev: 1 }); }
      if (o.mark) a = pass(a, W, H, 'vover', { uO: ovTex(o.mark), uK: 1 });
    }
        const k = o.fade === false ? 1 : fadeK(tt); if (k < 1) a = pass(a, W, H, 'vfade', { uK: k, uC: P.fcol === 'w' ? [1, 1, 1] : [0, 0, 0] });
    return a;
  }
  const toCanvas = (a, W, H) => { if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; fitCv(); } G.draw(VE.P('copy'), null, { uSrc: a, uRegion: [0, 0, 1, 1] }); };
  const readTex = (a, W, H) => ({ px: G.read(a), w: W, h: H });

  // ---------- vista previa ----------
  const PQ = () => Math.min(720, Math.max(360, Math.round(Math.min(innerWidth, innerHeight) * (devicePixelRatio || 1) * .9)));
  const elTex = (c, slot) => { const e = c.src.el; if (e.readyState < 2 || !e.videoWidth) return null; return upload(e, e.videoWidth, e.videoHeight, slot); };
  let prevTex = null; // cuadro congelado del clip que sale durante una transición en la vista previa
  function draw() {
    if (!P || !P.clips.length || root.hidden) return; const L = locate(t); if (!L) return; const c = L.c, [W, H] = dims(PQ()); const tex = c.k === 'v' ? elTex(c, 0) : c.k === 'g' ? gridPreview(c) : bmpTex(c.src); if (!tex) return; let tr = null;
    if (L.prev) { const pc = L.prev.c, pt = pc.k === 'p' ? bmpTex(pc.src) : pc.k === 'g' ? gridPreview(pc) : pc.k === 'v' && pc.src.el !== c.src.el && pc.src.el.readyState >= 2 ? elTex(pc, 1) : prevTex && prevTex.t ? prevTex : null; if (pt) tr = { src: pt, A: mat(pc, L.prev.lt, false), p: L.prev.p, k: L.prev.k }; }
    n++; const a = frame(tex, mat(c, L.lt, false), W, H, t, {}, tr); toCanvas(a, W, H); G.rel(a); edgeMarks(c);
  }
  let marks = null, markKey = '';
  function edgeMarks(c) { /* indicadores blancos en los bordes del collage que se pueden arrastrar, como en el collage de fotos */
    const on = tab === 'Collage' && c && c.k === 'g'; if (!on) { if (marks) { marks.remove(); marks = null; markKey = ''; } return; }
    const box = cv.parentElement, R = cv.getBoundingClientRect(), B = box.getBoundingClientRect(), seen = new Set(), M2 = [];
    for (const x of c.cells) for (const ax of [0, 1]) for (const v of [x.r[ax], x.r[ax] + x.r[ax + 2]]) { if (v < .01 || v > .99) continue; const m = x.r[1 - ax] + x.r[3 - ax] / 2, k = ax + ':' + v.toFixed(3) + ':' + m.toFixed(2); if (seen.has(k)) continue; seen.add(k); M2.push([ax, v, m]); }
    const key = R.left + ',' + R.top + ',' + R.width + ',' + R.height + '|' + M2.map(q => q.join(',')).join(';'); if (key === markKey && marks && marks.isConnected) return; markKey = key;
    if (!marks) { marks = document.createElement('div'); marks.style.cssText = 'position:absolute;inset:0;pointer-events:none'; } box.append(marks); marks.replaceChildren();
    for (const [ax, v, m] of M2) { const d = document.createElement('div'), px = R.left - B.left + (ax === 0 ? v : m) * R.width, py = R.top - B.top + (ax === 0 ? m : v) * R.height, w = ax === 0 ? 7 : 34, hh = ax === 0 ? 34 : 7; d.style.cssText = `position:absolute;left:${px - w / 2}px;top:${py - hh / 2}px;width:${w}px;height:${hh}px;border-radius:4px;background:#fff;box-shadow:0 0 5px #000a`; marks.append(d); }
  }
  const keepPrev = () => { const u = ups[1]; if (!u || !u.t) return; if (!prevTex || !prevTex.t || prevTex.w !== u.w || prevTex.h !== u.h) { G.del(prevTex); prevTex = G.tex(u.w, u.h); } G.draw(VE.P('vwarp'), prevTex, { uSrc: u, uA: M.id() }); G.mips(prevTex); };
  const showTime = () => { tlab.textContent = `${fmtT(t)} / ${fmtT(total())}`; };
  const syncScroll = () => { scrollLock = 2; tl.scrollLeft = t * PPS; };
  const seekEl = (e, s) => new Promise(r => { if (Math.abs(e.currentTime - s) < .02 && e.readyState >= 2) return r(); const done = () => r(); e.addEventListener('seeked', done, { once: true }); setTimeout(done, 1500); e.currentTime = s; });
  async function seek(tt, keepScroll) {
    if (!P || !P.clips.length) return; t = clamp(tt, 0, Math.max(0, total() - .001)); showTime(); if (!keepScroll) syncScroll(); const L = locate(t), my = ++rid;
    ensureEl(L.c); if (L.prev) ensureEl(L.prev.c); P.clips.forEach((q, j) => { if (j < L.i - 1 || j > L.i + 1) unloadEl(q); }); /* solo quedan cargados los reproductores de alrededor */
    if (L.prev && L.prev.c.k === 'v') { await seekEl(L.prev.c.src.el, srcT(L.prev.c, L.prev.lt)); if (my !== rid) return; elTex(L.prev.c, 1); keepPrev(); }
    if (L.c.k === 'v') await seekEl(L.c.src.el, srcT(L.c, L.lt));
    await Promise.all(P.layers.filter(l => l.k === 'pv' && l.c.k === 'v' && t >= l.t0 && t <= l.t1).map(l => { ensureEl(l.c); return seekEl(l.c.src.el, pvT(l, t)); }));
    if (L.c.k === 'g') await Promise.all(L.c.cells.filter(x => x.c && x.c.k === 'v').map(x => seekEl(x.c.src.el, cellT(x, L.lt)))); if (my === rid) draw();
  }
  let dnNode = null, dnT = 0, recOn = false;
  async function dnPlay(c, lt) { /* vista previa del sonido sin ruido: se toca el sonido ya limpio en vez del del reproductor */
    if (dnNode) { try { dnNode.stop(); } catch (_) { } dnNode = null; } if (recOn || !(c && c.k === 'v' && (c.dn > 0 || c.vfx) && c.vol > 0 && !c.rev && c.src.meta.audio)) return; const my = c; const pcm = await clipAudio(c).catch(() => null); if (!pcm || !playing || locate(t).c !== my) return;
    actx ||= new AudioContext(); actx.resume(); const b = actx.createBuffer(pcm.ch.length, pcm.ch[0].length, pcm.sr); pcm.ch.forEach((x, i) => b.copyToChannel(x, i)); const s = actx.createBufferSource(), gn = actx.createGain(); s.buffer = b; s.playbackRate.value = c.sp; gn.gain.value = c.vol; s.connect(gn).connect(actx.destination); const off = Math.max(0, srcT(c, clamp(t - locate(t).st, 0, clen(c))) - pcm.t0); s.start(0, off); dnNode = s; }
  function stopMedia() { if (dnNode) { try { dnNode.stop(); } catch (_) { } dnNode = null; } for (const l of P ? P.layers : []) if (l.k === 'pv' && l.c.k === 'v') l.c.src.el.pause(); for (const c of P ? P.clips : []) { if (c.k === 'v') c.src.el.pause(); if (c.k === 'g') for (const x of c.cells) if (x.c && x.c.k === 'v') x.c.src.el.pause(); } if (music) music.pause(); for (const s of vsrc) try { s.stop(); } catch (_) { } vsrc = []; }
  function play() {
    if (!P || !P.clips.length) return; if (t >= total() - .05) t = 0; playing = true; playB.innerHTML = icon('pause'); let cur = -1, stuck = 0, wait = 0; lastNow = performance.now();
    const startClip = L => { if (L.prev && L.prev.c.k === 'v' && cur >= 0) { elTex(L.prev.c, 1); keepPrev(); } for (const c of P.clips) { if (c.k === 'v' && c !== L.c && !(L.prev && L.prev.c === c && c.src.el !== L.c.src.el)) c.src.el.pause(); if (c.k === 'g' && c !== L.c) for (const x of c.cells) if (x.c && x.c.k === 'v') x.c.src.el.pause(); } cur = L.i; const c = L.c;
      if (c.k === 'g') for (const x of c.cells) if (x.c && x.c.k === 'v') { const e = x.c.src.el; e.currentTime = cellT(x, L.lt); e.playbackRate = x.c.sp; e.volume = clamp(x.c.vol, 0, 1); e.muted = x.c.vol <= 0; e.play().catch(() => { }); } if (c.k === 'v') { const e = c.src.el; e.currentTime = srcT(c, L.lt); e.playbackRate = c.rev ? 1 : c.sp; e.volume = clamp(c.vol, 0, 1); e.muted = c.vol <= 0 || c.rev || c.dn > 0 || !!c.vfx || recOn; if (!c.rev) e.play().catch(() => { }); } dnPlay(c, L.lt); };
    if (P.voices.length && !recOn) { actx ||= new AudioContext(); actx.resume(); for (const v of P.voices) { const s = actx.createBufferSource(), gn = actx.createGain(); s.buffer = v.buf; s.connect(gn).connect(actx.destination); const D2 = v.len || (v.buf.duration - (v.off || 0)), off = t - v.t0; if (off < D2) { const t0a = actx.currentTime + Math.max(0, -off), at = x => t0a + Math.max(0, x - Math.max(0, off)), lv = x => v.vol * (v.fi > 0 ? Math.min(1, x / v.fi) : 1) * (v.fo > 0 ? Math.min(1, (D2 - x) / v.fo) : 1); gn.gain.setValueAtTime(lv(Math.max(0, off)), t0a); if (v.fi > 0 && off < v.fi) gn.gain.linearRampToValueAtTime(v.vol, at(v.fi)); if (v.fo > 0) { gn.gain.setValueAtTime(lv(Math.max(off, D2 - v.fo)), at(Math.max(off, D2 - v.fo))); gn.gain.linearRampToValueAtTime(0, at(D2)); } s.start(t0a, (v.off || 0) + Math.max(0, off), Math.max(.01, D2 - Math.max(0, off))); vsrc.push(s); } } }
    const tick = now => {
      if (!playing) return; const dt = (now - lastNow) / 1000; lastNow = now; const L = locate(t);
      if (L.i !== cur) { ensureEl(L.c); startClip(L); }
      { const nx = P.clips[L.i + 1]; if (nx && nx.k === 'v' && nx.src.el !== L.c.src.el && startOf(L.i + 1) - t < 1.5) { ensureEl(nx); const e = nx.src.el; if (e.paused && !e.seeking && Math.abs(e.currentTime - srcT(nx, 0)) > .1) e.currentTime = srcT(nx, 0); } /* el clip que viene ya queda listo en su lugar */
        P.clips.forEach((q, j) => { if (j < L.i - 1 || j > L.i + 1) unloadEl(q); }); }
      if (music && P.music) { const m = P.music, on = t >= (m.t0 || 0) && t < (m.t1 ?? 1e9); const mEnd = m.to > 0 ? m.to : (m.dur || 1), mSeg = Math.max(.1, mEnd - m.from); if (on && music.paused) { music.currentTime = m.from + (t - (m.t0 || 0)) % mSeg; music.play().catch(() => { }); } if (on && !music.paused && music.currentTime >= mEnd - .03) music.currentTime = m.from; else if (!on && !music.paused) music.pause(); if (on) { const e0 = t - (m.t0 || 0), e1 = (m.t1 ?? total()) - t; music.volume = clamp(m.vol * (m.fi > 0 ? Math.min(1, e0 / m.fi) : 1) * (m.fo2 > 0 ? Math.min(1, e1 / m.fo2) : 1), 0, 1); } }
      const c = L.c; if (c.k === 'v' && !c.rev) { const e = c.src.el; if (e.readyState >= 1 && !e.seeking && (e.currentTime < c.a - .3 || e.currentTime > c.b + .3)) { e.currentTime = srcT(c, clamp(t - L.st, 0, clen(c))); stuck++; } /* el reproductor se fue a otra parte del video (se recargó): vuelve al tramo */ if (e.paused && !e.ended && e.readyState >= 2) e.play().catch(() => { }); if (e.readyState < 2 && ++wait > 45) { t += dt; } else if (e.readyState >= 2) wait = 0; if (e.readyState < 2 && wait > 45) { } else t = L.st + clamp((e.currentTime - c.a) / c.sp, 0, clen(c)); if (e.currentTime >= c.b - .02 || e.ended) t = L.st + clen(c) + 1e-4; } else { t += dt; if (c.k === 'g') for (const x of c.cells) if (x.c && x.c.k === 'v') { const e = x.c.src.el, want = cellT(x, clamp(t - L.st, 0, clen(c))); if (Math.abs(e.currentTime - want) > .3 && !e.seeking) e.currentTime = want; if (e.paused) e.play().catch(() => { }); } if (c.k === 'v') { const e = c.src.el; if (!e.seeking) e.currentTime = srcT(c, clamp(t - L.st, 0, clen(c))); } }
      if (t >= total() - 1e-3) { pause(); seek(Math.max(0, total() - .001)); return; }
      for (const l of P.layers) if (l.k === 'pv' && l.c.k === 'v') { if (t >= l.t0 - 1.5 && t <= l.t1) ensureEl(l.c); const e = l.c.src.el, on = t >= l.t0 && t <= l.t1; if (!on) { if (!e.paused) e.pause(); continue; } const want = pvT(l, t); if (Math.abs(e.currentTime - want) > .3 && !e.seeking) e.currentTime = want; e.muted = !(l.c.vol > 0); e.volume = clamp(l.c.vol || 0, 0, 1); if (e.paused) e.play().catch(() => { }); }
      showTime(); syncScroll(); draw(); raf = requestAnimationFrame(tick);
    };
    startClip(locate(t)); raf = requestAnimationFrame(tick);
  }
  function pause() { playing = false; cancelAnimationFrame(raf); stopMedia(); playB.innerHTML = icon('play'); }
  playB.onclick = () => playing ? pause() : play();
  const grab = () => { if (playing) pause(); scrollLock = 0; }; tl.addEventListener('touchstart', grab, { passive: true }); tl.addEventListener('pointerdown', grab);
  tl.addEventListener('scroll', () => { if (scrollLock) { scrollLock--; return; } if (playing) pause(); seek(tl.scrollLeft / PPS, true); }, { passive: true });

  // ---------- línea de tiempo ----------
  const rowsEl = h('div', { id: 'vrows' }); tl.prepend(rowsEl); rowsEl.append(track); const above = h('div.vgrp'), below = h('div.vgrp'); rowsEl.prepend(above); rowsEl.append(below);
  const EMO = { text: '✏️', ov: '🧩', fx: '🎨', hide: '🙈', mo: '⚡', pv: '🎞️' }, lname = l => l.k === 'text' ? l.s : l.k === 'hide' ? (l.track ? 'Caras' : 'Zona tapada') : l.label;
  const place = (el, a, b) => { el.style.left = a * PPS + 'px'; el.style.width = Math.max(8, (b - a) * PPS) + 'px'; };
  function bar(o, label, cls, get, set, onTap, moveOnly, onVert, bg) { // barra de una capa: tocar elige, arrastrar mueve, las puntas estiran; arriba/abajo cambia el orden
    const el = h('div.vbar' + cls, {}, h('i.vh.l'), h('span', { textContent: label }), h('i.vh.r')), [a0, b0] = get(); place(el, a0, b0); if (bg) { el.style.backgroundImage = `url(${bg})`; el.style.backgroundSize = 'auto 100%'; el.style.backgroundRepeat = 'repeat-x'; }
    el.onpointerdown = e => { e.stopPropagation(); if (playing) pause(); const r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, ed = moveOnly ? 'm' : x0 - r.left < 18 ? 'a' : r.right - x0 < 18 ? 'b' : 'm', v0 = get(); let moved = false, vert = false; try { el.setPointerCapture(e.pointerId); } catch (_) { }
      el.onpointermove = ev => { const dx = ev.clientX - x0, dy = ev.clientY - y0; if (vert) { el.style.transform = `translateY(${dy}px)`; return; } if (!moved && onVert && Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx) * 1.5) { vert = true; el.style.zIndex = 5; el.style.opacity = .85; return; } if (!moved && Math.abs(dx) < 5) return; if (!moved) snap(); moved = true; const d = dx / PPS, T = P.auto ? total() + 60 : total(); let [a, b] = v0; if (ed === 'a') a = clamp(v0[0] + d, 0, b - .1); else if (ed === 'b') b = clamp(v0[1] + d, a + .1, Math.max(T, v0[1])); else { const w = b - a; a = clamp(v0[0] + d, 0, Math.max(0, T - w)); b = a + w; } set(a, b); place(el, a, b); draw(); };
      el.onpointerup = el.onpointercancel = ev => { el.onpointermove = null; if (vert) { const st = Math.round((ev.clientY - y0) / Math.max(20, el.offsetHeight + 6)); el.style.transform = ''; if (st) { snap(); onVert(st); } ui(); return; } if (!moved) onTap(); else { fitBase(); ui(); } }; };
    return el;
  }
  function drawRows() {
    const T = total(), W = T * PPS + 'px', row = (...k) => h('div.vrow', { style: `width:${W}` }, ...k);
    const mkb = l => bar(l, `${EMO[l.k]} ${lname(l)}`, '.k-' + l.k + (lsel === l ? '.on' : ''), () => [l.t0, l.t1], (a, b) => { l.t0 = a; l.t1 = b; }, () => { lsel = l; tab = 'Capa'; seek(Math.max(t, l.t0) > l.t1 ? l.t0 : clamp(t, l.t0, l.t1)); ui(); }, false, st => { const i = P.layers.indexOf(l), j = clamp(i - st, 0, P.layers.length - 1); P.layers.splice(i, 1); P.layers.splice(j, 0, l); draw(); }, l.k === 'pv' && l.c.th);
    const R1 = []; let last = null; for (const l of [...P.layers].reverse()) { // efectos de momento seguidos y sin pisarse comparten fila
      if (l.k === 'mo' && last && last.mo.every(m => l.t1 <= m.t0 + 1e-3 || l.t0 >= m.t1 - 1e-3)) { last.mo.push(l); last.el.append(mkb(l)); continue; }
      const el = row(mkb(l)); R1.push(el); last = l.k === 'mo' ? { mo: [l], el } : null; }
    above.replaceChildren(...R1);
    const B2 = [];
    if (P.music) { const m = P.music; m.t0 ??= 0; m.t1 ??= T; B2.push(row(bar(m, '🎵 ' + m.name, '.k-music' + (lsel === m ? '.on' : ''), () => [m.t0, Math.min(m.t1, T)], (a, b) => { m.t0 = a; m.t1 = b; }, () => { lsel = m; tab = 'Capa'; ui(); }))); }
    for (const v of P.voices) B2.push(row(bar(v, (v.ic || '🗣') + ' ' + v.s, '.k-voice' + (lsel === v ? '.on' : ''), () => [v.t0, v.t0 + (v.len || v.buf.duration - (v.off || 0))], (a) => { v.t0 = a; }, () => { lsel = v; tab = 'Capa'; seek(v.t0); ui(); }, true)));
    if (P.subs.length) B2.push(row(...P.subs.map(x => bar(x, x.s, '.k-sub', () => [x.t0, x.t1], (a, b) => { x.t0 = a; x.t1 = b; }, () => { tab = 'Subtítulos'; seek(x.t0 + .01); ui(); }))));
    below.replaceChildren(...B2);
  }
  function drawTrack() {
    drawRows(); const L = [];
    P.clips.forEach((c, i) => {
      const w = Math.max(6, (clen(c) - trd(i) / 2 - trd(i + 1) / 2) * PPS);
      if (i) L.push(h('button.vjn' + (c.tr && c.tr.k != null ? '.on' : '') + (tab === 'Transición' && sel === i ? '.sel' : ''), { 'aria-label': 'Transición antes del clip ' + (i + 1), textContent: c.tr && c.tr.k != null ? '◆' : '+', onclick: () => { sel = i; tab = 'Transición'; ui(); } }));
      const cb = h('button.vclip' + (i === sel ? '.on' : ''), { style: `width:${w}px;background-image:url(${c.th || ''})`, 'aria-label': `Clip ${i + 1}`, onclick: () => { sel = i; lsel = null; if (tab === 'Capa') tab = 'Cortar'; seek(startOf(i) + trd(i) + .001); ui(); } }, h('span', { textContent: (c.k === 'p' ? '🖼 ' : '') + (c.sp !== 1 ? c.sp + '× ' : '') + (c.rev ? '⟲ ' : '') + fmtT(clen(c)) })); L.push(cb); let y0 = null; cb.addEventListener('pointerdown', e => { y0 = e.clientY; try { cb.setPointerCapture(e.pointerId); } catch (_) { } }); cb.addEventListener('pointerup', e => { if (y0 != null && y0 - e.clientY > 45) { e.preventDefault(); toLayer(i); } y0 = null; }); /* arrastrar un clip hacia arriba lo pasa a otra línea */
    });
    track.replaceChildren(...L);
  }
  let thumbQ = Promise.resolve();
  function thumb(c) { const run = thumbQ.then(() => thumb0(c)).catch(() => { }); thumbQ = run; return run; } /* de a una: muchos reproductores a la vez dejan las miniaturas en negro */
  async function thumb0(c) {
    const [bw, bh] = base(c), w = Math.max(20, Math.round(bw * 90 / bh)), x = h('canvas', { width: w, height: 90 }), q = x.getContext('2d');
    if (c.k === 'g') { q.fillStyle = c.bg || '#fff'; q.fillRect(0, 0, w, 90); for (let j = 0; j < c.cells.length; j++) { const x = c.cells[j]; if (!x.c) continue; if (!x.c.th) await thumb0(x.c); const im = await new Promise(r => { const i2 = new Image(); i2.onload = () => r(i2); i2.onerror = () => r(null); i2.src = x.c.th; }); if (!im) continue; const [rx, ry, rw, rh] = cellRect(c, j), X = rx * w, Y = ry * 90, Wc = rw * w, Hc = rh * 90, k = Math.max(Wc / im.width, Hc / im.height); q.save(); q.beginPath(); q.rect(X, Y, Wc, Hc); q.clip(); q.drawImage(im, X + (Wc - im.width * k) / 2, Y + (Hc - im.height * k) / 2, im.width * k, im.height * k); q.restore(); } }
    else if (c.k === 'p') q.drawImage(c.src.bmp, 0, 0, w, 90); else { const e = document.createElement('video'); e.muted = true; e.preload = 'auto'; e.src = c.src.vurl; await new Promise(r => { e.onloadeddata = r; e.onerror = r; setTimeout(r, 4000); }); await seekEl(e, Math.min(c.a + .3, c.b)); try { q.drawImage(e, 0, 0, w, 90); } catch (_) { } e.removeAttribute('src'); e.load(); }
    c.th = x.toDataURL('image/jpeg', .7); if (P) drawTrack();
  }

  // ---------- fuentes ----------
  async function mkVideo(x) { // si el WebView no puede con el video (HEVC HDR de 10 bits, etc.), el teléfono lo convierte una vez a H.264
    try { const c = await mkVideo0(x); c.src.input = x; return c; } catch (e) {
      if (x instanceof Blob || x.conv || !D.nat.convertVideo) throw e; console.warn('video: se convierte', e.message || e);
      D.toast(e && e.big ? 'Achicando el video para que se edite y grabe más rápido…' : 'Convirtiendo el video para poder editarlo…'); const u2 = await D.nat.convertVideo(x.url.replace(/#.*$/, '')); if (!u2 && e && e.big) return mkVideo0({ ...x, conv: 1 }); /* no se pudo achicar: se edita el original */ if (!u2) throw (e instanceof Error ? e : new Error('El video no se pudo abrir'));
      const c2 = await mkVideo0({ url: u2, conv: 1 }); c2.src.input = x; c2.src.cin = { url: u2, conv: 1 }; return c2;
    }
  }
  async function mkVideo0(x) {
    let read, size, vurl;
    if (x instanceof Blob) { read = blobReader(x); size = x.size; vurl = URL.createObjectURL(x); }
    else { const u = x.url.replace(/#.*$/, ''); window.__lastVid = u; size = +(await (await fetch(u + '?size')).text()); if (!(size > 0)) throw new Error('No se pudo leer el video'); read = urlReader(u); vurl = u + '?vid'; }
    let meta; try { if (!(x instanceof Blob)) { const h0 = await read(0, 16), h1 = await read(4, 12); if (h1.length !== 8 || h1.some((v, i) => v !== h0[4 + i])) throw new Error('lectura por partes desalineada'); } meta = await readMp4(read, size); } catch (e) {
      if (x instanceof Blob) throw e;
      /* si el teléfono no respeta la lectura por partes, se lee el archivo entero una vez */
      const h = await read(0, 16).catch(() => new Uint8Array(0)); console.warn('video: lectura por partes falló', size, [...h].map(v => v.toString(16).padStart(2, '0')).join(' '), e.message);
      const bl = await (await fetch(vurl)).blob(); read = blobReader(bl); size = bl.size; meta = await readMp4(read, size);
    } if (!meta.video || !meta.video.codec) throw new Error('El video usa un formato que no se puede editar'); if (!x.conv && !(x instanceof Blob) && D.nat.convertVideo && /^(hvc1|hev1)\.2\.|^vp09\.02/.test(meta.video.codec)) throw new Error('video HDR de 10 bits'); if (!x.conv && !(x instanceof Blob) && D.nat.convertVideo && (Math.min(meta.video.cw, meta.video.ch) > 1100 || meta.video.fps > 32)) throw Object.assign(new Error('video grande (' + meta.video.cw + 'x' + meta.video.ch + ', ' + Math.round(meta.video.fps) + ' cuadros)'), { big: 1 }); /* 4K o 60 cuadros: se achica una vez al abrir y después todo va mucho más rápido */
    const sup = await VideoDecoder.isConfigSupported(cfgOf(meta.video)).catch(() => ({ supported: false })); if (!sup.supported) throw new Error('Este teléfono no puede leer ese video (' + meta.video.fourcc + ')');
    const el = document.createElement('video'); el.preload = 'auto'; el.playsInline = true; el.src = vurl; await new Promise((r, j) => { el.onloadeddata = r; el.onerror = () => j(new Error('El video no se pudo abrir')); setTimeout(r, 8000); });
    const dur = meta.dur || el.duration || 1; return { k: 'v', src: { read, size, meta, el, vurl }, a: 0, b: dur, sp: 1, rev: false, vol: 1, tr: null };
  }
  async function mkPhoto(b) { const bmp = await D.bitmap(b, 2048); return { k: 'p', src: { bmp, w: bmp.width, h: bmp.height, blob: b instanceof Blob ? b : null }, d: 3, sp: 1, rev: false, vol: 0, tr: null }; }
  // ---------- collage de videos: armado y panel ----------
  const GLAY = [['2 al lado', [[0, 0, .5, 1], [.5, 0, .5, 1]]], ['2 arriba y abajo', [[0, 0, 1, .5], [0, .5, 1, .5]]], ['3 al lado', [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]]], ['3 en fila', [[0, 0, 1, 1 / 3], [0, 1 / 3, 1, 1 / 3], [0, 2 / 3, 1, 1 / 3]]],
    ['1 grande + 2', [[0, 0, 1, .5], [0, .5, .5, .5], [.5, .5, .5, .5]]], ['2 + 1 grande', [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, 1, .5]]], ['4', [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]]],
    ['6', [0, 1, 2].flatMap(r => [[0, r / 3, .5, 1 / 3], [.5, r / 3, .5, 1 / 3]])], ['9', [0, 1, 2].flatMap(r => [0, 1, 2].map(q => [q / 3, r / 3, 1 / 3, 1 / 3]))], ['Ventanita', [[0, 0, 1, 1], [.56, .06, .38, .3]]]];
  const GSIZE = { '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350], '16:9': [1920, 1080] };
  let gsel = 0;
  const layTile = (rs, on, fn) => h('button.trt' + (on ? '.on' : ''), { onclick: fn, html: `<svg viewBox="0 0 54 72" width="44" height="58">${rs.map(([x, y, w, hh]) => `<rect x="${2 + x * 50 + 1.2}" y="${2 + y * 68 + 1.2}" width="${w * 50 - 2.4}" height="${hh * 68 - 2.4}" rx="2.5" fill="currentColor" opacity=".8"/>`).join('')}</svg>` });
  const layGrid = (sel2, on) => h('div.trg', {}, ...GLAY.map(([nm, rs], i) => { const b = layTile(rs, i === sel2, () => { [...b.parentNode.children].forEach(q => q.classList.remove('on')); b.classList.add('on'); on(i); }); b.title = nm; b.setAttribute('aria-label', 'Collage ' + nm); return b; }));
  async function mkSub(it) { return it.video ? await mkVideo(it.x || { url: it.url }) : await mkPhoto(it.x || await D.nat.loadUrl(it.url)); }
  function emptySheet() { let fmt = '9:16'; const fm = h('div', { style: 'display:flex;flex-direction:column;gap:6px;padding:0 16px' }, ...Object.keys(GSIZE).map(k => { const b = h('button.cp' + (k === fmt ? '.on' : ''), { textContent: FMTN[k], style: 'text-align:left', onclick: () => { fmt = k; [...fm.children].forEach(q => q.classList.toggle('on', q === b)); } }); return b; }));
    D.sheet('Video vacío', h('div', {}, note('¿En qué formato?'), fm), h('div.act', {}, D.bt('Cancelar', () => D.closeSheet()), D.bt('Empezar', () => { D.closeSheet(); startEmpty(fmt); }, true))); }
  function collageSheet(into) { // into: true = se agrega al video abierto
    let fmt = into && P ? (P.fmt !== 'orig' ? P.fmt : '9:16') : '9:16', lay = 6;
    const pick = async () => { D.closeSheet(); const n = GLAY[lay][1].length, L = await D.nat.pickMedia(n); if (!L.length) return; let g0 = null;
      await D.busy(async () => { const [W, H] = GSIZE[fmt] || [1080, 1920], cells = GLAY[lay][1].map(r => ({ r: [...r], c: null, z: 1, ox: .5, oy: .5 })); let vo = false;
        for (let j = 0; j < Math.min(n, L.length); j++) { try { const c = await mkSub(L[j]); if (c.k === 'v') { c.vol = vo ? 0 : 1; vo = true; } cells[j].c = c; } catch (e) { D.toast(e.message); } }
        const vl = cells.filter(x => x.c && x.c.k === 'v').map(x => clen(x.c)); g0 = { k: 'g', src: { w: W, h: H }, d: Math.min(60, Math.max(5, ...vl, 0)), cells, gap: .015, rad: 0, bg: '#ffffff', sp: 1, rev: false, vol: 0, tr: null };
      }, 'Armando el collage…', '🪟', 'collage', 2500);
      if (!g0) return; boot();
      if (into && P && P.clips.length) { snap(); const i = P.clips.indexOf(cur()) + 1; P.clips.splice(i, 0, g0); sel = i; }
      else { P = fresh(); hist = []; sel = 0; t = 0; if (music) { music.pause(); music = null; } P.fmt = fmt; P.clips = [g0]; }
      tab = 'Collage'; gsel = 0; thumb(g0); show(); seek(into ? startOf(sel) + .01 : 0); };
    const fm = chips(Object.keys(GSIZE).map(k => [k, k]), fmt, k => fmt = k), ly = layGrid(lay, i => lay = i);
    D.sheet('Collage de video', h('div', {}, note('Recuadros con videos y fotos que se ven a la vez. Elegí la forma, después los videos y fotos (en orden).'), h('p.ns', { textContent: 'Formato', style: 'margin:6px 0 0' }), fm, h('p.ns', { textContent: 'Recuadros', style: 'margin:6px 0 0' }), ly), h('div.act', {}, D.bt('Cancelar', () => D.closeSheet()), D.bt('Elegir videos y fotos', pick, true)));
  }
  function collageTab() {
    const c = cur(); if (!c || c.k !== 'g') return [note('Este clip no es un collage.'), row(B('Agregar un collage', 'plus', () => collageSheet(true), true))];
    gsel = clamp(gsel, 0, c.cells.length - 1); const x = c.cells[gsel], v = { d: Math.round(c.d * 10), gap: Math.round((c.gap || 0) * 400), rad: Math.round((c.rad || 0) * 100), z: Math.round((x.z || 1) * 100), ox: Math.round((x.ox ?? .5) * 100), oy: Math.round((x.oy ?? .5) * 100) };
    const relay = i => { snap(); const old = c.cells; c.cells = GLAY[i][1].map((r, j) => ({ ...(old[j] || { c: null, z: 1, ox: .5, oy: .5 }), r: [...r] })); gsel = 0; thumb(c); ui(); draw(); };
    const repl = async () => { const L = await D.nat.pickMedia(1); if (!L.length) return; let sub = null; await D.busy(async () => { sub = await mkSub(L[0]); }, 'Cargando…', '🪟', 'collage', 1500); if (!sub) return; snap(); if (sub.k === 'v') sub.vol = c.cells.some(q => q.c && q.c.k === 'v' && q.c.vol > 0) ? 0 : 1; c.cells[gsel] = { ...x, c: sub, z: 1, ox: .5, oy: .5 }; thumb(c); ui(); seek(t); };
    return [note(`Collage de ${c.cells.length} recuadros · ${fmtT(c.d)}. Tocá un recuadro en la vista previa para elegirlo; dos toques: se ve entero o llena el recuadro. Arrastrá la línea entre dos recuadros para cambiarles el tamaño. Los videos más cortos se repiten.`),
      layGrid(GLAY.findIndex(q => q[1].length === c.cells.length && q[1].every((r, j) => r.join() === c.cells[j].r.join())), relay),
      params([['d', 'Duración (décimas de s)', 10, 600, 50], ['gap', 'Separación', 0, 20, 6], ['rad', 'Esquinas redondeadas', 0, 30, 0]], v, (k, y) => { if (k === 'd') c.d = y / 10; else if (k === 'gap') c.gap = y / 400; else c.rad = y / 100; draw(); }, () => { snap(); thumb(c); drawTrack(); showTime(); }),
      c.cells.some(q => q.c && q.c.k === 'v') ? row(B('Que dure lo del video más largo', 'clock', () => { snap(); c.d = Math.min(600, Math.max(...c.cells.filter(q => q.c && q.c.k === 'v').map(q => clen(q.c)))); thumb(c); drawTrack(); showTime(); ui(); })) : null,
      h('p.ns', { textContent: 'Fondo', style: 'margin:6px 0 0' }), chips([['Blanco', '#ffffff'], ['Negro', '#000000'], ['Crema', '#f4ead5'], ['Rosa', '#f7c6d9'], ['Celeste', '#bfe3f5'], ['Gris', '#555b66']], c.bg, b => { snap(); c.bg = b; thumb(c); draw(); }),
      h('p.ns', { textContent: 'Recuadro', style: 'margin:6px 0 0' }), chips(c.cells.map((q, j) => [`${j + 1} ${q.c ? (q.c.k === 'v' ? '🎬' : '🖼') : '·'}`, j]), gsel, j => { gsel = j; ui(); }),
      x.c ? h('div', {}, row(B(x.fit ? 'Llenar el recuadro' : 'Ver entero', 'scan', () => { snap(); x.fit = !x.fit; thumb(c); ui(); draw(); })), params([['z', 'Zoom', 100, 300, 100], ['ox', 'Mover a los lados', 0, 100, 50], ['oy', 'Mover arriba / abajo', 0, 100, 50]], v, (k, y) => { if (k === 'z') x.z = y / 100; else if (k === 'ox') x.ox = y / 100; else x.oy = y / 100; draw(); }, () => { snap(); thumb(c); })) : note('Recuadro vacío: tocá Poner video o foto.'),
      row(B(x.c ? 'Cambiar' : 'Poner video o foto', 'image', repl, !x.c), x.c && x.c.k === 'v' && B(x.c.vol > 0 ? 'Silenciar' : 'Con sonido', x.c.vol > 0 ? 'volume-x' : 'volume-2', () => { snap(); x.c.vol = x.c.vol > 0 ? 0 : 1; ui(); }), gsel < c.cells.length - 1 && B('Cambiar de lugar con el siguiente', 'arrow-right', () => { snap(); const a2 = c.cells[gsel], b2 = c.cells[gsel + 1]; [a2.c, b2.c] = [b2.c, a2.c]; [a2.z, b2.z] = [b2.z, a2.z]; [a2.ox, b2.ox] = [b2.ox, a2.ox]; [a2.oy, b2.oy] = [b2.oy, a2.oy]; gsel++; thumb(c); ui(); seek(t); }), x.c && B('Vaciar', 'trash-2', () => { snap(); x.c = null; thumb(c); ui(); draw(); }))];
  }
  async function addItems(items, at, quiet) {
    const out = []; let bad = 0;
    const go = async () => { for (const it of items) { try { out.push(it.video ? await mkVideo(it.x) : await mkPhoto(it.x || await D.nat.loadUrl(it.url))); } catch (e) { console.warn('video', e); bad++; if (it.video) D.toast(e.message); } } };
    if (quiet) await go(); else await D.busy(go, 'Preparando…', '🎬', 'video', 2500);
    if (!out.length) { if (bad && !items.some(i => i.video)) D.toast('No se pudo leer'); return null; }
    if (P.clips.length) snap(); P.clips.splice(at ?? P.clips.length, 0, ...out); sel = P.clips.indexOf(out[0]); for (const c of out) thumb(c); return out;
  }
  const pickVideo = async () => { const x = await D.nat.pickVideo(); if (!x) return; if (await addItems([{ video: true, x }], sel + 1)) { show(); seek(startOf(sel) + .001); } };
  const pickPhotos = async () => { const L = await D.nat.pickImages(30); if (!L.length) return; if (await addItems(L.map(x => ({ video: false, x })), P.clips.length ? sel + 1 : 0)) { show(); seek(startOf(sel) + .001); } };

  // ---------- miniaturas de las transiciones (con los dos clips de verdad) ----------
  let trCache = { key: null, urls: [] };
  let moCache = {};
  async function moPreviews() { // cada efecto de momento sobre el cuadro actual, en su punto más fuerte
    const c = cur(), key = (c && c.th) || 'x'; if (moCache.key === key) return moCache.urls;
    const im = await new Promise(r => { if (!c || !c.th) return r(null); const q = new Image(); q.onload = () => r(q); q.onerror = () => r(null); q.src = c.th; }), w = 132, hh = 88;
    const cv0 = h('canvas', { width: w, height: hh }), x0 = cv0.getContext('2d'); x0.fillStyle = '#4f74d0'; x0.fillRect(0, 0, w, hh); if (im) { const k = Math.max(w / im.width, hh / im.height); x0.drawImage(im, (w - im.width * k) / 2, (hh - im.height * k) / 2, im.width * k, im.height * k); }
    const ta = G.tex(w, hh, cv0), out = G.tmp(w, hh), cc = h('canvas', { width: w, height: hh }), cx = cc.getContext('2d'), urls = [], PK = [.05, .05, .5, .5, .1, .05, .9, .5, .5, .1, .17, .12, .5, .5, .1, .1, .5, .5, .5, .5, .5, .5, .25, .5, .5, .5, .5];
    for (let k = 0; k < MOM.length; k++) { G.draw(VE.P(k >= 18 ? 'vmom2' : 'vmom'), out, { uSrc: ta, uE: k, uP: PK[k], uF: 1, uT: .4, uAsp: w / hh }); cx.putImageData(new ImageData(new Uint8ClampedArray(G.read(out).buffer), w, hh), 0, 0); urls.push(cc.toDataURL('image/jpeg', .82)); }
    G.del(ta); G.rel(out); moCache = { key, urls }; return urls;
  }
  async function trPreviews(i) {
    const a = P.clips[i - 1], b = P.clips[i], key = (a.th || 'a') + '|' + (b.th || 'b'); if (trCache.key === key) return trCache.urls;
    const load = src => new Promise(r => { if (!src) return r(null); const im = new Image(); im.onload = () => r(im); im.onerror = () => r(null); im.src = src; });
    const [ia, ib] = await Promise.all([load(a.th), load(b.th)]), w = 132, hh = 88;
    const mk = (im, col) => { const c = h('canvas', { width: w, height: hh }), x = c.getContext('2d'); x.fillStyle = col; x.fillRect(0, 0, w, hh); if (im) { const k = Math.max(w / im.width, hh / im.height); x.drawImage(im, (w - im.width * k) / 2, (hh - im.height * k) / 2, im.width * k, im.height * k); } return c; };
    const ta = G.tex(w, hh, mk(ia, '#d0574f')), tb = G.tex(w, hh, mk(ib, '#4f74d0')), out = G.tmp(w, hh), cc = h('canvas', { width: w, height: hh }), cx = cc.getContext('2d'), urls = [];
    for (let k = 0; k < TRANS.length; k++) { G.draw(VE.P(k >= 32 ? 'vtrans2' : 'vtrans'), out, { uA: ta, uB: tb, uP: k === 1 || k === 2 || k === 24 ? .32 : .45, uK: k, uAsp: w / hh }); cx.putImageData(new ImageData(new Uint8ClampedArray(G.read(out).buffer), w, hh), 0, 0); urls.push(cc.toDataURL('image/jpeg', .82)); }
    G.del(ta); G.del(tb); G.rel(out); trCache = { key, urls }; return urls;
  }

  // ---------- panel ----------
  const B = (t2, ic, fn, pr) => h('button.cp' + (pr ? '.pr' : ''), { html: (ic ? icon(ic, 17) : '') + `<span>${t2}</span>`, onclick: fn });
  const row = (...l) => h('div.hs', { style: 'justify-content:safe center' }, ...l.filter(Boolean));
  const note = x => h('p.ns', { textContent: x });
  const cur = () => P.clips[clamp(sel, 0, P.clips.length - 1)];
  const re = () => { drawTrack(); showTime(); seek(Math.min(t, total())); };
  const timeParams = (o, onEnd) => { const T = total(), v = { a: Math.round(o.t0 * 10), b: Math.round(o.t1 * 10) }; return params([['a', 'Aparece', 0, Math.round(T * 10), 0], ['b', 'Se va', 0, Math.round(T * 10), Math.round(T * 10)]], v, (k, x) => { if (k === 'a') o.t0 = Math.min(x / 10, o.t1 - .1); else o.t1 = Math.max(x / 10, o.t0 + .1); seek(k === 'a' ? o.t0 + .05 : o.t1 - .05); }, () => { snap(); onEnd && onEnd(); }); };
  const animRow = o => h('div', {}, h('p.ns', { textContent: 'Entrada', style: 'margin:4px 0 0' }), chips(ANIM_IN.map(([k, l]) => [l, k]), o.ai || '', k => { snap(); o.ai = k; seek(o.t0 + .02); }), h('p.ns', { textContent: 'Salida', style: 'margin:4px 0 0' }), chips(ANIM_OUT.map(([k, l]) => [l, k]), o.ao || '', k => { snap(); o.ao = k; seek(Math.max(o.t0, o.t1 - .2)); }), h('p.ns', { textContent: 'Movimiento', style: 'margin:4px 0 0' }), chips(ANIM_LOOP.map(([k, l]) => [l, k]), o.lp || '', k => { snap(); o.lp = k; draw(); }));
  const capa = () => {
    const l = lsel; if (!l || (!P.layers.includes(l) && l !== P.music && !P.voices.includes(l))) { lsel = null; return [note('Tocá una barra de la línea de tiempo para elegir esa capa.')]; }
    const T = total(), times = () => params([['a', 'Empieza', 0, Math.round(T * 10), 0], ['b', 'Termina', 0, Math.round(T * 10), Math.round(T * 10)]], { a: Math.round(l.t0 * 10), b: Math.round((l.t1 ?? T) * 10) }, (k, x) => { if (k === 'a') l.t0 = Math.min(x / 10, (l.t1 ?? T) - .1); else l.t1 = Math.max(x / 10, l.t0 + .1); drawRows(); draw(); }, () => snap());
    if (l === P.music) { const v = { mv: Math.round(l.vol * 100), mf: Math.round(l.from) }; return [note(`🎵 ${l.name}`), times(), params([['mv', 'Volumen', 0, 100, 80], ['mf', 'Empezar la canción en (s)', 0, Math.max(1, Math.floor(l.dur - 1)), 0], ['fi', 'Entra de a poco (décimas de s)', 0, 100, 0], ['fo', 'Se va de a poco (décimas de s)', 0, 100, 0]], { ...v, fi: Math.round((l.fi || 0) * 10), fo: Math.round((l.fo2 || 0) * 10) }, (k, x) => { if (k === 'mv') { l.vol = x / 100; if (music) music.volume = l.vol; } else if (k === 'mf') l.from = x; else if (k === 'fi') l.fi = x / 10; else l.fo2 = x / 10; }, () => snap()), row(B('Quitar música', 'trash-2', () => { snap(); P.music = null; lsel = null; if (music) { music.pause(); music = null; } ui(); }))]; }
    if (P.voices.includes(l)) { const v = { vol: Math.round(l.vol * 100), fi: Math.round((l.fi || 0) * 10), fo: Math.round((l.fo || 0) * 10) }, D3 = Math.max(1, Math.round(l.buf.duration * 10)); return [note(`${l.ic || '🗣'} ${l.s}${l.ic ? ' · se suma a la música sin bajarla' : ' · la música baja un poco mientras habla'}`), l.ic === '🎵' ? params([['off', 'Empezar la canción en (s)', 0, Math.max(1, Math.floor(l.buf.duration - 1)), 0], ['len', 'Cuánto suena (s)', 1, Math.max(1, Math.floor(l.buf.duration)), 30]], { off: Math.round(l.off || 0), len: Math.round(l.len || l.buf.duration) }, (k, x) => { l[k] = x; if (k === 'off') l.len = Math.min(l.len || 1e9, l.buf.duration - x); drawRows(); }, () => snap()) : null, params([['vol', 'Volumen', 0, 200, 100], ['fi', 'Entra de a poco (décimas de s)', 0, D3, 0], ['fo', 'Se va de a poco (décimas de s)', 0, D3, 0]], v, (k, x) => { if (k === 'vol') l.vol = x / 100; else l[k] = x / 10; }, () => snap()), h('b.lb', { textContent: 'Efecto de voz' }), chips(VFX, l.fx || '', x => { snap(); voiceSet(l, x); }), note('Arrastrá la barra de la voz para moverla en el tiempo.'), row(B('Quitar voz', 'trash-2', () => { snap(); P.voices.splice(P.voices.indexOf(l), 1); lsel = null; ui(); }))]; }
    const kfr = ['text', 'ov', 'pv'].includes(l.k) ? h('div', {}, h('b.lb', { textContent: l.kf && l.kf.length ? `Puntos clave: ${l.kf.length}` : 'Puntos clave (para que se mueva)' }), row(B('Punto clave acá', 'plus', () => { snap(); if (l.kf && l.kf.length) Object.assign(l, Object.fromEntries(KP.map(k => [k, kfAt(l, t)[k]]).filter(q => q[1] != null))); kfPut(l, t); D.toast('Punto clave en ' + fmtT(t) + '. Andá a otro momento y mové la capa con el dedo'); ui(); }), l.kf && l.kf.length ? B('Quitar puntos', 'x', () => { snap(); delete l.kf; ui(); draw(); }) : null), row(B('Seguir algo del video', 'scan', () => { if (playing) pause(); if (t < l.t0 || t > l.t1) return D.toast('Poné la línea dentro de la barra de la capa'); trackLayer(l); })), note('Seguir: poné la capa encima de lo que querés seguir (una cara, un auto) y tocá el botón; se mueve sola desde la línea hasta el final de su barra.')) : null;
    const i = P.layers.indexOf(l), kind = { text: 'Texto', ov: 'Stickers y formas', fx: 'Efecto', hide: 'Tapar', mo: 'Efecto de momento', pv: 'Video o foto encima' }[l.k];
    const extra = l.k === 'pv' ? row(B('Tamaño, lugar, giro y animación', 'move', () => pvSheet(l), true), B('Volver a la línea principal', 'arrow-down', () => toMain(l))) : l.k === 'mo' ? params([['f', 'Fuerza', 5, 100, 80]], { f: Math.round((l.f ?? .8) * 100) }, (k, x) => { l.f = x / 100; draw(); }, () => snap()) : l.k === 'text' ? row(B('Editar texto y animación', 'type', () => textSheet(l), true)) : l.k === 'ov' ? row(B('Animación', 'sparkles', () => ovSheet(l), true)) : l.k === 'fx' ? params([['k', 'Intensidad', 0, 100, 100]], { k: Math.round((l.op.amount ?? 1) * 100) }, (k, x) => { l.op = { ...l.op, amount: x / 100 }; draw(); }, () => snap()) : h('div', {}, chips([['Desenfocar', 0], ['Pixelar', 1], ['Negro', 2]], l.mode, m => { snap(); l.mode = m; draw(); }), params([['f', 'Fuerza', 0, 100, 50]], { f: Math.round(l.f * 100) }, (k, x) => { l.f = x / 100; draw(); }, () => snap()));
    const trn = l.k === 'hide' ? null : h('div', {}, h('p.ns', { textContent: 'Entrada (transición al aparecer)', style: 'margin:6px 0 0' }), chips([['Ninguna', null], ...TRANS.map((nm, k) => [nm, k])], l.tin ? l.tin.k : null, k => { snap(); l.tin = k == null ? null : { k, d: (l.tin && l.tin.d) || .5 }; seek(l.t0 + .1); }),
      h('p.ns', { textContent: 'Salida (transición al irse)', style: 'margin:6px 0 0' }), chips([['Ninguna', null], ...TRANS.map((nm, k) => [nm, k])], l.tout ? l.tout.k : null, k => { snap(); l.tout = k == null ? null : { k, d: (l.tout && l.tout.d) || .5 }; seek(l.t1 - .15); }),
      params([['di', 'Duración de la entrada (décimas)', 1, 30, 5], ['do', 'Duración de la salida (décimas)', 1, 30, 5]], { di: Math.round(((l.tin && l.tin.d) || .5) * 10), do: Math.round(((l.tout && l.tout.d) || .5) * 10) }, (k, x) => { if (k === 'di' && l.tin) l.tin.d = x / 10; if (k === 'do' && l.tout) l.tout.d = x / 10; draw(); }, () => snap()));
    return [note(`${EMO[l.k]} ${kind}: ${lname(l)} · capa ${i + 1} de ${P.layers.length} (la de más arriba se ve encima${l.k === 'fx' || l.k === 'mo' ? '; un efecto cambia todo lo que tiene debajo' : ''}). Arrastrá su barra arriba o abajo para cambiar el orden.`), times(), extra, kfr, trn,
      row(i < P.layers.length - 1 && B('Subir', 'arrow-up', () => { snap(); P.layers.splice(i, 1); P.layers.splice(i + 1, 0, l); ui(); draw(); }), i > 0 && B('Bajar', 'arrow-down', () => { snap(); P.layers.splice(i, 1); P.layers.splice(i - 1, 0, l); ui(); draw(); }), B('Duplicar', 'copy', () => { snap(); const c2 = { ...l, id: uid() }; P.layers.splice(i + 1, 0, c2); lsel = c2; ui(); draw(); }), B('Borrar', 'trash-2', () => { snap(); delL(l); lsel = null; tab = 'Cortar'; ui(); draw(); }))];
  };
  const TABS = {
    Agregar: () => [note(P.auto ? 'Proyecto vacío: cada cosa que agregás es una capa con su barra. Arrastrá las barras a los lados para moverlas en el tiempo y arriba o abajo para cambiar qué queda encima.' : 'Cada cosa que agregás es una capa encima del video, con su barra en la línea de tiempo.'),
      row(B('Video o foto', 'image', () => addPv({ full: true }), true), B('Video o foto chico encima', 'picture-in-picture', () => addPv())),
      row(B('Texto', 'type', () => { tab = 'Texto'; ui(); }), B('Stickers y formas', 'smile-plus', () => editFrame('ov'))),
      row(B('Música', 'music', () => P.music ? libSheet(true) : libSheet()), B('Efecto de sonido', 'volume-2', sfxSheet), B('Voz en off', 'mic', voiceSheet)),
      row(B('Efecto de momento', 'zap', () => { tab = 'Efectos'; ui(); }), B('Filtro o ajuste', 'sliders-horizontal', () => editFrame('fx'))),
      P.auto ? h('div', {}, h('p.ns', { textContent: 'Color de fondo', style: 'margin:6px 0 0' }), chips([['Negro', '#000000'], ['Blanco', '#ffffff'], ['Gris', '#555b66'], ['Azul', '#1c2a55'], ['Rosa', '#f7c6d9']], P.clips[0] && P.clips[0].bg, col => { snap(); const c0 = P.clips[0], n2 = bgClip(c0.src.w, c0.src.h, col); n2.d = c0.d; P.clips[0] = n2; draw(); drawTrack(); })) : null],
    Collage: collageTab,
    'Entrada y salida': () => { const c = cur(); if (!c) return []; const i = P.clips.indexOf(c), D2 = Math.max(2, Math.round(clen(c) * 5)), v = { di: Math.round((c.tin ? c.tin.d : .6) * 10), dout: Math.round((c.tout ? c.tout.d : .6) * 10) };
      const pick = (key, k) => { snap(); c[key] = k == null ? null : { k, d: (c[key] && c[key].d) || .6 }; ui(); seek(key === 'tin' ? startOf(i) + .15 : startOf(i) + clen(c) - .25); };
      const L2 = [['Ninguna', null], ...TRANS.map((nm, k) => [nm, k])];
      return [note(`Clip ${i + 1}: cómo aparece al empezar y cómo se va al terminar (desde y hacia un color). Entre dos clips se usa la Transición.`),
        h('p.ns', { textContent: 'Al empezar', style: 'margin:6px 0 0' }), chips(L2, c.tin ? c.tin.k : null, k => pick('tin', k)),
        h('p.ns', { textContent: 'Al terminar', style: 'margin:6px 0 0' }), chips(L2, c.tout ? c.tout.k : null, k => pick('tout', k)),
        params([['di', 'Duración al empezar (décimas)', 2, D2, 6], ['dout', 'Duración al terminar (décimas)', 2, D2, 6]], v, (k, x) => { const key = k === 'di' ? 'tin' : 'tout'; if (c[key]) { c[key].d = x / 10; seek(key === 'tin' ? startOf(i) + x / 20 : startOf(i) + clen(c) - x / 20); } }, () => snap()),
        chips([['Desde y hacia negro', 'b'], ['Desde y hacia blanco', 'w']], c.tcol || 'b', x => { snap(); c.tcol = x; draw(); })]; },
    Fundidos: () => { const c = cur(); if (!c) return []; const D2 = Math.max(1, Math.round(clen(c) * 10)), v = { fi: Math.round((P.fi || 0) * 10), fo: Math.round((P.fo || 0) * 10), ci: Math.round((c.fi || 0) * 10), co: Math.round((c.fo || 0) * 10) }, i = P.clips.indexOf(c);
      return [note('Todo el video: aparece desde un color y termina yéndose a ese color.'), params([['fi', 'Al empezar (décimas de s)', 0, 50, 0], ['fo', 'Al terminar (décimas de s)', 0, 50, 0]], v, (k, x) => { P[k] = x / 10; seek(k === 'fi' ? 0 : total() - .05); }, () => snap()),
        chips([['A negro', 'b'], ['A blanco', 'w']], P.fcol || 'b', x => { snap(); P.fcol = x; draw(); }),
        note(`Solo el clip ${i + 1}: aparece y se va de a poco, sin tocar a los demás.`), params([['ci', 'Al empezar el clip (décimas)', 0, D2, 0], ['co', 'Al terminar el clip (décimas)', 0, D2, 0]], v, (k, x) => { if (k === 'ci') { c.fi = x / 10; seek(startOf(i) + .01); } else { c.fo = x / 10; seek(startOf(i) + clen(c) - .05); } }, () => snap()),
        chips([['A negro', 'b'], ['A blanco', 'w']], c.fcol || 'b', x => { snap(); c.fcol = x; draw(); }), note('Para pasar de un clip a otro de otras formas, usá Transición. Para un destello o fundido en un momento, Efectos › Efectos de momento.')]; },
    Capa: capa,
    Cortar: () => { const c = cur(); if (!c) return [note('Agregá un video o fotos')]; const i = P.clips.indexOf(c), dur = c.k === 'v' ? (c.src.meta.dur || c.src.el.duration) : 0;
      const box = c.k === 'v' ? params([['a', 'Empieza', 0, Math.round(dur * 10), 0], ['b', 'Termina', 0, Math.round(dur * 10), Math.round(dur * 10)]], { a: Math.round(c.a * 10), b: Math.round(c.b * 10) }, (k, v) => { if (k === 'a') c.a = Math.min(v / 10, c.b - .2); else c.b = Math.max(v / 10, c.a + .2); drawTrack(); showTime(); const s = startOf(i); seek(k === 'a' ? s + .001 : s + clen(c) - .02); }, () => snap()) : params([['d', 'Duración', 5, 150, 30]], { d: Math.round(c.d * 10) }, (k, v) => { c.d = v / 10; re(); }, () => snap());
      return [note(`Clip ${i + 1} de ${P.clips.length} · ${fmtT(clen(c))}. Los números van en décimas de segundo (35 = 3,5 s).`), box,
        row(P.clips.length > 1 && B('Pasar a otra línea', 'arrow-up', () => toLayer(P.clips.indexOf(c))), B('Dividir acá', 'scissors', () => { const L = locate(t); if (L.c.k !== 'v' || L.lt < .2 || clen(L.c) - L.lt < .2) return D.toast('Poné la línea dentro de un video, lejos de las puntas'); snap(); const c1 = L.c, s = srcT(c1, L.lt), c2 = { ...c1, tr: null }; if (c1.rev) { c2.b = s; c1.a = s; } else { c1.b = s; c2.a = s; } P.clips.splice(L.i + 1, 0, c2); sel = L.i + 1; thumb(c2); ui(); re(); }),
          B('Duplicar', 'copy', () => { snap(); P.clips.splice(i + 1, 0, { ...c, tr: c.tr && { ...c.tr } }); sel = i + 1; ui(); re(); }),
          i > 0 && B('Mover', 'arrow-left', () => { snap(); P.clips.splice(i, 1); P.clips.splice(i - 1, 0, c); sel = i - 1; ui(); re(); }),
          i < P.clips.length - 1 && B('Mover', 'arrow-right', () => { snap(); P.clips.splice(i, 1); P.clips.splice(i + 1, 0, c); sel = i + 1; ui(); re(); }),
          P.clips.length > 1 && B('Borrar', 'trash-2', () => { snap(); P.clips.splice(i, 1); sel = Math.max(0, i - 1); ui(); re(); })),
        row(B('Agregar video', 'plus', pickVideo), B('Agregar fotos', 'image-plus', pickPhotos))]; },
    'Transición': () => { if (P.clips.length < 2) return [note('Las transiciones van entre dos clips: agregá otro video o fotos.')]; const i = Math.max(1, sel), c = P.clips[i], d0 = c.tr ? c.tr.d : .6;
      const set = k => { snap(); c.tr = { k, d: d0 }; drawTrack(); ui(); t = Math.max(0, startOf(i) - .5); if (!playing) play(); };
      return [note(`Entre el clip ${i} y el ${i + 1}. Tocá un estilo y se muestra.`), (() => { const imgs = TRANS.map(() => h('img', { alt: '' })), g2 = h('div.trg', {}, h('button.trt' + (c.tr && c.tr.k != null ? '' : '.on'), { onclick: () => { snap(); c.tr = null; re(); ui(); } }, h('i', { textContent: '✂️' }), h('span', { textContent: 'Corte' })), ...TRANS.map((nm, k) => h('button.trt' + (c.tr && c.tr.k === k ? '.on' : ''), { onclick: () => set(k) }, imgs[k], h('span', { textContent: nm })))); trPreviews(i).then(U => U.forEach((u, k) => imgs[k].src = u)); return g2; })(),
        c.tr && c.tr.k != null ? params([['d', 'Duración', 2, 30, 6]], { d: Math.round(c.tr.d * 10) }, (k, x) => { c.tr.d = x / 10; drawTrack(); showTime(); }, () => snap()) : null,
        row(B('Usar en todas', 'copy', () => { snap(); for (let j = 1; j < P.clips.length; j++) P.clips[j].tr = c.tr ? { ...c.tr } : null; re(); ui(); D.toast('Listo en todas'); }), B('Al azar en todas', 'sparkles', () => { snap(); const pool = [0, 3, 7, 9, 13, 15, 17, 19, 22, 24, 26, 27, 29, 31]; for (let j = 1; j < P.clips.length; j++) P.clips[j].tr = { k: pool[Math.floor(Math.random() * pool.length)], d: .6 }; re(); ui(); }))]; },
    Velocidad: () => { const c = cur(); if (!c) return []; const v = { fi: Math.round(P.fi * 10), fo: Math.round(P.fo * 10) };
      return [c.k === 'v' ? h('div', {}, chips([['¼×', .25], ['½×', .5], ['¾×', .75], ['1×', 1], ['1,5×', 1.5], ['2×', 2], ['3×', 3], ['4×', 4]], c.sp, s => { snap(); c.sp = s; re(); }), row(B(c.rev ? 'En reversa: sí' : 'En reversa: no', 'rotate-ccw', () => { snap(); c.rev = !c.rev; ui(); re(); }, c.rev)), h('b.lb', { textContent: 'Velocidad por tramos (en la línea blanca)' }), row(B('Cámara lenta acá', 'clock', () => speedHere(.35)), B('Rápido acá', 'zap', () => speedHere(2.5)), B('Muy rápido acá', 'zap', () => speedHere(5))), row(B('Congelar este cuadro', 'pause', () => freezeHere(2)))) : row(B(P.kb ? 'Zoom suave en fotos: sí' : 'Zoom suave en fotos: no', 'zoom-in', () => { snap(); P.kb = !P.kb; ui(); re(); }, P.kb)),
        params([['fi', 'Fundido al empezar', 0, 30, 0], ['fo', 'Fundido al terminar', 0, 30, 0]], v, (k, x) => { P[k] = x / 10; seek(k === 'fi' ? 0 : total() - .05); }, () => snap()), note('La velocidad y la reversa son del clip elegido. Los fundidos (en décimas de segundo) van a negro al principio y al final del video.')]; },
    Sonido: () => { const c = cur(); if (!c) return []; const v = { vol: Math.round(c.vol * 100), mv: P.music ? Math.round(P.music.vol * 100) : 80, mf: P.music ? Math.round(P.music.from) : 0 };
      v.dn = Math.round((c.dn || 0) * 100); return [c.k === 'v' ? params([['vol', 'Volumen del clip', 0, 200, 100], ['dn', 'Quitar ruido de fondo (viento, motor)', 0, 100, 0]], v, (k, x) => { if (k === 'dn') { c.dn = x / 100; clearTimeout(dnT); dnT = setTimeout(() => { if (playing) { pause(); play(); } }, 450); return; } c.vol = x / 100; if (c.src.el) c.src.el.volume = clamp(c.vol, 0, 1); }, () => snap()) : note('Las fotos no tienen sonido.'),
        c.k === 'v' && h('div', {}, h('b.lb', { textContent: 'Efecto de voz del clip' }), chips(VFX, c.vfx || '', x => { snap(); c.vfx = x; if (playing) { pause(); play(); } })), row(B('Grabar tu voz', 'mic', recVoice, true), B('Igualar volumen de todos', 'volume-2', levelAll)), row(B('Música libre', 'music', libSheet, true), B('De tus archivos', 'plus', pickMusic), P.music && B('Quitar música', 'x', () => { snap(); P.music = null; if (music) { music.pause(); music = null; } ui(); })),
        P.music ? params([['mv', 'Volumen de la música', 0, 100, 80], ['mf', 'Empezar la canción en (s)', 0, Math.max(1, Math.floor(P.music.dur - 1)), 0], ['mt', 'Terminar la canción en (s; 0 = hasta el final)', 0, Math.max(1, Math.floor(P.music.dur)), 0], ['fi', 'Entra de a poco (décimas de s)', 0, 100, 0], ['fo', 'Se va de a poco (décimas de s)', 0, 100, 0]], { ...v, mt: Math.round(P.music.to || 0), fi: Math.round((P.music.fi || 0) * 10), fo: Math.round((P.music.fo2 || 0) * 10) }, (k, x) => { if (k === 'mv') { P.music.vol = x / 100; if (music) music.volume = P.music.vol; } else if (k === 'mf') P.music.from = x; else if (k === 'mt') P.music.to = x > P.music.from + 1 ? x : 0; else if (k === 'fi') P.music.fi = x / 10; else P.music.fo2 = x / 10; }, () => snap()) : null,
        P.music ? row(B('Sugerir el mejor tramo', 'sparkles', () => { snap(); const m = P.music, T = total(), b0 = beatOf(m.buf); m.from = bestStart(m.buf, Math.min(T, m.dur), b0.beat, b0.off); m.to = 0; if (!m.fo2) m.fo2 = Math.min(1.5, T / 6); ui(); D.toast(`Tramo desde ${fmtT(m.from)}: el más movido que entra en ${fmtT(T)}`); }), B('Toda la canción', 'music', () => { snap(); P.music.from = 0; P.music.to = 0; ui(); })) : null,
        row(B('Efectos de sonido', 'volume-2', sfxSheet, true), B('Otra canción más', 'music', () => libSheet(true))), row(B('Voz en off', 'mic', voiceSheet), B('Silenciar los clips', 'volume-x', () => { snap(); for (const q of P.clips) q.vol = 0; ui(); })),
        P.voices.length ? h('div', {}, ...P.voices.map((x, j) => h('div.ly', {}, h('span.nm', { textContent: `${x.ic || '🗣'} ${fmtT(x.t0)} · ${x.s.slice(0, 40)}` }), h('button.ib', { html: icon('trash-2'), 'aria-label': 'Quitar voz', onclick: () => { snap(); P.voices.splice(j, 1); ui(); } })))) : null,
        note(P.music ? `Música: ${P.music.name}. Se repite si el video es más largo, baja sola cuando habla la voz en off y al final.` : 'Elegí música libre (no hace falta pedir permiso ni dar crédito) o una canción tuya.')]; },
    Texto: () => [h('div', {}, ...LK('text').map(x => h('div.ly', {}, h('button.nm', { textContent: `✏️ ${x.s.slice(0, 30)} · ${fmtT(x.t0)}`, onclick: () => textSheet(x) }), h('button.ib', { html: icon('trash-2'), 'aria-label': 'Quitar', onclick: () => { snap(); delL(x); ui(); draw(); } }))),
      ...LK('ov').map(o => h('div.ly', {}, h('button.nm', { textContent: `🧩 ${o.label} · ${fmtT(o.t0)}`, onclick: () => ovSheet(o) }), h('button.ib', { html: icon('trash-2'), 'aria-label': 'Quitar', onclick: () => { snap(); delL(o); ui(); draw(); } }))), !LK('text', 'ov').length ? note('Todavía no hay textos ni stickers.') : null),
      row(B('Agregar texto', 'type', () => { const T = total(), x = { id: uid(), s: 'Tu texto', t0: t, t1: Math.min(T, t + 3), st: 'redes', x: .5, y: .5, size: .08, ai: 'pop', ao: 'fade', lp: '' }; snap(); x.k = 'text'; P.layers.push(x); fontsReady([x.st]).then(() => { draw(); textSheet(x); }); }, true), B('Stickers, formas o marco', 'smile-plus', () => editFrame('ov'))), row(B('Video o foto encima', 'image', addPv)),
      note('Cada texto tiene estilo, lugar, tiempo y animación de entrada y salida. Los stickers, formas y marcos se arman en el editor de fotos sobre este cuadro.')],
    'Subtítulos': () => { const subs = P.subs, v = { size: Math.round(P.sub.size * 1000), y: Math.round(P.sub.y * 100) };
      return [row(B(subs.length ? 'Volver a crear' : 'Crear subtítulos automáticos', 'captions', autoSubs, true), B('Agregar a mano', 'plus', () => { snap(); P.subs.push({ id: uid(), s: 'Escribí acá', t0: t, t1: Math.min(total(), t + 2) }); P.subs.sort((a, b) => a.t0 - b.t0); ui(); draw(); }), subs.length ? B('Borrar todos', 'trash-2', () => { snap(); P.subs = []; ui(); draw(); }) : null),
        subs.length ? h('div', {}, seg([['Línea', 'linea'], ['De a 3 palabras', 'palabras'], ['Karaoke', 'karaoke']], P.sub.mode, m => { snap(); P.sub.mode = m; draw(); }), chips(TSTYLES.map(([k, l]) => [l, k]), P.sub.st, k => { snap(); P.sub.st = k; fontsReady([k]).then(draw); }), params([['size', 'Tamaño', 30, 120, 55], ['y', 'Altura', 10, 92, 84]], v, (k, x) => { P.sub[k] = k === 'size' ? x / 1000 : x / 100; draw(); }, () => snap()),
          h('div', { style: 'max-height:34vh;overflow:auto' }, ...subs.map(x => h('div.ly', { style: 'gap:6px;padding-left:12px' }, h('button.cp', { textContent: fmtT(x.t0), style: 'min-width:58px', onclick: () => seek(x.t0 + .01) }), h('input.nt', { value: x.s, style: 'flex:1;margin:0;min-width:0', oninput: e => { x.s = e.target.value; x.w = null; draw(); }, onchange: () => snap() }), h('button.ib', { html: icon('trash-2'), 'aria-label': 'Borrar línea', onclick: () => { snap(); P.subs.splice(P.subs.indexOf(x), 1); ui(); draw(); } }))))) : null,
        note(subs.length ? 'Tocá el tiempo para ir a esa línea y corregí el texto escribiendo. Los cambios de estilo valen para todos los subtítulos.' : 'Se escucha el sonido del video sin internet y se escribe lo que se dice, con el tiempo de cada palabra. Tarda más o menos lo mismo que dura el video.')]; },
    Efectos: () => [h('div', {}, LK('fx').length ? LK('fx').map(f => h('div.ly', {}, h('button.nm', { textContent: `🎨 ${f.label} · ${fmtT(f.t0)} a ${fmtT(f.t1)}`, onclick: () => { lsel = f; tab = 'Capa'; ui(); } }), h('button.ib', { html: icon('trash-2'), 'aria-label': 'Quitar ' + f.label, onclick: () => { snap(); delL(f); ui(); draw(); } }))) : note('Todavía no hay efectos.')),
      row(B('Agregar ajustes, filtros o efectos', 'sliders-horizontal', () => editFrame('fx'), true)), note('Se abre el editor de fotos con este cuadro. Lo que apliques de Ajustes, Filtros y Efectos se usa en todo el video.'),
      h('p.ns', { textContent: '⚡ Efectos de momento: tocá uno y se pone donde está la línea blanca', style: 'margin:10px 0 4px' }),
      (() => { const imgs = MOM.map(() => h('img', { alt: '' })), g2 = h('div.trg', {}, ...MOM.map(([nm, d], k) => h('button.trt', { onclick: () => { snap(); const T = total(), t0 = Math.min(t, Math.max(0, T - .2)); const l = addL({ k: 'mo', e: k, f: .8, label: nm, t0, t1: Math.min(T, t0 + d) }); lsel = l; tab = 'Capa'; ui(); drawRows && drawRows(); seek(t0 + Math.min(.12, d / 3)); } }, imgs[k], h('span', { textContent: nm })))); moPreviews().then(U => U.forEach((u, k) => imgs[k].src = u)).catch(() => {}); return g2; })(),
      LK('mo').length ? note(`Hay ${LK('mo').length} efectos de momento: tocá su barra ⚡ en la línea de tiempo para moverlos, cambiar su fuerza o borrarlos.`) : null],
    Encuadre: () => { const c = cur(), v = { z: Math.round(((c && c.z) ?? P.z) * 100) };
      return [note('Formato del video'), h('div', { style: 'display:flex;flex-direction:column;gap:6px;padding:0 16px' }, ...Object.keys(FMT).map(k => h('button.cp' + (P.fmt === k ? '.on' : ''), { textContent: FMTN[k], style: 'text-align:left', onclick: () => { snap(); P.fmt = k; P.cx = P.cy = .5; re(); ui(); } }))),
        note(`Clip ${P.clips.indexOf(c) + 1}: arrastrá la vista previa con un dedo para elegir qué parte se ve y con dos dedos para acercar o alejar. Cada clip guarda su propio encuadre.`),
        params([['z', 'Zoom de este clip', 100, 500, 100]], v, (k, x) => { if (c) c.z = x / 100; draw(); }, () => snap()),
        row(c && B('Centrar este clip', 'scan', () => { snap(); delete c.cx; delete c.cy; delete c.z; ui(); draw(); }), c && B('Usar este encuadre en todos', 'copy', () => { snap(); const f = { cx: c.cx ?? P.cx, cy: c.cy ?? P.cy, z: c.z ?? P.z }; for (const q of P.clips) Object.assign(q, f); D.toast('Todos los clips con el mismo encuadre'); draw(); })),
        row(P.clips.some(q => q.trk) ? B('Siguiendo a la persona: quitar', 'x', () => { snap(); for (const q of P.clips) delete q.trk; ui(); draw(); }, true) : B('Vertical siguiendo a la persona', 'scan', reframeAll)),
        c && c.k === 'v' && row(c.stab ? B('Estabilizado: quitar', 'x', () => { snap(); delete c.stab; ui(); draw(); }, true) : B('Estabilizar este clip', 'scan', () => { snap(); D.busy(async () => { const m = await stabilize(c, x => window.__prog && window.__prog(x)); D.toast(m < .004 ? 'Casi no se movía: quedó igual' : `Estabilizado (se acerca ${Math.round((c.stab.z - 1) * 100)} % para que no se vean los bordes)`); }, 'Estabilizando el video…', '🎥', 'estab', Math.max(3000, clen(c) * 600)).then(() => { ui(); seek(t); }); })),
        row(B('Girar', 'rotate-cw', () => { snap(); P.rot = (P.rot + 90) % 360; P.cx = P.cy = .5; re(); }), B('Espejar', 'flip-horizontal-2', () => { snap(); P.flip = !P.flip; draw(); }), B('Centrar todos', 'scan', () => { snap(); P.cx = P.cy = .5; P.z = 1; for (const q of P.clips) { delete q.cx; delete q.cy; delete q.z; } ui(); draw(); }))]; },
    Tapar: () => [h('div', {}, LK('hide').length ? LK('hide').map((z, i) => { const v = { f: Math.round(z.f * 100) }; return h('div', { style: 'border-top:1px solid var(--ln);padding-top:6px' }, h('div.ly', {}, h('span.nm', { textContent: z.track ? `Caras seguidas (${z.n} momentos)` : `Zona fija ${i + 1}` }), h('button.ib', { html: icon('trash-2'), 'aria-label': 'Quitar', onclick: () => { snap(); delL(z); ui(); draw(); } })), chips([['Desenfocar', 0], ['Pixelar', 1], ['Negro', 2], ...(z.track ? [] : [['Borrar', 3]])], z.mode, m => { snap(); z.mode = m; if (m === 3 && !z.fill) eraseFill(z); ui(); draw(); }), z.mode === 3 ? h('div', {}, chips([['Zona fija', 0], ['Sigue al objeto', 1]], z.fol ? 1 : 0, x => { snap(); z.fol = !!x; if (x) D.toast('Marcá la zona alrededor del objeto en el momento de la línea'); eraseFill(z); }), note(z.fill ? (z.how === 'IA' ? 'Relleno con IA: sirve para cosas quietas (un logo, un cartel) con la cámara quieta.' : 'Relleno con el fondo de otros cuadros: sirve para cosas que se mueven o pasan.') : 'Calculando…'), row(B('Volver a calcular', 'refresh-cw', () => eraseFill(z)))) : params([['f', 'Fuerza', 0, 100, 50]], v, (k, x) => { z.f = x / 100; draw(); }, () => snap()), timeParams(z)); }) : note('Nada tapado todavía.')),
      row(B('Buscar y seguir caras', 'scan-face', trackFaces, true), B(pmode === 'zone' ? 'Arrastrá en la vista…' : 'Tapar una zona', 'square-dashed', () => { pmode = pmode === 'zone' ? null : 'zone'; ui(); })), note('Las caras se buscan en todo el video y la mancha las sigue. Para una patente o un cartel, tocá «Tapar una zona» y arrastrá un rectángulo sobre la vista previa.')],
  };
  function ui() {
    if (!P) return; fitBase(); if (tab === 'Capa' && !lsel) tab = P.auto ? 'Agregar' : 'Cortar'; if (tab !== 'Tapar' && pmode === 'zone') pmode = null; if (tab === 'Encuadre') pmode = 'pan'; else if (pmode === 'pan') pmode = null;
    const ORD = ['Capa', 'Agregar', 'Collage', 'Cortar', 'Transición', 'Entrada y salida', 'Velocidad', 'Fundidos'], tkeys = [...ORD.filter(k => TABS[k]), ...Object.keys(TABS).filter(k => !ORD.includes(k))]; const tb = chips(tkeys.filter(k => (k !== 'Capa' || lsel) && (k !== 'Collage' || (cur() && cur().k === 'g'))).map(k => [k, k]), tab, k => { tab = k; if (k !== 'Capa') lsel = null; ui(); });
    dock.replaceChildren(h('div.tabs', {}, tb), h('div.cb', {}, ...TABS[tab]().filter(Boolean))); drawTrack(); showTime();
    const o = tb.querySelector('.on'); if (o) tb.scrollLeft = o.offsetLeft - tb.clientWidth / 2 + o.offsetWidth / 2;
  }

  // ---------- hojas: texto, sticker, música, voz ----------
  const low = () => { $('#sheet').classList.add('low'); $('#scrim').classList.add('low'); }; // hoja baja: se sigue viendo el video arriba
  function textSheet(x) {
    const v = { size: Math.round(x.size * 1000), x: Math.round(x.x * 100), y: Math.round(x.y * 100) }, ta = h('textarea.nt', { value: x.s, style: 'width:calc(100% - 40px);margin:4px 20px;height:64px', oninput: e => { x.s = e.target.value || ' '; draw(); }, onchange: () => snap() });
    const COLS = [['Del estilo', ''], ['Blanco', '#ffffff'], ['Amarillo', '#ffe23d'], ['Rosa', '#ff5fa2'], ['Celeste', '#4fd8ff'], ['Verde', '#5dff8a'], ['Negro', '#111111']];
    D.sheet('Texto', ta, chips(TSTYLES.map(([k, l]) => [l, k]), x.st, k => { snap(); x.st = k; fontsReady([k]).then(draw); }), chips(COLS, x.color || '', c => { snap(); x.color = c || null; draw(); }), params([['size', 'Tamaño', 30, 200, 80], ['y', 'Altura', 5, 95, 50], ['x', 'Al costado', 5, 95, 50]], v, (k, val) => { x[k] = k === 'size' ? val / 1000 : val / 100; draw(); }, () => snap()), timeParams(x), animRow(x), h('div.act', {}, D.bt('Listo', () => { D.closeSheet(); ui(); }, true))); low();
    seek(clamp(t, x.t0, x.t1 - .05));
  }
  function fitBase() { // proyecto vacío: el fondo dura lo que dura lo más largo que haya encima
    if (!P || !P.auto || !P.clips[0]) return; const c = P.clips[0]; let e = 2; for (const l of P.layers) e = Math.max(e, l.t1 || 0); for (const v of P.voices) e = Math.max(e, v.t0 + (v.len || v.buf.duration - (v.off || 0))); if (P.music && P.music.t1) e = Math.max(e, Math.min(P.music.t1, 600)); c.d = Math.min(600, e); }
  function bgClip(W, H, col = '#000000') { const x = document.createElement('canvas'); x.width = W; x.height = H; const q = x.getContext('2d'); q.fillStyle = col; q.fillRect(0, 0, W, H); return { k: 'p', src: { bmp: x, w: W, h: H }, d: 5, sp: 1, rev: false, vol: 0, tr: null, bg: col, th: x.toDataURL('image/jpeg', .6) }; }
  async function startEmpty(fmt) { boot(); if (P) free(); P = fresh(); hist = []; sel = 0; t = 0; P.auto = true; P.fmt = fmt; const [W, H] = GSIZE[fmt] || [1080, 1920]; P.clips = [bgClip(W, H)]; tab = 'Agregar'; show(); seek(0); }
  function toLayer(i) { // el clip pasa a una línea de arriba: se superpone con lo que haya debajo mientras se pisan
    if (P.clips.length < 2) return D.toast('Necesitás al menos otro clip debajo'); const c = P.clips[i], st = startOf(i); snap(); P.clips.splice(i, 1); if (P.clips[i]) P.clips[i].tr = null;
    const l = { id: uid(), k: 'pv', c, x: .5, y: .5, size: 1, fill: 1, rot: 0, op: 1, t0: Math.min(st, Math.max(0, total() - .5)), ai: 'fade', ao: 'fade', lp: '', label: (c.k === 'v' ? 'Video' : 'Foto') + ' en otra línea' }; l.t1 = Math.min(total(), l.t0 + clen(c));
    if (c.k === 'v' && P.clips.some(q => q.k === 'v' && q.src.el === c.src.el)) { c.src = { ...c.src, el: lazyEl(), lazy: true }; ensureEl(c); } /* reproductor propio: si comparte con otro clip se traban */ P.layers.push(l); sel = clamp(sel, 0, P.clips.length - 1); lsel = l; tab = 'Capa'; ui(); drawRows(); seek(l.t0 + .05); D.toast('Ahora está en otra línea: arrastrá su barra 🎞️ para que se pise con otro clip'); }
  function toMain(l) { snap(); const c = { ...l.c }; if (c.k === 'p') c.d = l.t1 - l.t0; const S = starts(); let i = S.findIndex(s2 => s2 > l.t0); if (i < 0) i = P.clips.length; P.clips.splice(i, 0, c); P.layers.splice(P.layers.indexOf(l), 1); lsel = null; sel = i; tab = 'Cortar'; ui(); drawTrack(); drawRows(); seek(startOf(i) + .01); }
  async function addPv(opt = {}) { // un video o una foto (un logo con fondo transparente, por ejemplo) arriba del video
    const L = await D.nat.pickMedia(1); if (!L.length) return; let sub = null; await D.busy(async () => { sub = await mkSub(L[0]); }, 'Cargando…', '🎞️', 'encima', 1500); if (!sub) return;
    if (sub.k === 'v') sub.vol = 0; const T = total(), full = !!opt.full, l = { id: uid(), k: 'pv', c: sub, x: .5, y: .5, size: full ? 1 : .45, fill: full ? 1 : 0, rot: 0, op: 1, t0: P.auto ? t : Math.min(t, Math.max(0, T - .5)), ai: full ? '' : 'pop', ao: full ? '' : 'fade', lp: '', tin: full ? { k: 0, d: .5 } : null, tout: full ? { k: 0, d: .5 } : null, label: sub.k === 'v' ? (full ? 'Video' : 'Video encima') : (full ? 'Foto' : 'Foto encima') }; l.t1 = P.auto ? l.t0 + (sub.k === 'v' ? clen(sub) : 3) : Math.min(T, l.t0 + (sub.k === 'v' ? clen(sub) : 3)); thumb(sub).then(() => drawRows());
    snap(); P.layers.push(l); fitBase(); lsel = l; tab = 'Capa'; ui(); drawRows(); if (!full) pvSheet(l); else seek(l.t0 + .05); }
  function pvSheet(l) { const v = { size: Math.round((l.size || .45) * 100), x: Math.round(l.x * 100), y: Math.round(l.y * 100), rot: Math.round(l.rot || 0), op: Math.round((l.op ?? 1) * 100) };
    D.sheet(l.label, params([['size', 'Tamaño', 5, 150, 45], ['x', 'Al costado', 0, 100, 50], ['y', 'Altura', 0, 100, 50], ['rot', 'Giro', -180, 180, 0], ['op', 'Opacidad', 0, 100, 100]], v, (k, x) => { if (k === 'size') l.size = x / 100; else if (k === 'x') l.x = x / 100; else if (k === 'y') l.y = x / 100; else if (k === 'rot') l.rot = x; else l.op = x / 100; draw(); }, () => snap()),
      row(B(l.fill ? 'Tamaño libre' : 'Pantalla completa', 'scan', () => { snap(); l.fill = !l.fill; l.size = l.fill ? 1 : .45; l.x = l.y = .5; D.closeSheet(); pvSheet(l); draw(); })), timeParams(l), animRow(l), keyRow(l), l.c.k === 'v' ? row(B(l.c.vol > 0 ? 'Silenciar este video' : 'Con el sonido de este video', l.c.vol > 0 ? 'volume-x' : 'volume-2', () => { snap(); l.c.vol = l.c.vol > 0 ? 0 : 1; D.closeSheet(); pvSheet(l); })) : null,
      note('Las fotos PNG con fondo transparente (como un logo) se ven sin fondo. Los videos más cortos que su barra se repiten.'), h('div.act', {}, D.bt('Listo', () => { D.closeSheet(); ui(); }, true))); low(); seek(clamp(t, l.t0, l.t1 - .05)); }
  function keyRow(l) { /* pantalla verde: quita el fondo verde o azul de la capa */
    const k = l.key, v = { t: Math.round((k ? k.t : .09) * 400), s: Math.round((k ? k.s : .06) * 400) }, set = c => { snap(); l.key = c ? { c, t: v.t / 400, s: v.s / 400 } : null; D.closeSheet(); pvSheet(l); draw(); };
    return h('div', {}, h('b.lb', { textContent: 'Quitar el fondo' }), row(l.c.mk ? B('Fondo quitado: devolverlo', 'x', () => { snap(); delete l.c.mk; D.closeSheet(); pvSheet(l); draw(); }, true) : B('Quitar el fondo con IA (sin pantalla verde)', 'scissors', async () => { D.closeSheet(); await bgRemove(l); pvSheet(l); })), h('b.lb', { textContent: 'Pantalla verde (quitar el fondo de color)' }), chips([['No', 0], ['Verde', 1], ['Azul', 2]], !k ? 0 : k.c[1] > k.c[2] ? 1 : 2, x => set(x === 1 ? [.1, .75, .2] : x === 2 ? [.1, .3, .85] : null)), k ? params([['t', 'Cuánto fondo quitar', 4, 120, 36], ['s', 'Borde suave', 1, 80, 24]], v, (q, x) => { l.key[q] = x / 400; draw(); }, () => snap()) : null); }
  function ovSheet(o) { D.sheet(o.label, timeParams(o), animRow(o), h('div.act', {}, D.bt('Listo', () => { D.closeSheet(); ui(); }, true))); low(); seek(clamp(t, o.t0, o.t1 - .05)); }
  async function useMusic(name, ab, url) { const buf = await decodeFile(ab); snap(); P.music = { buf, name, url, vol: .8, from: 0, dur: buf.duration, t0: 0, t1: total() }; if (music) music.pause(); music = new Audio(url); music.preload = 'auto'; ui(); D.toast('Música: ' + name); }
  async function pickMusic() { const b = await D.nat.pickFile('audio/*', 'audio/*'); if (!b) return; await D.busy(async () => { try { await useMusic(b.name || 'Tu canción', await b.arrayBuffer(), URL.createObjectURL(b)); } catch (e) { D.toast('Ese archivo de sonido no se pudo leer'); } }, 'Leyendo la música…', '🎵', 'musica', 1500); }
  async function libSheet(extra) {
    if (!lib) lib = await fetch('m/lista.json').then(r => r.ok ? r.json() : []).catch(() => []); if (!lib.length) return D.toast('La biblioteca de música llega en la próxima versión');
    let au = null; const stop = () => { if (au) { au.pause(); au = null; } }; const moods = [...new Set(lib.map(q => q.m))];
    const list = h('div'), show2 = m => list.replaceChildren(...lib.filter(q => q.m === m).map(q => h('div.ly', {}, h('button.ib', { html: icon('play'), 'aria-label': 'Escuchar ' + q.n, onclick: () => { const was = au && au.dataset.f === q.f; stop(); if (was) return; au = new Audio('m/' + q.f); au.dataset.f = q.f; au.play(); } }), h('button.nm', { onclick: async () => { stop(); D.closeSheet(); await D.busy(async () => { const r = await fetch('m/' + q.f), ab = await r.arrayBuffer(); if (extra) { const buf = await decodeFile(ab); snap(); P.voices.push({ buf, s: q.n, t0: t, vol: .8, ic: '🎵', off: 0, len: Math.min(buf.duration, Math.max(1, total() - t)), fo: 1.5 }); } else await useMusic(q.n, ab, 'm/' + q.f); }, 'Preparando la música…', '🎵', 'musica', 1200); } }, q.n, h('small', { textContent: `${q.m} · ${fmtT(q.d)} · ${q.a} (${q.l})` })))));
    D.sheet('Música libre', chips(moods.map(m => [m, m]), moods[0], show2), list, note('Música libre. CC0 y dominio público: se usan sin pedir permiso. CC BY y BY-SA: hay que nombrar al autor si lo publicás. NC: solo para uso personal, no comercial. Cada canción muestra su licencia.'), h('div.act', {}, D.bt('Cerrar', () => { stop(); D.closeSheet(); }))); show2(moods[0]);
  }
  function bestStart(buf, L, beat = .5, off = 0) { // el tramo de la canción de largo L con más energía (suele ser el estribillo), empezando en un compás
    const x = buf.getChannelData(0), sr = buf.sampleRate, hop = Math.round(sr / 4), n = Math.floor(x.length / hop), e = new Float32Array(n); for (let i = 0; i < n; i++) { let q = 0; for (let j = 0; j < hop; j += 8) { const v = x[i * hop + j]; q += v * v; } e[i] = Math.sqrt(q / (hop / 8)); }
    const w = Math.max(1, Math.round(L * 4)); if (w >= n) return 0; const pre = new Float32Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + e[i];
    let best = 0, bv = -1; const bar = Math.max(.25, beat * 4); for (let st = off; st + L <= buf.duration - .5; st += bar) { const i = Math.round(st * 4); if (i + w > n) break; const v = (pre[i + w] - pre[i]) / w * (st < 2 ? .9 : 1); if (v > bv) { bv = v; best = st; } } return Math.max(0, best); }
  let sfx = null;
  async function sfxSheet() { // sonidos sueltos: se ponen donde está la línea blanca, como una voz en off
    if (!sfx) sfx = await fetch('sfx/lista.json').then(r => r.ok ? r.json() : []).catch(() => []); if (!sfx.length) return D.toast('No se encontraron los sonidos');
    let au = null; const stop = () => { if (au) { au.pause(); au = null; } }; const cats = [...new Set(sfx.map(q => q.c))];
    const list = h('div'), show2 = c => list.replaceChildren(...sfx.filter(q => q.c === c).map(q => h('div.ly', {}, h('button.ib', { html: icon('play'), 'aria-label': 'Escuchar ' + q.n, onclick: () => { const was = au && au.dataset.f === q.f; stop(); if (was) return; au = new Audio('sfx/' + q.f); au.dataset.f = q.f; au.play(); } }),
      h('button.nm', { onclick: async () => { stop(); D.closeSheet(); await D.busy(async () => { const buf = await decodeFile(await (await fetch('sfx/' + q.f)).arrayBuffer()); snap(); P.voices.push({ buf, s: q.n, t0: t, vol: 1, ic: '🔊' }); }, 'Agregando el sonido…', '🔊', 'sonido', 600); ui(); drawRows(); } }, q.n, h('small', { textContent: `${fmtT(q.d)} · ${q.a} (${q.l})` })))));
    D.sheet('Efectos de sonido', chips(cats.map(c => [c, c]), cats[0], show2), list, note('Tocá ▶ para escucharlo y el nombre para ponerlo donde está la línea blanca. Después se mueve arrastrando su barra 🔊.'), h('div.act', {}, D.bt('Cerrar', () => { stop(); D.closeSheet(); }))); show2(cats[0]);
  }
  async function voiceSheet() {
    if (!D.nat.hasTTS) return D.toast('La voz en off funciona en el teléfono');
    const voices = await D.nat.ttsVoices().catch(() => []), v = { r: 100, p: 100 }; let vo = D.S.voz || (voices.find(q => /es[-_]AR/i.test(q.l)) || voices.find(q => /^es/i.test(q.l)) || voices[0] || {}).n;
    const ta = h('textarea.nt', { placeholder: 'Escribí lo que querés que diga la voz', style: 'width:calc(100% - 40px);margin:4px 20px;height:90px' });
    const say = async add => { const s = ta.value.trim(); if (!s) return D.toast('Escribí el texto'); let buf = null; await D.busy(async () => { const u = await D.nat.ttsSay(s, vo || '', v.r / 100, v.p / 100); if (!u) throw new Error('la voz no se pudo generar'); buf = await decodeFile(await (await fetch(u)).arrayBuffer()); }, 'Generando la voz…', '🗣', 'voz', 1500); if (!buf) return;
      if (!add) { actx ||= new AudioContext(); actx.resume(); const s2 = actx.createBufferSource(); s2.buffer = buf; s2.connect(actx.destination); s2.start(); return; }
      snap(); P.voices.push({ buf, s, t0: t, vol: 1 }); D.closeSheet(); ui(); D.toast(`Voz agregada en ${fmtT(t)} (${buf.duration.toFixed(1)} s)`); };
    const es = voices.filter(q => /^es/i.test(q.l)), L = (es.length ? es : voices).slice(0, 12);
    D.sheet('Voz en off', ta, L.length ? chips(L.map(q => [q.d || q.n, q.n]), vo, x => { vo = D.S.voz = x; D.keep(); }) : note('Usa la voz que tenga el teléfono.'), params([['r', 'Velocidad', 50, 200, 100], ['p', 'Tono', 50, 200, 100]], v, () => { }), h('div.act', {}, D.bt('Escuchar', () => say(false), false, 'play'), D.bt(`Agregar en ${fmtT(t)}`, () => say(true), true, 'mic')), note('Usa la voz del teléfono, sin internet si tenés la voz en español descargada. Se agrega donde está la línea blanca.'));
  }

  // ---------- gestos sobre la vista previa ----------
  const rel = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const zbox = $('#vzone');
  cv.addEventListener('pointerdown', e => { if (!P || !P.clips.length) return; if (playing) pause(); const p = rel(e);
    if (drag && drag.item && ptrs.size === 1) { ptrs.set(e.pointerId, p); const l = drag.item, [a2, b2] = [...ptrs.values()]; drag.two = { d0: pxDist(a2, b2), a0: pxAng(a2, b2), m0: [(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2], size0: l.k === 'ov' ? (l.osc || 1) : (l.size || (l.k === 'pv' ? .4 : .08)), rot0: l.k === 'ov' ? (l.orot || 0) : (l.rot || 0), pos0: l.k === 'ov' ? [l.ox || 0, l.oy || 0] : [l.x, l.y] }; drag.moved = true; try { cv.setPointerCapture(e.pointerId); } catch (_) { } return; } /* segundo dedo sobre la capa: agrandar, achicar y girar */
    if (drag && ptrs.size === 1 && drag.c) { ptrs.set(e.pointerId, p); const [a2, b2] = [...ptrs.values()]; drag.pd = Math.hypot(a2[0] - b2[0], a2[1] - b2[1]); drag.pinch = true; drag.f0.z = drag.c.z ?? P.z; try { cv.setPointerCapture(e.pointerId); } catch (_) { } return; } /* segundo dedo */
    drag = { s: p, p, cx: P.cx, cy: P.cy };
    if (lsel && ['text', 'pv', 'ov'].includes(lsel.k) && t >= lsel.t0 - .01 && t <= lsel.t1 + .01 && tab !== 'Encuadre' && tab !== 'Collage') { const l = lsel; if (l.kf && l.kf.length) Object.assign(l, Object.fromEntries(KP.map(k => [k, kfAt(l, t)[k]]).filter(q => q[1] != null))); drag.item = l; drag.i0 = l.k === 'ov' ? [l.ox || 0, l.oy || 0] : [l.x, l.y]; drag.iold = { x: l.x, y: l.y, ox: l.ox, oy: l.oy, size: l.size, rot: l.rot, osc: l.osc, orot: l.orot, kf: l.kf && l.kf.map(q => ({ ...q })) }; ptrs.set(e.pointerId, p); try { cv.setPointerCapture(e.pointerId); } catch (_) { } return; } /* la capa elegida (texto, sticker, video o foto encima) se mueve con el dedo */
    ptrs.set(e.pointerId, p); const Lg = locate(t); if (Lg) { const c = Lg.c; drag.c = c; drag.lt = Lg.lt; drag.f0 = { cx: c.cx ?? P.cx, cy: c.cy ?? P.cy, z: c.z ?? P.z }; drag.old = { cx: c.cx, cy: c.cy, z: c.z }; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; drag.pd = Math.hypot(a[0] - b[0], a[1] - b[1]); drag.pinch = true; } }
    if (tab === 'Collage' && Lg && Lg.c.k === 'g') { const ed = gridEdge(Lg.c, p); if (ed) { snap(); drag.edge = { ...ed, g: Lg.c }; } } try { cv.setPointerCapture(e.pointerId); } catch (_) { } });
  /* borde interno del collage cerca del dedo: se arrastra para cambiar el tamaño de los recuadros que lo tocan */
  async function stabilize(c, onp = () => { }) { /* mide cuánto se mueve la imagen entre cuadros (en chiquito), suaviza el recorrido de la cámara y guarda la corrección */
    const v = c.src.meta.video, rot = v.rot || 0, [uw, uh] = rot % 180 ? [v.ch, v.cw] : [v.cw, v.ch], AW = 160, AH = Math.max(32, Math.round(AW * uh / uw)), dt = 1 / 30;
    const cvs = document.createElement('canvas'); cvs.width = AW; cvs.height = AH; const g = cvs.getContext('2d', { willReadFrequently: true }), r = new Reader(c.src), X = [0], Y = [0]; let prev = null;
    const gray = () => { const d = g.getImageData(0, 0, AW, AH).data, o = new Float32Array(AW * AH); for (let i = 0; i < o.length; i++) o[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11; return o; };
    try { await r.open(c.a); const n = Math.max(2, Math.floor((c.b - c.a) / dt));
      for (let i = 0; i <= n; i++) { const f = await r.at(c.a + i * dt); if (!f) break; g.setTransform(1, 0, 0, 1, AW / 2, AH / 2); g.rotate(rot * Math.PI / 180); const dw = rot % 180 ? AH : AW, dh = rot % 180 ? AW : AH; g.drawImage(f, -dw / 2, -dh / 2, dw, dh); const cur = gray();
        if (prev) { const [dx, dy] = shiftOf(prev, cur, AW, AH); X.push(X[X.length - 1] + dx); Y.push(Y[Y.length - 1] + dy); } prev = cur; onp(i / n); if (i % 8 === 0) await sleep(0); if (D.cancelled && D.cancelled()) throw new Error('cancelado'); } } finally { r.close(); }
    const sm = a => { const o = new Float32Array(a.length), sg = 12, K = []; for (let k = -36; k <= 36; k++) K.push(Math.exp(-k * k / (2 * sg * sg))); for (let i = 0; i < a.length; i++) { let s2 = 0, w = 0; for (let k = -36; k <= 36; k++) { const j = clamp(i + k, 0, a.length - 1); s2 += a[j] * K[k + 36]; w += K[k + 36]; } o[i] = s2 / w; } return o; };
    const SX = sm(X), SY = sm(Y), cx = X.map((x, i) => (x - SX[i]) / AW), cy = Y.map((y, i) => (y - SY[i]) / AH), q98 = a => { const b = a.map(Math.abs).sort((p, q) => p - q); return b[Math.floor(b.length * .98)] || 0; };
    const m = Math.min(.12, Math.max(q98(cx), q98(cy))), z = 1 / Math.max(.75, 1 - 2 * m - .01); c.stab = { s0: c.a, dt, x: cx, y: cy, z }; return m; }
  function trackBox(GF, W, H, ri, cx0, cy0, hw0, hh0) { /* sigue un recuadro en cuadros grises: plantilla con promedio restado, búsqueda gruesa y fina, y la plantilla se actualiza de a poco */
    const hw = Math.max(4, Math.round(hw0)), hh = Math.max(4, Math.round(hh0)), st = Math.max(1, Math.round(Math.min(hw, hh) / 9)), sr = Math.max(6, Math.round(W * .09)), C = GF.map(() => null);
    const tmpl = (G, x, y) => { const o = []; let m = 0; for (let j = -hh; j <= hh; j += st) for (let i = -hw; i <= hw; i += st) { const v = G[clamp(Math.round(y + j), 0, H - 1) * W + clamp(Math.round(x + i), 0, W - 1)]; o.push(v); m += v; } m /= o.length; return Float32Array.from(o, v => v - m); };
    const cost = (G, T, x, y) => { let m = 0, n = 0; for (let j = -hh; j <= hh; j += st) for (let i = -hw; i <= hw; i += st) { m += G[clamp(y + j, 0, H - 1) * W + clamp(x + i, 0, W - 1)]; n++; } m /= n; let s2 = 0, k = 0; for (let j = -hh; j <= hh; j += st) for (let i = -hw; i <= hw; i += st) s2 += Math.abs(G[clamp(y + j, 0, H - 1) * W + clamp(x + i, 0, W - 1)] - m - T[k++]); return s2 / n; };
    const run = (from, to, dir) => { let T = tmpl(GF[from], cx0, cy0), x = Math.round(cx0), y = Math.round(cy0), vx = 0, vy = 0; for (let k = from + dir; dir > 0 ? k <= to : k >= to; k += dir) { const px = x + vx, py = y + vy; let bx = px, by = py, best = 1e9; for (let dy = -sr; dy <= sr; dy += 2) for (let dx = -sr; dx <= sr; dx += 2) { const v = cost(GF[k], T, px + dx, py + dy); if (v < best) { best = v; bx = px + dx; by = py + dy; } } let fx = bx, fy = by; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const v = cost(GF[k], T, bx + dx, by + dy); if (v < best) { best = v; fx = bx + dx; fy = by + dy; } }
        vx = Math.round((fx - x) * .6); vy = Math.round((fy - y) * .6); x = clamp(fx, 0, W - 1); y = clamp(fy, 0, H - 1); C[k] = [x / W, y / H]; const nt = tmpl(GF[k], x, y); for (let q = 0; q < T.length; q++) T[q] = T[q] * .88 + nt[q] * .12; } };
    C[ri] = [cx0 / W, cy0 / H]; run(ri, GF.length - 1, 1); run(ri, 0, -1); return C.map((c, k) => c || C[ri]); }
  function simAt(MV, tt) { /* transformación (ref -> cuadro) en un momento, interpolada; los proyectos viejos solo tenían corrimiento */ if (!MV) return null; const n = MV.P ? MV.P.length : MV.x.length, q = clamp((tt - MV.t0) / MV.dt, 0, n - 1), i = Math.floor(q), f = q - i, j = Math.min(n - 1, i + 1); if (!MV.P) { const mw = MV.mw || 1, mh = MV.mh || 1; return [1, 0, (MV.x[i] * (1 - f) + MV.x[j] * f) * mw, (MV.y[i] * (1 - f) + MV.y[j] * f) * mh]; } const A = MV.P[i], B = MV.P[j]; return A.map((v, k) => v * (1 - f) + B[k] * f); }
  function simOf(A, B, W, H, ex, gx, gy) { /* giro + acercamiento + corrimiento entre dos cuadros: se siguen bloques del paisaje y se ajusta con descarte de los que no cuadran */
    const r = 7, sr = 4, pts = []; for (let gy2 = 0; gy2 < 5; gy2++) for (let gx2 = 0; gx2 < 7; gx2++) { const cx = Math.round((gx2 + .5) * W / 7), cy = Math.round((gy2 + .5) * H / 5); if (cx < r + sr + 2 + Math.abs(gx) || cy < r + sr + 2 + Math.abs(gy) || cx >= W - r - sr - 2 - Math.abs(gx) || cy >= H - r - sr - 2 - Math.abs(gy)) continue; if (ex && cx >= ex[0] - r && cx < ex[2] + r && cy >= ex[1] - r && cy < ex[3] + r) continue;
      let m = 0, v = 0, n = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const q = A[(cy + j) * W + cx + i]; m += q; v += q * q; n++; } m /= n; if (v / n - m * m < 40) continue; /* bloque liso: no sirve para medir */
      let best = 1e9, bx = 0, by = 0; const ox = Math.round(gx), oy = Math.round(gy); for (let dy = -sr; dy <= sr; dy++) for (let dx = -sr; dx <= sr; dx++) { let s2 = 0; for (let j = -r; j <= r; j += 1) for (let i = -r; i <= r; i += 1) s2 += Math.abs(A[(cy + j) * W + cx + i] - B[(cy + j + oy + dy) * W + cx + i + ox + dx]); if (s2 < best) { best = s2; bx = ox + dx; by = oy + dy; } }
      pts.push([cx, cy, cx + bx, cy + by]); }
    const fit = P2 => { let n = 0, sx = 0, sy = 0, su = 0, sv = 0; for (const p of P2) { sx += p[0]; sy += p[1]; su += p[2]; sv += p[3]; n++; } if (n < 3) return null; sx /= n; sy /= n; su /= n; sv /= n; let num1 = 0, num2 = 0, den = 0; for (const p of P2) { const x = p[0] - sx, y = p[1] - sy, u = p[2] - su, v2 = p[3] - sv; num1 += x * u + y * v2; num2 += x * v2 - y * u; den += x * x + y * y; } if (den < 1e-6) return null; const a = num1 / den, b = num2 / den; return [a, b, su - (a * sx - b * sy), sv - (b * sx + a * sy)]; };
    let S2 = fit(pts), P2 = pts; for (let it = 0; it < 3 && S2; it++) { const e = P2.map(p => Math.hypot(S2[0] * p[0] - S2[1] * p[1] + S2[2] - p[2], S2[1] * p[0] + S2[0] * p[1] + S2[3] - p[3])), md = [...e].sort((a, b) => a - b)[e.length >> 1]; const keep = P2.filter((p, k) => e[k] <= Math.max(1.2, md * 2.5)); if (keep.length < 6 || keep.length === P2.length) break; P2 = keep; S2 = fit(P2); }
    if (!S2 || P2.length < 6 || Math.abs(Math.hypot(S2[0], S2[1]) - 1) > .15) return [1, 0, gx, gy]; /* pocos puntos confiables: solo corrimiento */ return S2; }
  function shiftOf(A, B, W, H, ex) { /* ex: rectángulo [x0, y0, x1, y1] en píxeles que no se mira (donde pasa lo que se borra) */ /* cuánto se corrió B respecto de A: búsqueda gruesa a la mitad y fina al tamaño medido */
    const sad = (a, b, w, hh, dx, dy, st) => { let s2 = 0, n = 0; const m = 6 + Math.max(Math.abs(dx), Math.abs(dy)), k = w / W, e = ex && [ex[0] * k, ex[1] * k, ex[2] * k, ex[3] * k]; for (let y = m; y < hh - m; y += st) for (let x = m; x < w - m; x += st) { if (e && x >= e[0] && x < e[2] && y >= e[1] && y < e[3]) continue; s2 += Math.abs(a[y * w + x] - b[(y + dy) * w + x + dx]); n++; } return s2 / Math.max(1, n); };
    const W2 = W >> 1, H2 = H >> 1, half = a => { const o = new Float32Array(W2 * H2); for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { const i = 2 * y * W + 2 * x; o[y * W2 + x] = (a[i] + a[i + 1] + a[i + W] + a[i + W + 1]) / 4; } return o; };
    const a2 = half(A), b2 = half(B); let bx = 0, by = 0, best = 1e9; for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) { const v = sad(a2, b2, W2, H2, dx, dy, 2); if (v < best) { best = v; bx = dx; by = dy; } }
    let fx = bx * 2, fy = by * 2; best = 1e9; let rx = fx, ry = fy; for (let dy = fy - 2; dy <= fy + 2; dy++) for (let dx = fx - 2; dx <= fx + 2; dx++) { const v = sad(A, B, W, H, dx, dy, 2); if (v < best) { best = v; rx = dx; ry = dy; } }
    const sub = (m, z, p) => { const d = m - 2 * z + p; return d > 1e-6 ? clamp((m - p) / (2 * d), -.5, .5) : 0; }; /* medio píxel: ajuste de parábola */
    return [rx + sub(sad(A, B, W, H, rx - 1, ry, 2), best, sad(A, B, W, H, rx + 1, ry, 2)), ry + sub(sad(A, B, W, H, rx, ry - 1, 2), best, sad(A, B, W, H, rx, ry + 1, 2))]; }
  async function recVoice() { /* grabar con el micrófono mientras se ve el video (sin el sonido del video, para que no se acople) */
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') return D.toast('Este teléfono no deja grabar desde la app');
    let st; try { st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { return D.toast('Sin permiso para el micrófono'); }
    const t0 = t, parts = [], mt = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(x => MediaRecorder.isTypeSupported(x)) || '', rec = new MediaRecorder(st, mt ? { mimeType: mt } : {}); rec.ondataavailable = e => e.data.size && parts.push(e.data);
    const lab = h('b', { textContent: '● Grabando 0:00', style: 'color:#ff4f6d;font-size:20px;display:block;text-align:center;margin:12px' }), t1 = performance.now(), tm = setInterval(() => { lab.textContent = '● Grabando ' + fmtT((performance.now() - t1) / 1000).replace(/\.\d$/, ''); }, 250);
    const mute = []; for (const c of P.clips) if (c.k === 'v') { mute.push([c.src.el, c.src.el.muted]); } const old = { m: music && music.volume };
    const finish = async keep => { recOn = false; clearInterval(tm); D.closeSheet(); pause(); const done = new Promise(r => rec.onstop = r); if (rec.state !== 'inactive') rec.stop(); await done; st.getTracks().forEach(x => x.stop()); if (music && old.m != null) music.volume = old.m; if (!keep || !parts.length) return;
      try { const buf = await decodeFile(await new Blob(parts, { type: rec.mimeType || 'audio/webm' }).arrayBuffer()); snap(); const v = { buf, s: 'Tu voz', t0, vol: 1 }; P.voices.push(v); lsel = v; tab = 'Capa'; ui(); D.toast(`Voz grabada (${buf.duration.toFixed(1)} s) en ${fmtT(t0)}`); } catch (e) { D.toast('No se pudo leer la grabación: ' + e.message); } };
    D.sheet('Grabar tu voz', h('p', { textContent: 'El video se reproduce sin sonido mientras hablás. Tocá Listo cuando termines.' }), lab, h('div.act', {}, D.bt('Cancelar', () => finish(false)), D.bt('Listo', () => finish(true), true)));
    recOn = true; rec.start(250); play(); for (const c of P.clips) if (c.k === 'v') c.src.el.muted = true; if (music) music.volume = 0; }
  function voiceSet(v, kind) { /* efecto de voz en una voz agregada: se guarda la original para poder volver */ v.buf0 ||= v.buf; v.fx = kind; if (!kind) { v.buf = v.buf0; return; } const b0 = v.buf0, b = new AudioBuffer({ length: b0.length, sampleRate: b0.sampleRate, numberOfChannels: b0.numberOfChannels }); for (let i = 0; i < b0.numberOfChannels; i++) b.copyToChannel(voiceFx(b0.getChannelData(i), b0.sampleRate, kind), i); v.buf = b; if (playing) { pause(); play(); } D.toast('Voz: ' + VFX.find(q => q[1] === kind)[0]); }
  // ---------- cuadros para analizar (sin capas encima) ----------
  async function srcFrames(c, a, b, fps, AW, cb) { /* cuadros del archivo de un clip, derechos y chiquitos */ const v = c.src.meta.video, rot = v.rot || 0, [uw, uh] = rot % 180 ? [v.ch, v.cw] : [v.cw, v.ch], AH = Math.max(16, Math.round(AW * uh / uw)), cvs = document.createElement('canvas'); cvs.width = AW; cvs.height = AH; const g = cvs.getContext('2d', { willReadFrequently: true }), r = new Reader(c.src);
    try { await r.open(a); const n = Math.max(1, Math.floor((b - a) * fps)); for (let i = 0; i <= n; i++) { const s0 = a + i / fps, f = await r.at(s0); if (!f) break; g.setTransform(1, 0, 0, 1, AW / 2, AH / 2); g.rotate(rot * Math.PI / 180); const dw = rot % 180 ? AH : AW, dh = rot % 180 ? AW : AH; g.drawImage(f, -dw / 2, -dh / 2, dw, dh); await cb(g.getImageData(0, 0, AW, AH).data, AW, AH, s0, i / n); if (D.cancelled && D.cancelled()) throw new Error('cancelado'); } } finally { r.close(); } }
  async function reframeAll() { /* pasa a vertical y cada clip sigue a la persona (cara) */
    const L = P.clips.filter(c => c.k === 'v'); if (!L.length) return D.toast('No hay videos'); const asp = aspect(); if (asp > .8) { snap(); P.fmt = '9:16'; } else snap(); let ok = 0;
    await D.busy(async () => { for (const [k, c] of L.entries()) { const X = [], Y = []; await srcFrames(c, c.a, c.b, 3, 320, async (px, w, hh, s0, f) => { const r = await ai('faces', { px: new Uint8Array(px.buffer), w, h: hh }).catch(() => ({ faces: [] })); const F = r.faces.sort((p, q) => q.w * q.h - p.w * p.h)[0]; X.push(F ? F.x / w : null); Y.push(F ? (F.y + F.h * .35) / hh : null); window.__prog && window.__prog((k + f) / L.length); });
        if (!X.some(x => x != null)) continue; let last = X.find(x => x != null), lastY = Y.find(y => y != null); for (let i = 0; i < X.length; i++) { if (X[i] == null) { X[i] = last; Y[i] = lastY; } else { last = X[i]; lastY = Y[i]; } }
        const sm = a => a.map((_, i) => { let s2 = 0, w = 0; for (let j = -4; j <= 4; j++) { const q = clamp(i + j, 0, a.length - 1), g = Math.exp(-j * j / 4.5); s2 += a[q] * g; w += g; } return s2 / w; }); c.trk = { s0: c.a, dt: 1 / 3, x: sm(X), y: sm(Y) }; ok++; } rest(); }, 'Buscando a la persona…', '🎯', 'reencuadre', Math.max(3000, total() * 900));
    D.toast(ok ? `Vertical, siguiendo a la persona en ${ok} clip${ok > 1 ? 's' : ''}` : 'No encontré caras para seguir; queda centrado'); ui(); re(); }
  async function trackLayer(l) { /* el texto o sticker sigue a lo que tiene abajo: se busca ese pedacito en cada cuadro y se guardan puntos clave */
    const [W, H] = dims(360), cur = l.kf && l.kf.length ? kfAt(l, t) : l, piv = l.piv || [.5, .5], p0 = l.k === 'ov' ? [piv[0] + (cur.ox || 0), piv[1] + (cur.oy || 0)] : [cur.x, cur.y], R0 = Math.round(Math.max(10, .045 * Math.max(W, H))), S0 = Math.round(.07 * Math.max(W, H)), pts = []; let T = null, cx = p0[0] * W, cy = p0[1] * H;
    const gray = px => { const o = new Float32Array(W * H); for (let i = 0; i < o.length; i++) o[i] = px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11; return o; };
    const patch = (G2, x, y) => { const o = new Float32Array((2 * R0 + 1) ** 2); let k = 0, m = 0; for (let j = -R0; j <= R0; j++) for (let i = -R0; i <= R0; i++) { const v = G2[clamp(Math.round(y + j), 0, H - 1) * W + clamp(Math.round(x + i), 0, W - 1)]; o[k++] = v; m += v; } m /= o.length; for (let q = 0; q < o.length; q++) o[q] -= m; return o; };
    const cost = (G2, x, y, st) => { let s2 = 0, m = 0, n = 0; for (let j = -R0; j <= R0; j += st) for (let i = -R0; i <= R0; i += st) { m += G2[clamp(y + j, 0, H - 1) * W + clamp(x + i, 0, W - 1)]; n++; } m /= n; for (let j = -R0, k = 0; j <= R0; j += st) for (let i = -R0; i <= R0; i += st) { s2 += Math.abs(G2[clamp(y + j, 0, H - 1) * W + clamp(x + i, 0, W - 1)] - m - T[(j + R0) * (2 * R0 + 1) + i + R0]); } return s2 / n; };
    await D.busy(async () => { await walk({ fps: 15, Q: [W, H], o: { ov: false, fx: false, hides: false, fade: false, mark: null }, from: t, until: l.t1, each: async (a, w, hh, i, tt) => { const G2 = gray(readTex(a, W, H).px); if (!T) { T = patch(G2, cx, cy); pts.push([tt, cx / W, cy / H]); return; }
        let bx = Math.round(cx), by = Math.round(cy), best = 1e9; for (let dy = -S0; dy <= S0; dy += 2) for (let dx = -S0; dx <= S0; dx += 2) { const v = cost(G2, Math.round(cx) + dx, Math.round(cy) + dy, 2); if (v < best) { best = v; bx = Math.round(cx) + dx; by = Math.round(cy) + dy; } }
        let fx = bx, fy = by; best = 1e9; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const v = cost(G2, bx + dx, by + dy, 1); if (v < best) { best = v; fx = bx + dx; fy = by + dy; } }
        cx = fx; cy = fy; const nt = patch(G2, cx, cy); for (let q = 0; q < T.length; q++) T[q] = T[q] * .85 + nt[q] * .15; pts.push([tt, cx / W, cy / H]); window.__prog && window.__prog((tt - t) / Math.max(.1, l.t1 - t)); } }); }, 'Siguiendo el movimiento…', '🎯', 'seguir', Math.max(2000, (l.t1 - t) * 700));
    if (pts.length < 3) return D.toast('Muy corto para seguir'); snap(); const base = Object.fromEntries(KP.map(k => [k, cur[k]]).filter(q => q[1] != null)); l.kf = (l.kf || []).filter(q => q.t < t - .01 || q.t > l.t1 + .01);
    for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)], b = pts[i], c2 = pts[Math.min(pts.length - 1, i + 1)], x = (a[1] + 2 * b[1] + c2[1]) / 4, y = (a[2] + 2 * b[2] + c2[2]) / 4, k = { ...base, t: b[0] }; if (l.k === 'ov') { k.ox = x - piv[0]; k.oy = y - piv[1]; } else { k.x = x; k.y = y; } l.kf.push(k); } l.kf.sort((a, b) => a.t - b.t); D.toast('Listo: la capa sigue el movimiento'); ui(); draw(); }
  async function bgRemove(l) { /* quita el fondo de un video o foto encima, cuadro por cuadro, con el modelo de sujeto */
    const c = l.c, M = []; let mw = 0, mh = 0;
    await D.busy(async () => { const put = async (px, w, hh) => { const r = await ai('subject', { px: new Uint8Array(px.buffer || px), w, h: hh, force: true }); if (r.none) { M.push(new Uint8Array((mw || w) * (mh || hh))); return; } mw = r.w; mh = r.h; M.push(r.m instanceof Uint8Array ? r.m : Uint8Array.from(r.m)); };
      if (c.k === 'p') { const b = c.src.bmp, w = Math.min(512, b.width), hh = Math.round(w * b.height / b.width), cv = h('canvas', { width: w, height: hh }), g = cv.getContext('2d'); g.drawImage(b, 0, 0, w, hh); await put(g.getImageData(0, 0, w, hh).data, w, hh); }
      else await srcFrames(c, c.a, c.b, 6, 384, async (px, w, hh, s0, f) => { await put(px, w, hh); window.__prog && window.__prog(f); }); rest(); }, 'Quitando el fondo cuadro por cuadro…', '✂️', 'fondovideo', Math.max(3000, clen(c) * 6 * 700));
    if (!M.length || !mw) return D.toast('No distingo a una persona u objeto'); snap(); c.mk = { s0: c.k === 'v' ? c.a : 0, dt: c.k === 'v' ? 1 / 6 : 1e9, w: mw, h: mh, m: M }; D.toast('Fondo quitado'); draw(); }
  async function eraseFill(z) { /* borrar algo: con muchos cuadros se arma el fondo (mediana); si lo de adelante no se movía, se rellena con IA */
    const b0 = z.r[0], mg = .35; let r = [b0.x - b0.rx, b0.y - b0.ry, b0.rx * 2, b0.ry * 2], R2 = [clamp(r[0] - r[2] * mg, 0, 1), clamp(r[1] - r[3] * mg, 0, 1)]; R2.push(clamp(r[0] + r[2] * (1 + mg), 0, 1) - R2[0], clamp(r[1] + r[3] * (1 + mg), 0, 1) - R2[1]);
    let [W, H] = dims(540); const S = []; let x0 = Math.floor(R2[0] * W), y0 = Math.floor(R2[1] * H), pw = Math.max(8, Math.round(R2[2] * W)), ph = Math.max(8, Math.round(R2[3] * H)), TB = null; const t0 = z.t0 ?? 0, t1 = Math.min(z.t1 ?? total(), total()), fps = Math.min(15, (z.fol ? 30 : 40) / Math.max(.2, t1 - t0)); let res = null;
    let MV = null; await D.busy(async () => {
      { /* 1) cuadros chicos a 12 por segundo: sirven para seguir al objeto y para medir la cámara */ const [mw, mh] = dims(320), TM = [], GF = [];
        await walk({ fps: 12, Q: [mw, mh], o: { ov: false, fx: false, hides: false, fade: false, mark: null }, from: t0, until: t1, each: async (a, w, hh, i, tt) => { const px = readTex(a, mw, mh).px, g2 = new Uint8Array(mw * mh); for (let q = 0; q < g2.length; q++) g2[q] = px[q * 4] * .3 + px[q * 4 + 1] * .59 + px[q * 4 + 2] * .11; GF.push(g2); TM.push(tt); window.__prog && window.__prog(TM.length / (12 * (t1 - t0) + 1) * .2); } });
        const ri = TM.reduce((b, q, i) => Math.abs(q - t) < Math.abs(TM[b] - t) ? i : b, 0), r0 = r.slice();
        let BX = TM.map(() => [r0[0] + r0[2] / 2, r0[1] + r0[3] / 2]); if (z.fol && GF.length > 1) BX = trackBox(GF, mw, mh, ri, (r0[0] + r0[2] / 2) * mw, (r0[1] + r0[3] / 2) * mh, r0[2] / 2 * mw, r0[3] / 2 * mh); /* la zona sigue al objeto, para adelante y para atrás desde la línea */
        const EXk = k => { if (r0[2] * r0[3] > .6) return null; const c = BX[k], hw = r0[2] * .6, hh = r0[3] * .6; return [(c[0] - hw) * mw, (c[1] - hh) * mh, (c[0] + hw) * mw, (c[1] + hh) * mh]; };
        const MX = [0], MY = [0], PS = []; let tex = 0, ntx = 0; { const E0 = EXk(ri); for (let y = 1; y < mh - 1; y += 2) for (let x = 1; x < mw - 1; x += 2) { if (E0 && x >= E0[0] && x < E0[2] && y >= E0[1] && y < E0[3]) continue; const g2 = GF[ri]; tex += Math.abs(g2[y * mw + x + 1] - g2[y * mw + x - 1]) + Math.abs(g2[(y + 1) * mw + x] - g2[(y - 1) * mw + x]); ntx++; } }
        for (let k = 1; k < GF.length; k++) { const E = EXk(k - 1), [dx, dy] = shiftOf(GF[k - 1], GF[k], mw, mh, E); MX.push(MX[k - 1] + dx / mw); MY.push(MY[k - 1] + dy / mh); PS.push(simOf(GF[k - 1], GF[k], mw, mh, E, dx, dy)); if (k % 6 === 0) { window.__prog && window.__prog(.2 + k / GF.length * .1); await sleep(0); } }
        const rx = MX[ri], ry = MY[ri]; let mx = 0; for (let k = 0; k < MX.length; k++) { MX[k] -= rx; MY[k] -= ry; mx = Math.max(mx, Math.abs(MX[k]), Math.abs(MY[k])); }
        const A = [[1, 0, 0, 0]], cmp = (S2, M) => [S2[0] * M[0] - S2[1] * M[1], S2[1] * M[0] + S2[0] * M[1], S2[0] * M[2] - S2[1] * M[3] + S2[2], S2[1] * M[2] + S2[0] * M[3] + S2[3]], inv = M => { const d = M[0] * M[0] + M[1] * M[1], a2 = M[0] / d, b2 = -M[1] / d; return [a2, b2, -(a2 * M[2] - b2 * M[3]), -(b2 * M[2] + a2 * M[3])]; };
        for (const S2 of PS) A.push(cmp(S2, A[A.length - 1])); const Ar = inv(A[ri]), PM = A.map(M => cmp(M, Ar)); let rot = 0, zm = 0; for (const M of PM) { rot = Math.max(rot, Math.abs(Math.atan2(M[1], M[0]))); zm = Math.max(zm, Math.abs(Math.hypot(M[0], M[1]) - 1)); }
        if ((mx > .006 || rot > .004 || zm > .006) && TM.length > 1 && tex / Math.max(1, ntx) > 6) MV = { t0: TM[0], dt: (TM[TM.length - 1] - TM[0]) / Math.max(1, TM.length - 1), P: PM, mw, mh, x: MX, y: MY }; /* sin textura alrededor no se puede medir la cámara: se la toma como quieta */
        if (z.fol && GF.length > 1) { /* recorrido del objeto pasado a la imagen de referencia: la zona a reconstruir es todo ese recorrido */ const RC = BX.map((c, k) => { if (!MV) return c; const I = inv(PM[k]), X = c[0] * mw, Y = c[1] * mh; return [(I[0] * X - I[1] * Y + I[2]) / mw, (I[1] * X + I[0] * Y + I[3]) / mh]; }), hw = r0[2] / 2 * 1.12, hh = r0[3] / 2 * 1.12;
          let ax = 1, ay = 1, bx = 0, by = 0; for (const c of RC) { ax = Math.min(ax, c[0] - hw); ay = Math.min(ay, c[1] - hh); bx = Math.max(bx, c[0] + hw); by = Math.max(by, c[1] + hh); } const lo = MV ? -.6 : 0, hi = MV ? 1.6 : 1; /* con la cámara en movimiento, el recorrido puede salirse del cuadro de referencia: igual se ve en otros cuadros */ ax = clamp(ax, lo, hi); ay = clamp(ay, lo, hi); bx = clamp(bx, lo, hi); by = clamp(by, lo, hi);
          r = [ax, ay, Math.max(.02, bx - ax), Math.max(.02, by - ay)]; R2 = [clamp(r[0] - r0[2] * mg, lo, hi), clamp(r[1] - r0[3] * mg, lo, hi)]; R2.push(clamp(r[0] + r[2] + r0[2] * mg, lo, hi) - R2[0], clamp(r[1] + r[3] + r0[3] * mg, lo, hi) - R2[1]);
          x0 = Math.floor(R2[0] * W); y0 = Math.floor(R2[1] * H); pw = Math.max(8, Math.round(R2[2] * W)); ph = Math.max(8, Math.round(R2[3] * H)); if (pw * ph > 700000) { const f = Math.sqrt(700000 / (pw * ph)); W = Math.round(W * f); H = Math.round(H * f); x0 = Math.floor(R2[0] * W); y0 = Math.floor(R2[1] * H); pw = Math.max(8, Math.round(R2[2] * W)); ph = Math.max(8, Math.round(R2[3] * H)); } /* recorrido largo: se arma a menos resolución para no llenar la memoria */ TB = { t0: TM[0], dt: (TM[TM.length - 1] - TM[0]) / Math.max(1, TM.length - 1), c: RC, hw, hh }; } }
      const mvAt = tt => simAt(MV, tt);
      /* 2) la zona de cada cuadro, corrida con la cámara para que todos queden alineados con el de referencia */
      await walk({ fps, Q: [W, H], o: { ov: false, fx: false, hides: false, fade: false, mark: null }, from: t0, until: t1, each: async (a, w, hh, i, tt) => { const px = readTex(a, W, H).px, o = new Uint8Array(pw * ph * 4), M = mvAt(tt);
        if (!M) { for (let y = 0; y < ph; y++) o.set(px.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + pw) * 4), y * pw * 4); }
        else { const kx = MV.mw / W, ky = MV.mh / H; for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { const rx2 = (x0 + x) * kx, ry2 = (y0 + y) * ky, fx = (M[0] * rx2 - M[1] * ry2 + M[2]) / kx, fy = (M[1] * rx2 + M[0] * ry2 + M[3]) / ky, xi = Math.floor(fx), yi = Math.floor(fy); if (xi < 0 || yi < 0 || xi >= W - 1 || yi >= H - 1) continue; const u = fx - xi, v = fy - yi, i0 = (yi * W + xi) * 4, i1 = i0 + 4, i2 = i0 + W * 4, i3 = i2 + 4, oo = (y * pw + x) * 4; for (let c = 0; c < 3; c++) o[oo + c] = px[i0 + c] * (1 - u) * (1 - v) + px[i1 + c] * u * (1 - v) + px[i2 + c] * (1 - u) * v + px[i3 + c] * u * v; o[oo + 3] = 255; } } /* cada píxel de la zona se busca donde está en este cuadro (con giro y acercamiento); lo que cae afuera no cuenta */
        S.push(o); window.__prog && window.__prog(.25 + S.length / (fps * (t1 - t0) + 1) * .5); } });
      const n = pw * ph, med = new Uint8ClampedArray(n * 4), N = S.length;
      const M0 = new Float32Array(n * 3); for (let p = 0; p < n; p++) { const o = p * 4; const VS = S.filter(F => F[o + 3]); const v = [0, 1, 2].map(c => { const a2 = (VS.length ? VS : S).map(F => F[o + c]).sort((x, y) => x - y); return a2[a2.length >> 1]; }); M0.set(v, p * 3); }
      const pred = (x, y) => { const u = x / (pw - 1), v = y / (ph - 1), e = (xx, yy) => M0.subarray((yy * pw + xx) * 3, (yy * pw + xx) * 3 + 3), L = e(1, y), Rr = e(pw - 2, y), T = e(x, 1), Bo = e(x, ph - 2); return [0, 1, 2].map(c => ((1 - u) * L[c] + u * Rr[c] + (1 - v) * T[c] + v * Bo[c]) / 2); }; /* cómo sería el fondo según lo que hay alrededor de la zona */
      const ixA = Math.round((r[0] - R2[0]) / R2[2] * pw), iyA = Math.round((r[1] - R2[1]) / R2[3] * ph), iwA = Math.round(r[2] / R2[2] * pw), ihA = Math.round(r[3] / R2[3] * ph); let fe2 = 0, fn = 0; for (let y = 1; y < ph - 1; y += 2) for (let x = 1; x < pw - 1; x += 2) { if (x >= ixA && x < ixA + iwA && y >= iyA && y < iyA + ihA) continue; const P0 = pred(x, y), q = (y * pw + x) * 3; fe2 += Math.abs(P0[0] - M0[q]) + Math.abs(P0[1] - M0[q + 1]) + Math.abs(P0[2] - M0[q + 2]); fn++; }
      const smooth = fn > 20 && fe2 / fn < 30; z.smooth = smooth; /* fondo parejo (pared, cielo, pantalla): se puede adivinar desde los bordes; con textura (árboles, gente) no */
      for (let p = 0; p < n; p++) { const o = p * 4, x = p % pw, y = p / pw | 0, P0 = smooth ? pred(x, y) : null; let bk = 0, bc = -1, bs = 1e9; const cs = []; for (let k = 0; k < N; k++) { let c = 0; const A = S[k]; if (!A[o + 3]) { cs.push(-1); continue; } for (let j = 0; j < N; j++) { const B = S[j]; if (B[o + 3] && Math.abs(A[o] - B[o]) + Math.abs(A[o + 1] - B[o + 1]) + Math.abs(A[o + 2] - B[o + 2]) < 36) c++; } cs.push(c); if (c > bc) { bc = c; bk = k; } }
        if (smooth) for (let k = 0; k < N; k++) if (cs[k] >= Math.max(2, N * .15)) { const A = S[k], sc = Math.abs(A[o] - P0[0]) + Math.abs(A[o + 1] - P0[1]) + Math.abs(A[o + 2] - P0[2]) - cs[k] / N * 40; if (sc < bs) { bs = sc; bk = k; } } /* entre los colores que se repiten bastante, gana el que más se parece a lo de alrededor */ let r = 0, gg = 0, bb = 0, m = 0; const A = S[bk]; for (let j = 0; j < N; j++) { const B = S[j]; if (B[o + 3] && Math.abs(A[o] - B[o]) + Math.abs(A[o + 1] - B[o + 1]) + Math.abs(A[o + 2] - B[o + 2]) < 36) { r += B[o]; gg += B[o + 1]; bb += B[o + 2]; m++; } } if (m) { med[o] = r / m; med[o + 1] = gg / m; med[o + 2] = bb / m; } else { med[o] = M0[p * 3]; med[o + 1] = M0[p * 3 + 1]; med[o + 2] = M0[p * 3 + 2]; } med[o + 3] = 255; } /* por píxel, el color que más se repite en el tiempo: el fondo quieto le gana a lo que pasa */
      const ix0 = Math.round((r[0] - R2[0]) / R2[2] * pw), iy0 = Math.round((r[1] - R2[1]) / R2[3] * ph), iw = Math.round(r[2] / R2[2] * pw), ih = Math.round(r[3] / R2[3] * ph); let d = 0, nn = 0; for (let y = iy0; y < iy0 + ih; y++) for (let x = ix0; x < ix0 + iw; x++) { const i = (y * pw + x) * 4; d += Math.abs(med[i] - S[0][i]) + Math.abs(med[i + 1] - S[0][i + 1]); nn++; }
      let out = med; if (d / Math.max(1, nn) < 14) { const mk = new Uint8Array(n); for (let y = Math.max(0, iy0 - 2); y < Math.min(ph, iy0 + ih + 2); y++) for (let x = Math.max(0, ix0 - 2); x < Math.min(pw, ix0 + iw + 2); x++) mk[y * pw + x] = 255; const q = await ai('inpaint', { px: new Uint8Array(med.buffer), mk, w: pw, h: ph }); rest(); out = new Uint8ClampedArray(q.o.buffer ? q.o : Uint8Array.from(q.o)); z.how = 'IA'; } else if (!z.smooth) { z.how = 'fondo'; out = med; } else { /* lo que se mueve: en cada cuadro se marca la figura entera del objeto (no solo sus bordes) y el fondo se arma con los cuadros donde ese lugar quedó libre; lo que nunca se vio se rellena con IA */
        const B = new Float32Array(n * 3); for (let p = 0; p < n; p++) { B[p * 3] = med[p * 4]; B[p * 3 + 1] = med[p * 4 + 1]; B[p * 3 + 2] = med[p * 4 + 2]; } let hole = new Uint8Array(n); const Fk = S.map(() => new Uint8Array(n)), rd = Math.max(2, Math.round(Math.min(pw, ph) * .03));
        for (let it = 0; it < 3; it++) {
          for (let k = 0; k < N; k++) { const A = S[k], D = new Uint8Array(n); let any = 0; for (let p = 0; p < n; p++) { const o = p * 4; if (Math.abs(A[o] - B[p * 3]) + Math.abs(A[o + 1] - B[p * 3 + 1]) + Math.abs(A[o + 2] - B[p * 3 + 2]) > 42) { D[p] = 1; any++; } }
            const F = Fk[k]; F.fill(0); if (any < n * .002) continue; const Rw = new Uint8Array(n), Cl = new Uint8Array(n);
            for (let y = 0; y < ph; y++) { let a0 = -1, a1 = -1; for (let x = 0; x < pw; x++) if (D[y * pw + x]) { if (a0 < 0) a0 = x; a1 = x; } if (a0 >= 0) for (let x = a0; x <= a1; x++) Rw[y * pw + x] = 1; }
            for (let x = 0; x < pw; x++) { let a0 = -1, a1 = -1; for (let y = 0; y < ph; y++) if (D[y * pw + x]) { if (a0 < 0) a0 = y; a1 = y; } if (a0 >= 0) for (let y = a0; y <= a1; y++) Cl[y * pw + x] = 1; }
            const H2 = new Uint8Array(n); for (let p = 0; p < n; p++) H2[p] = Rw[p] & Cl[p] | D[p]; /* figura llena: entre los bordes que se ven, en filas y columnas */
            const rowD = new Uint8Array(n); for (let y = 0; y < ph; y++) { let last = -1e9; for (let x = 0; x < pw; x++) { if (H2[y * pw + x]) last = x; if (x - last <= rd) rowD[y * pw + x] = 1; } last = 1e9; for (let x = pw - 1; x >= 0; x--) { if (H2[y * pw + x]) last = x; if (last - x <= rd) rowD[y * pw + x] = 1; } }
            for (let x = 0; x < pw; x++) { let last = -1e9; for (let y = 0; y < ph; y++) { if (rowD[y * pw + x]) last = y; if (y - last <= rd) F[y * pw + x] = 1; } last = 1e9; for (let y = ph - 1; y >= 0; y--) { if (rowD[y * pw + x]) last = y; if (last - y <= rd) F[y * pw + x] = 1; } } }
          hole = new Uint8Array(n); for (let p = 0; p < n; p++) { let r = 0, gg = 0, bb = 0, m = 0; for (let k = 0; k < N; k++) if (!Fk[k][p] && S[k][p * 4 + 3]) { const o = p * 4; r += S[k][o]; gg += S[k][o + 1]; bb += S[k][o + 2]; m++; } if (m) { B[p * 3] = r / m; B[p * 3 + 1] = gg / m; B[p * 3 + 2] = bb / m; } else hole[p] = 1; } }
        for (let p = 0; p < n; p++) { med[p * 4] = B[p * 3]; med[p * 4 + 1] = B[p * 3 + 1]; med[p * 4 + 2] = B[p * 3 + 2]; }
        let nh = 0; for (let p = 0; p < n; p++) nh += hole[p]; z.how = 'fondo';
        if (nh > 0) { const mk = new Uint8Array(n); for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) if (hole[y * pw + x]) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const yy = y + j, xx = x + i; if (yy >= 0 && yy < ph && xx >= 0 && xx < pw) mk[yy * pw + xx] = 255; }
          const q = await ai('inpaint', { px: new Uint8Array(med.buffer), mk, w: pw, h: ph }).catch(() => null); rest(); if (q) { const o2 = q.o.buffer ? q.o : Uint8Array.from(q.o); for (let p = 0; p < n; p++) if (mk[p]) { med[p * 4] = o2[p * 4]; med[p * 4 + 1] = o2[p * 4 + 1]; med[p * 4 + 2] = o2[p * 4 + 2]; } z.how = 'fondo+IA'; } }
        out = med; }
      const cv = h('canvas', { width: pw, height: ph }), g = cv.getContext('2d'); g.putImageData(new ImageData(new Uint8ClampedArray(out), pw, ph), 0, 0); res = { c: cv, ib: [ix0 / pw, iy0 / ph, iw / pw, ih / ph], fe: .06, mv: MV, tb: TB }; } /* el parche queda entero; el borde suave y el ajuste de color se hacen al dibujar */, 'Armando el fondo…', '🧽', 'borrarvideo', Math.max(4000, (t1 - t0) * 400));
    if (!res) return; snap(); z.fill = { c: res.c, r: R2, ib: res.ib, fe: res.fe, mv: res.mv, tb: res.tb }; D.toast((res.mv ? 'Cámara en movimiento: alineado. ' : '') + (z.how === 'IA' ? 'Relleno con IA (lo de adelante no se movía)' : z.how === 'fondo+IA' ? 'Borrado con el fondo de otros cuadros; lo que nunca se vio, con IA' : 'Borrado con el fondo de otros cuadros')); ui(); draw(); }
  async function levelAll() { /* volumen parejo: mide qué tan fuerte suena cada clip (sin contar los silencios) y los lleva al mismo nivel */
    const L = [...P.clips.filter(c => c.k === 'v' && c.src.meta.audio), ...P.layers.filter(l => l.k === 'pv' && l.c.k === 'v' && l.c.src.meta.audio).map(l => l.c)]; if (!L.length) return D.toast('No hay videos con sonido'); const lv = new Map();
    await D.busy(async () => { for (const [i, c] of L.entries()) { const pcm = await clipAudio(c); window.__prog && window.__prog((i + 1) / L.length); if (!pcm) continue; const x = pcm.ch[0], fr = Math.round(pcm.sr * .05), R = []; for (let o = 0; o + fr <= x.length; o += fr) { let e = 0; for (let j = o; j < o + fr; j++) e += x[j] * x[j]; R.push(Math.sqrt(e / fr)); } R.sort((a, b) => a - b); const loud = R[Math.floor(R.length * .9)] || 0; if (loud > 1e-4) lv.set(c, loud); } }, 'Midiendo el volumen…', '🔊', 'nivel', 1500 * L.length);
    if (!lv.size) return D.toast('Los videos no tienen sonido para igualar'); const target = .12; snap(); for (const [c, loud] of lv) c.vol = Math.round(clamp(target / loud, .15, 2) * 100) / 100; D.toast(`Volumen igualado en ${lv.size} clip${lv.size > 1 ? 's' : ''}`); ui(); }
  async function freezeHere(d = 2) { /* congela el cuadro de la línea: parte el clip y pone esa imagen quieta en el medio */
    const L = locate(t); if (!L || L.c.k !== 'v') return D.toast('Poné la línea sobre un video'); let cvs = null;
    await D.busy(async () => { cvs = await frameCanvas({ fx: false, ov: false, hides: false, fade: false, mark: null }); }, 'Congelando el cuadro…', '🧊', 'congelar', 1200); if (!cvs) return;
    const b = await new Promise(r => cvs.toBlob(r, 'image/jpeg', .95)), ph = await mkPhoto(b); snap(); Object.assign(ph, { d, frz: 1, tr: null, nocut: 1 }); thumb(ph);
    const c1 = L.c; if (L.lt > .05 && clen(c1) - L.lt > .05) { const s0 = srcT(c1, L.lt), c2 = { ...c1, tr: null, nocut: 1 }; if (c1.rev) { c2.b = s0; c1.a = s0; } else { c1.b = s0; c2.a = s0; } P.clips.splice(L.i + 1, 0, ph, c2); thumb(c2); } else P.clips.splice(L.lt <= .05 ? L.i : L.i + 1, 0, ph);
    sel = P.clips.indexOf(ph); D.toast(`Cuadro congelado ${d} s`); ui(); re(); }
  function speedHere(sp) { /* parte el clip alrededor de la línea: el tramo del medio cambia de velocidad, con una rampa corta a cada lado para que no salte */
    const L = locate(t); if (!L || L.c.k !== 'v' || L.c.rev) return D.toast('Poné la línea dentro de un video'); const c = L.c, s0 = srcT(c, L.lt), half = sp < 1 ? .7 : 1.5, ramp = .35, w0 = Math.max(c.a, s0 - half), w1 = Math.min(c.b, s0 + half);
    if (w1 - w0 < .3) return D.toast('El tramo es muy corto'); snap(); const mid = Math.sqrt(sp * c.sp), parts = [];
    const r0 = Math.max(c.a, w0 - ramp), r1 = Math.min(c.b, w1 + ramp);
    if (r0 - c.a > .05) parts.push({ ...c, b: r0 }); if (w0 - r0 > .05) parts.push({ ...c, a: r0, b: w0, sp: mid, tr: null, nocut: 1 }); parts.push({ ...c, a: w0, b: w1, sp, tr: null, nocut: 1 }); if (r1 - w1 > .05) parts.push({ ...c, a: w1, b: r1, sp: mid, tr: null, nocut: 1 }); if (c.b - r1 > .05) parts.push({ ...c, a: r1, tr: null, nocut: 1 });
    parts[0].tr = c.tr; delete parts[0].nocut; if (c.nocut) parts[0].nocut = 1; P.clips.splice(L.i, 1, ...parts); sel = L.i + parts.findIndex(q => q.sp === sp); D.toast(sp < 1 ? 'Cámara lenta en ese tramo' : 'Más rápido en ese tramo'); ui(); re(); }
  function gridEdge(gc, p) { const tol = .035; let best = null; for (const ax of [0, 1]) { const pv = p[ax], po = p[1 - ax]; for (const x of gc.cells) { for (const v of [x.r[ax], x.r[ax] + x.r[ax + 2]]) { if (v < .01 || v > .99) continue; const d = Math.abs(pv - v); if (d > tol || (best && d >= best.d)) continue; const touch = gc.cells.some(q => (Math.abs(q.r[ax] - v) < 1e-3 || Math.abs(q.r[ax] + q.r[ax + 2] - v) < 1e-3) && po >= q.r[1 - ax] - .01 && po <= q.r[1 - ax] + q.r[3 - ax] + .01); if (touch) best = { ax, v, d }; } } } return best; }
  function moveEdge(gc, ed, nv) { const ax = ed.ax, v = ed.v; let lo = 0, hi = 1; for (const q of gc.cells) { if (Math.abs(q.r[ax] - v) < 1e-3) hi = Math.min(hi, q.r[ax] + q.r[ax + 2] - .08); if (Math.abs(q.r[ax] + q.r[ax + 2] - v) < 1e-3) lo = Math.max(lo, q.r[ax] + .08); } nv = clamp(nv, lo, hi);
    for (const q of gc.cells) { if (Math.abs(q.r[ax] - v) < 1e-3) { q.r[ax + 2] += q.r[ax] - nv; q.r[ax] = nv; } else if (Math.abs(q.r[ax] + q.r[ax + 2] - v) < 1e-3) q.r[ax + 2] = nv - q.r[ax]; } ed.v = nv; }
  cv.addEventListener('pointermove', e => { if (!drag) return; const p = rel(e); if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, p); if (ptrs.size < 2 || e.pointerId === [...ptrs.keys()][0]) drag.p = p; if (drag.edge) { moveEdge(drag.edge.g, drag.edge, p[drag.edge.ax]); draw(); return; }
    if (drag.item) { const l = drag.item, T2 = drag.two; let dx, dy, pos0 = drag.i0;
      if (T2 && ptrs.size >= 2) { const [a2, b2] = [...ptrs.values()], k = pxDist(a2, b2) / Math.max(4, T2.d0); let r = T2.rot0 + (pxAng(a2, b2) - T2.a0) * 180 / Math.PI; r = ((r + 540) % 360) - 180; const q = Math.round(r / 90) * 90; if (Math.abs(r - q) < 4) r = q; /* imán a 0, 90, 180 grados */
        if (l.k === 'ov') { l.osc = clamp(T2.size0 * k, .1, 8); l.orot = r; } else { l.size = clamp(T2.size0 * k, l.k === 'pv' ? .05 : .015, l.k === 'pv' ? 3 : .6); l.rot = r; }
        dx = (a2[0] + b2[0]) / 2 - T2.m0[0]; dy = (a2[1] + b2[1]) / 2 - T2.m0[1]; pos0 = T2.pos0; }
      else if (T2) return; else { dx = p[0] - drag.s[0]; dy = p[1] - drag.s[1]; if (!drag.moved && Math.hypot(dx, dy) < .01) return; }
      drag.moved = true; const base = l.k === 'ov' ? (l.piv || [.5, .5]) : [0, 0]; let nx = base[0] + pos0[0] + dx, ny = base[1] + pos0[1] + dy; const gx = Math.abs(nx - .5) < .02, gy = Math.abs(ny - .5) < .02; if (gx) nx = .5; if (gy) ny = .5; guides(gx, gy); /* imán al centro, con líneas guía */
      if (l.k === 'ov') { l.ox = clamp(nx - base[0], -1, 1); l.oy = clamp(ny - base[1], -1, 1); } else { l.x = clamp(nx, -.2, 1.2); l.y = clamp(ny, -.2, 1.2); } if (l.kf && l.kf.length) kfPut(l, t); draw(); return; }
    const c = drag.c, panOk = c && pmode !== 'zone' && !(tab === 'Collage' && c.k === 'g');
    if (panOk && ptrs.size >= 2 && drag.pd) { const [a, b] = [...ptrs.values()], dd = Math.hypot(a[0] - b[0], a[1] - b[1]); c.z = clamp(drag.f0.z * dd / Math.max(.02, drag.pd), 1, 5); drag.moved = true; draw(); return; } /* dos dedos: acercar o alejar este clip */
    if (panOk && !drag.pinch && (drag.moved || Math.hypot(p[0] - drag.s[0], p[1] - drag.s[1]) > .015)) { drag.moved = true; const r = crop({ ...c, cx: .5, cy: .5 }, drag.lt); c.cx = clamp(drag.f0.cx - (p[0] - drag.s[0]) * r.w, r.w / 2, 1 - r.w / 2); c.cy = clamp(drag.f0.cy - (p[1] - drag.s[1]) * r.h, r.h / 2, 1 - r.h / 2); draw(); return; } /* un dedo: mover qué parte se ve */
    else if (pmode === 'zone') { const R = cv.getBoundingClientRect(), pr = cv.parentElement.getBoundingClientRect(), x0 = Math.min(drag.s[0], p[0]), y0 = Math.min(drag.s[1], p[1]); Object.assign(zbox.style, { display: 'block', left: R.left - pr.left + x0 * R.width + 'px', top: R.top - pr.top + y0 * R.height + 'px', width: Math.abs(p[0] - drag.s[0]) * R.width + 'px', height: Math.abs(p[1] - drag.s[1]) * R.height + 'px' }); } });
  const ptrs = new Map();
  const pxDist = (a, b) => Math.hypot((a[0] - b[0]) * cv.clientWidth, (a[1] - b[1]) * cv.clientHeight), pxAng = (a, b) => Math.atan2((b[1] - a[1]) * cv.clientHeight, (b[0] - a[0]) * cv.clientWidth);
  let gV = null, gH = null; function guides(v, hz) { const box = cv.parentElement, R = cv.getBoundingClientRect(), B = box.getBoundingClientRect(); const mk = () => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;pointer-events:none;background:#ff4fa3;box-shadow:0 0 3px #000a;display:none'; box.append(d); return d; }; gV ||= mk(); gH ||= mk();
    gV.style.display = v ? 'block' : 'none'; gH.style.display = hz ? 'block' : 'none'; if (v) Object.assign(gV.style, { left: R.left - B.left + R.width / 2 - 1 + 'px', top: R.top - B.top + 'px', width: '2px', height: R.height + 'px' }); if (hz) Object.assign(gH.style, { top: R.top - B.top + R.height / 2 - 1 + 'px', left: R.left - B.left + 'px', height: '2px', width: R.width + 'px' }); if ((v || hz) && !drag?.buzz && navigator.vibrate) { navigator.vibrate(8); drag && (drag.buzz = 1); } if (!v && !hz && drag) drag.buzz = 0; }
  const endDrag = e => { if (e && e.pointerId != null) ptrs.delete(e.pointerId); if (ptrs.size) return; const d = drag; drag = null; zbox.style.display = 'none'; if (!d) return; if (d.edge) { thumb(d.edge.g); return; }
    if (d.item) { guides(false, false); if (d.moved) { const l = d.item, nw = { x: l.x, y: l.y, ox: l.ox, oy: l.oy, size: l.size, rot: l.rot, osc: l.osc, orot: l.orot, kf: l.kf && l.kf.map(q => ({ ...q })) }; Object.assign(l, d.iold); snap(); Object.assign(l, nw); ui(); } else { playing ? pause() : play(); } return; }
    if (d.moved && d.c) { const c = d.c, nw = { cx: c.cx, cy: c.cy, z: c.z }; Object.assign(c, d.old); snap(); Object.assign(c, nw); if (tab === 'Encuadre') ui(); return; }
    if (pmode === 'pan') return;
    if (pmode === 'zone') { const [x0, y0] = d.s, [x1, y1] = d.p; if (Math.abs(x1 - x0) < .02 || Math.abs(y1 - y0) < .02) return; snap(); addL({ k: 'hide', r: [{ x: (x0 + x1) / 2, y: (y0 + y1) / 2, rx: Math.abs(x1 - x0) / 2, ry: Math.abs(y1 - y0) / 2, rect: 1 }], mode: 0, f: .5 }); pmode = null; ui(); draw(); return; }
    if (Math.hypot(d.p[0] - d.s[0], d.p[1] - d.s[1]) < .02) { const L = locate(t), gc = L && L.c.k === 'g' ? L.c : null;
      if (gc && tab === 'Collage') { const j = gc.cells.findIndex((q, k) => { const [rx, ry, rw, rh] = cellRect(gc, k); return d.p[0] >= rx && d.p[0] <= rx + rw && d.p[1] >= ry && d.p[1] <= ry + rh; }); /* la última que contiene el punto queda arriba */
        let jj = -1; gc.cells.forEach((q, k) => { const [rx, ry, rw, rh] = cellRect(gc, k); if (d.p[0] >= rx && d.p[0] <= rx + rw && d.p[1] >= ry && d.p[1] <= ry + rh) jj = k; });
        if (jj >= 0) { const now = performance.now(); if (lastTap && now - lastTap.t < 350 && lastTap.j === jj && gc.cells[jj].c) { snap(); gc.cells[jj].fit = !gc.cells[jj].fit; lastTap = null; thumb(gc); } else lastTap = { t: now, j: jj }; gsel = jj; ui(); draw(); return; } }
      playing ? pause() : play(); } };
  let lastTap = null;
  cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);

  // ---------- recorrer el video (exportar, GIF, buscar caras, un cuadro) ----------
  async function walk({ fps, Q, o = {}, each, onp, from = 0, until }) {
    const [W, H] = Array.isArray(Q) ? Q : dims(Q), T = Math.min(total(), until ?? 1e9), N = Math.max(1, Math.round((T - from) * fps)), R = new Map(), R2 = {};
    const texOf = async (c, lt, slot) => {
      if (c.k === 'p') return [bmpTex(c.src), mat(c, lt, false)];
      if (c.k === 'g') { const own = P.clips.indexOf(c); const a = await gridTex(c, lt, async (x, j) => { if (x.c.k === 'p') return bmpTex(x.c.src); const st = cellT(x, lt); let r = R.get(x.c); if (r && r.last != null && st < r.last - .05) { r.close(); R.delete(x.c); r = null; } if (!r) { r = new Reader(x.c.src); r.own = own; await r.open(st); R.set(x.c, r); } r.last = st; const f = await r.at(st); return f ? upload(f, f.displayWidth, f.displayHeight, 10 + slot * 20 + j) : null; }, true);
        const k = 'gx' + slot; if (!R2[k] || !R2[k].t || R2[k].w !== c.src.w || R2[k].h !== c.src.h) { G.del(R2[k]); R2[k] = G.tex(c.src.w, c.src.h); } G.draw(VE.P('vwarp'), R2[k], { uSrc: a, uA: M.id() }); G.rel(a); return [R2[k], mat(c, lt, false)]; }
      let r = R.get(c); if (!r) { r = c.rev ? new RevReader(c.src, Math.max(W, H) * 1.2) : new Reader(c.src); if (!c.rev) await r.open(srcT(c, lt)); R.set(c, r); }
      const f = await r.at(srcT(c, lt)); if (!f) return [null, null]; return [c.rev ? upload(f, f.width, f.height, slot) : upload(f, f.displayWidth, f.displayHeight, slot), mat(c, lt, true)];
    };
    try {
      await fontsReady([P.sub.st, ...LK('text').map(x => x.st)]);
      for (let fi = 0; fi < N; fi++) {
        const tt = from + fi / fps, L = locate(tt); for (const [c, r] of R) { const j = r.own ?? P.clips.indexOf(c); if (j < L.i - (L.prev ? 1 : 0)) { r.close(); R.delete(c); } }
        const tR = performance.now(); const [tex, A] = await texOf(L.c, L.lt, 0); if (!tex) continue; let tr = null;
        if (L.prev) { const [t2, A2] = await texOf(L.prev.c, L.prev.lt, 1); if (t2) tr = { src: t2, A: A2, p: L.prev.p, k: L.prev.k }; }
        const pvm = new Map(); let pk = 0; for (const l of P.layers) { if (l.k !== 'pv' || tt < l.t0 - 1e-3 || tt > l.t1 + 1e-3) continue; pk++;
          if (l.c.k === 'p') { pvm.set(l, bmpTex(l.c.src)); continue; } const st = pvT(l, tt); let r = R.get(l.c); if (r && r.last != null && st < r.last - .05) { r.close(); R.delete(l.c); r = null; } if (!r) { r = new Reader(l.c.src); r.own = 1e9; await r.open(st); R.set(l.c, r); } r.last = st;
          const f = await r.at(st); if (!f) continue; const raw = upload(f, f.displayWidth, f.displayHeight, 200 + pk), rot = l.c.src.meta.video.rot || 0, uw = rot % 180 ? raw.h : raw.w, uh = rot % 180 ? raw.w : raw.h, key = 'pv' + pk;
          if (!R2[key] || !R2[key].t || R2[key].w !== uw || R2[key].h !== uh) { G.del(R2[key]); R2[key] = G.tex(uw, uh); } G.draw(VE.P('vwarp'), R2[key], { uSrc: raw, uA: RM[rot] }); pvm.set(l, R2[key]); }
        const tG = performance.now(); STATS.rd += tG - tR; n++; const a = frame(tex, A, W, H, tt, pvm.size ? { ...o, pv: pvm } : o, tr); const tE = performance.now(); STATS.gpu += tE - tG; await each(a, W, H, fi, tt); STATS.enc += performance.now() - tE; G.rel(a); onp && onp(fi / N);
        if (D.cancelled && D.cancelled()) throw new Error('cancelado');
      }
    } finally { for (const r of R.values()) r.close(); for (const v of Object.values(R2)) G.del(v); }
    return [W, H, N];
  }

  async function encodeVideo(q, onp = () => { }) { try { return await encodeVideo0(q, onp); } catch (e) { console.error('grabar video: ' + (e && e.message) + ' | ' + String(e && e.stack || '').slice(0, 300)); throw e; } }
  async function encodeVideo0(q, onp = () => { }) {
    if (typeof VideoEncoder === 'undefined') throw new Error('Este teléfono no puede grabar video desde la app');
    const Q = q === 'wa' || q === '720' ? 720 : q === '360' ? 360 : 1080, br = q === '360' ? 1e6 : q === 'wa' ? 2.2e6 : q === '720' ? 5e6 : 10e6, fps = 30, [W, H] = dims(Q);
    let codec = null; for (const c of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'vp09.00.10.08']) { try { if ((await VideoEncoder.isConfigSupported({ codec: c, width: W, height: H, bitrate: br, framerate: fps })).supported) { codec = c; break; } } catch (_) { } }
    if (!codec) throw new Error('Este teléfono no puede grabar video de ese tamaño');
    Object.assign(STATS, { re: 0, sw: false, rd: 0, gpu: 0, enc: 0 }); const t00 = performance.now(); onp(0); const pcm = await mixAudio(); let ac = null, aChunks = null; onp(.02);
    if (pcm && typeof AudioEncoder !== 'undefined') for (const c of ['mp4a.40.2', 'opus']) { try { if (!(await AudioEncoder.isConfigSupported({ codec: c, sampleRate: SR, numberOfChannels: 2, bitrate: 128000 })).supported) continue; aChunks = await encodeAudio(pcm, c, x => onp(.02 + x * .06)); ac = c; break; } catch (e) { console.warn('sonido con ' + c + ': ' + e.message); } } /* el sonido se graba primero: si un códec se traba se prueba el otro */
    const { Muxer, ArrayBufferTarget } = await import('./mp4-muxer.mjs'), mux = new Muxer({ target: new ArrayBufferTarget(), video: { codec: codec.startsWith('avc') ? 'avc' : 'vp9', width: W, height: H, frameRate: fps }, ...(ac ? { audio: { codec: ac === 'opus' ? 'opus' : 'aac', numberOfChannels: 2, sampleRate: SR } } : {}), fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
    let err = null; const enc = new VideoEncoder({ output: (ch, meta) => mux.addVideoChunk(ch, meta), error: e => err = e }); enc.configure({ codec, width: W, height: H, bitrate: br, framerate: fps, ...(codec.startsWith('avc') ? { avc: { format: 'avc' } } : {}) });
    const mark = markOv(W, H);
    await walk({ fps, Q: [W, H], o: { mark }, onp: x => onp(.08 + x * .9), each: async (a, w, hh, i) => { toCanvas(a, w, hh); const vf = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) }); enc.encode(vf, { keyFrame: i % (fps * 2) === 0 }); vf.close(); const w0 = performance.now(); while (enc.encodeQueueSize > 3) { await sleep(4); if (performance.now() - w0 > 10000) throw new Error('El grabador de video del teléfono dejó de responder (cuadro ' + i + ')'); } if (err) throw err; if (i % 30 === 0) console.info('grabando: cuadro ' + i); } });
    await Promise.race([enc.flush(), sleep(15000).then(() => { throw new Error('El grabador de video no terminó'); })]); enc.close(); if (err) throw err;
    if (ac) for (const [ch, meta] of aChunks) mux.addAudioChunk(ch, meta); else if (pcm) D.toast('Este teléfono no pudo grabar el sonido: el video sale mudo');
    onp(1); mux.finalize(); { const sec = (performance.now() - t00) / 1000, srcs = [...new Set(P.clips.flatMap(c => c.k === 'v' ? [c] : c.k === 'g' ? c.cells.filter(x => x.c && x.c.k === 'v').map(x => x.c) : []).concat(P.layers.filter(l => l.k === 'pv' && l.c.k === 'v').map(l => l.c)).map(c => { const v = c.src.meta.video; return v.cw + 'x' + v.ch + ' ' + Math.round(v.fps) + 'fps ' + v.codec.slice(0, 4); }))]; console.warn(`grabado: ${W}x${H}, ${total().toFixed(1)} s de video en ${sec.toFixed(0)} s · leer ${(STATS.rd / 1000).toFixed(0)} s, dibujar ${(STATS.gpu / 1000).toFixed(0)} s, grabar ${(STATS.enc / 1000).toFixed(0)} s · reaperturas ${STATS.re}${STATS.sw ? ' (pasó a software)' : ''} · ${srcs.join(', ')}`); } draw(); return new Blob([mux.target.buffer], { type: 'video/mp4' });
  }
  function markOv(W, H) { const m = (D.mark() || '').trim(); if (!m) return null; const c = h('canvas', { width: W, height: H }), x = c.getContext('2d'), s = Math.max(14, Math.round(Math.min(W, H) * .035)); x.font = `600 ${s}px "Fredoka", sans-serif`; x.textAlign = 'right'; x.textBaseline = 'bottom'; x.shadowColor = '#000a'; x.shadowBlur = s * .4; x.fillStyle = '#fffd'; x.fillText(m, W - s * .8, H - s * .6); return { bmp: c }; }

  // ---------- sonido ----------
  async function mixAudio({ rate = SR, music: withMusic = true, voices: withVoices = true } = {}) {
    const S = starts(), T = total(), N = Math.ceil(T * rate), Lc = new Float32Array(N), Rc = new Float32Array(N); let any = false;
    const duck = new Float32Array(N).fill(1); if (withVoices) for (const v of P.voices) { if (v.ic) continue; const a0 = Math.round(v.t0 * rate), a1 = Math.min(N, a0 + Math.round(v.buf.duration * rate)), r = Math.round(.3 * rate); for (let j = Math.max(0, a0 - r); j < Math.min(N, a1 + r); j++) { const d = j < a0 ? (a0 - j) / r : j > a1 ? (j - a1) / r : 0; duck[j] = Math.min(duck[j], .35 + .65 * Math.min(1, d)); } }
    for (let i = 0; i < P.clips.length; i++) {
      if (P.clips[i].k === 'g') { const g0 = P.clips[i]; for (const x of g0.cells) { const c = x.c; if (!c || c.k !== 'v' || c.vol <= 0 || !c.src.meta.audio) continue; const pcm = await clipAudio(c); if (!pcm) continue; any = true; const o0 = Math.round(S[i] * rate), nn = Math.round(Math.min(clen(c), clen(g0)) * rate), L0 = pcm.ch[0], R0 = pcm.ch[1] || pcm.ch[0]; for (let j = 0; j < nn && o0 + j < N; j++) { const s2 = srcT(c, j / rate), xx = (s2 - pcm.t0) * pcm.sr, k = Math.floor(xx), f = xx - k; if (k < 0 || k + 1 >= L0.length) continue; const gn = c.vol * (withVoices ? .6 + .4 * duck[o0 + j] : 1); Lc[o0 + j] += (L0[k] * (1 - f) + L0[k + 1] * f) * gn; Rc[o0 + j] += (R0[k] * (1 - f) + R0[k + 1] * f) * gn; } } continue; }
      const c = P.clips[i]; if (c.k !== 'v' || c.vol <= 0 || !c.src.meta.audio) continue; const pcm = await clipAudio(c); if (!pcm) continue; any = true;
      const o0 = Math.round(S[i] * rate), nn = Math.round(clen(c) * rate), L0 = pcm.ch[0], R0 = pcm.ch[1] || pcm.ch[0], fin = trd(i) * rate, fout = trd(i + 1) * rate;
      for (let j = 0; j < nn && o0 + j < N; j++) { const s = srcT(c, j / rate), x = (s - pcm.t0) * pcm.sr, k = Math.floor(x), f = x - k; if (k < 0 || k + 1 >= L0.length) continue; let gn = c.vol * (withVoices ? .6 + .4 * duck[o0 + j] : 1); if (fin > 0 && j < fin) gn *= j / fin; if (fout > 0 && j > nn - fout) gn *= (nn - j) / fout; Lc[o0 + j] += (L0[k] * (1 - f) + L0[k + 1] * f) * gn; Rc[o0 + j] += (R0[k] * (1 - f) + R0[k + 1] * f) * gn; }
    }
    for (const l of P.layers) { if (l.k !== 'pv' || l.c.k !== 'v' || !(l.c.vol > 0) || !l.c.src.meta.audio) continue; const c = l.c, pcm = await clipAudio(c); if (!pcm) continue; any = true; const o0 = Math.round(l.t0 * rate), nn = Math.round(Math.min(clen(c), l.t1 - l.t0) * rate), L0 = pcm.ch[0], R0 = pcm.ch[1] || pcm.ch[0];
      for (let j = 0; j < nn && o0 + j < N; j++) { const s2 = srcT(c, j / rate), xx = (s2 - pcm.t0) * pcm.sr, k = Math.floor(xx), f = xx - k; if (k < 0 || k + 1 >= L0.length) continue; Lc[o0 + j] += (L0[k] * (1 - f) + L0[k + 1] * f) * c.vol; Rc[o0 + j] += (R0[k] * (1 - f) + R0[k + 1] * f) * c.vol; } }
    if (withMusic && P.music && P.music.buf) { any = true; const mu = P.music, b = mu.buf, m0 = b.getChannelData(0), m1 = b.numberOfChannels > 1 ? b.getChannelData(1) : m0, from = Math.round(mu.from * b.sampleRate), len = m0.length, j0 = Math.round((mu.t0 || 0) * rate), j1 = Math.min(N, Math.round((mu.t1 ?? T) * rate)), fo = Math.min(1.5, (j1 - j0) / rate / 3) * rate, k = b.sampleRate / rate; const segE = mu.to > 0 ? Math.min(len, Math.round(mu.to * b.sampleRate)) : len, seg = Math.max(1, segE - from); for (let j = j0; j < j1; j++) { const q = from + Math.floor((j - j0) * k) % seg, g2 = mu.vol * duck[j] * Math.min(1, (j1 - j) / fo) * (mu.fi > 0 ? Math.min(1, (j - j0) / rate / mu.fi) : 1) * (mu.fo2 > 0 ? Math.min(1, (j1 - j) / rate / mu.fo2) : 1); Lc[j] += m0[q] * g2; Rc[j] += m1[q] * g2; } }
    if (withVoices) for (const v of P.voices) { any = true; const b = v.buf, m0 = b.getChannelData(0), m1 = b.numberOfChannels > 1 ? b.getChannelData(1) : m0, o0 = Math.round(v.t0 * rate), k = b.sampleRate / rate; const q0 = Math.round((v.off || 0) * b.sampleRate), vl = Math.min((m0.length - q0) / k, v.len ? v.len * rate : 1e12); for (let j = 0; o0 + j < N && j < vl; j++) { const q = q0 + Math.floor(j * k); if (q >= m0.length) break; if (o0 + j < 0) continue; const gv = v.vol * (v.fi > 0 ? Math.min(1, j / rate / v.fi) : 1) * (v.fo > 0 ? Math.min(1, (vl - j) / rate / v.fo) : 1); Lc[o0 + j] += m0[q] * gv; Rc[o0 + j] += m1[q] * gv; } }
    if (!any) return null;
    for (let j = 0; j < N; j++) { const k = fadeK(j / rate); Lc[j] = clamp(Lc[j] * k, -1, 1); Rc[j] = clamp(Rc[j] * k, -1, 1); }
    return { L: Lc, R: Rc, N, SR: rate };
  }
  async function encodeAudio(pcm, codec, onp = () => { }) { // devuelve los pedazos de sonido ya codificados; si el códec se traba, avisa en vez de colgarse
    let err = null, last = performance.now(); const out = [], enc = new AudioEncoder({ output: (ch, meta) => { out.push([ch, meta]); last = performance.now(); }, error: e => err = e }); enc.configure({ codec, sampleRate: pcm.SR, numberOfChannels: 2, bitrate: 128000 });
    try { const step = 4800; for (let o = 0; o < pcm.N; o += step) { const n2 = Math.min(step, pcm.N - o), d = new Float32Array(n2 * 2); d.set(pcm.L.subarray(o, o + n2), 0); d.set(pcm.R.subarray(o, o + n2), n2); const ad = new AudioData({ format: 'f32-planar', sampleRate: pcm.SR, numberOfFrames: n2, numberOfChannels: 2, timestamp: Math.round(o * 1e6 / pcm.SR), data: d }); enc.encode(ad); ad.close();
        const w0 = performance.now(); while (enc.encodeQueueSize > 8) { await sleep(3); if (performance.now() - w0 > 6000) throw new Error('el codificador de sonido no responde'); } if (err) throw err; if ((o / step) % 50 === 0) { onp(o / pcm.N); await sleep(0); } }
      await Promise.race([enc.flush(), sleep(8000).then(() => { throw new Error('el codificador de sonido no terminó'); })]); if (err) throw err; if (!out.length) throw new Error('sin sonido codificado'); return out; }
    finally { try { enc.close(); } catch (_) { } }
  }

  // ---------- subtítulos automáticos ----------
  async function autoSubs() {
    if (playing) pause(); let res = null;
    await D.busy(async () => {
      const pcm = await mixAudio({ rate: 16000, music: false, voices: false }); if (!pcm) throw new Error('el video no tiene sonido');
      const mono = new Float32Array(pcm.N); for (let i = 0; i < pcm.N; i++) mono[i] = (pcm.L[i] + pcm.R[i]) * .5;
      const w = new Worker(new URL('vsub.js', import.meta.url), { type: 'module' }); let iv = 0;
      try { res = await new Promise((ok, no) => { w.onmessage = e => { if (e.data.step) return; e.data.ok ? ok(e.data) : no(new Error(e.data.error)); }; w.onerror = e => no(new Error(e.message || 'el modelo de voz no cargó')); w.postMessage({ audio: mono, lang: 'spanish' }, [mono.buffer]); iv = setInterval(() => { if (D.cancelled && D.cancelled()) no(new Error('cancelado')); }, 300); }); } finally { clearInterval(iv); w.terminate(); }
    }, 'Escuchando el video…', '💬', 'subtitulos', Math.max(8000, total() * 900));
    if (!res) return; const W = res.chunks.filter(c => c.timestamp && c.text.trim()).map(c => ({ s: c.text.trim(), t0: c.timestamp[0], t1: c.timestamp[1] ?? c.timestamp[0] + .3 }));
    if (!W.length) return D.toast(res.text && res.text.trim() ? 'No pude ubicar las palabras en el tiempo' : 'No se entendió ninguna palabra');
    const lines = []; let L = []; const flush = () => { if (L.length) lines.push({ id: uid(), sub: 1, s: L.map(w => w.s).join(' '), t0: L[0].t0, t1: Math.max(L[L.length - 1].t1, L[0].t0 + .6), w: L }); L = []; };
    for (const w of W) { if (L.length && (L.length >= 7 || w.t0 - L[L.length - 1].t1 > .7 || w.t1 - L[0].t0 > 3.2)) flush(); L.push(w); if (/[.?!]$/.test(w.s)) flush(); } flush();
    for (let i = 0; i + 1 < lines.length; i++) lines[i].t1 = Math.min(lines[i].t1 + .25, lines[i + 1].t0);
    snap(); P.subs = lines.map(({ sub, ...x }) => x); await fontsReady([P.sub.st]); tab = 'Subtítulos'; ui(); draw(); D.toast(`${lines.length} líneas de subtítulos`);
  }

  // ---------- caras ----------
  async function trackFaces() {
    if (playing) pause(); const z = { track: [], mode: 0, f: .5, t0: 0, t1: total(), n: 0 };
    await D.busy(async () => { await walk({ fps: 5, Q: 640, o: { hides: false, ov: false, fade: false }, each: async (a, W, H, i, tt) => { const r = await ai('faces', readTex(a, W, H)); z.track.push({ t: tt, r: r.faces.map(f => ({ x: f.x / W, y: (f.y - f.h * .05) / H, rx: f.w * .7 / W, ry: f.h * .85 / H })) }); } }); rest(); }, 'Buscando caras en el video…', '🙈', 'carasvideo', Math.max(3000, total() * 1200));
    z.n = z.track.filter(q => q.r.length).length; if (!z.n) return D.toast('No encontré caras en el video'); snap(); z.k = 'hide'; z.id = uid(); P.layers.push(z); ui(); draw(); D.toast(`Caras encontradas en ${z.n} momentos`);
  }

  // ---------- cuadro actual a imagen ----------
  async function frameCanvas(o) {
    const [W, H] = dims(1440); let out = null;
    await walk({ fps: 1000, Q: [W, H], o, from: t, until: t + .0005, each: (a) => { out = readTex(a, W, H); } });
    draw(); if (!out) throw new Error('no se pudo leer el cuadro'); const x = h('canvas', { width: W, height: H }); x.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(out.px.buffer), W, H), 0, 0); return x;
  }
  const toBlob = (x, ty = 'image/png', q) => new Promise(r => x.toBlob(r, ty, q));
  const pivotOf = bmp => { const s = Math.min(1, 160 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * s)), hh = Math.max(1, Math.round(bmp.height * s)), c = h('canvas', { width: w, height: hh }), x = c.getContext('2d'); x.drawImage(bmp, 0, 0, w, hh); const d = x.getImageData(0, 0, w, hh).data; let x0 = w, y0 = hh, x1 = 0, y1 = 0; for (let y = 0; y < hh; y++) for (let k = 0; k < w; k++) if (d[(y * w + k) * 4 + 3] > 20) { x0 = Math.min(x0, k); x1 = Math.max(x1, k); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return x1 < x0 ? [.5, .5] : [(x0 + x1 + 1) / 2 / w, (y0 + y1 + 1) / 2 / hh]; };
  async function editFrame(kind) {
    if (playing) pause(); let x; await D.busy(async () => { x = await frameCanvas({ ov: false, hides: false, fade: false }); }, 'Preparando el cuadro…', '🎞️', 'cuadro', 1200); if (!x) return;
    const b = await toBlob(x, 'image/jpeg', .95); hide();
    D.editFrame(b, kind, res => { show(); if (!res) return; if (kind === 'fx') { const L2 = res.filter(q => videoOp(q.op)); if (!L2.length) { D.toast('No se agregó nada que sirva para video'); return; } snap(); for (const q of L2) addL({ k: 'fx', op: q.op, label: q.label }); tab = 'Efectos'; ui(); draw(); D.toast(L2.length > 1 ? `${L2.length} efectos agregados` : 'Efecto agregado'); }
      else { snap(); const o = addL({ k: 'ov', bmp: res.bmp, label: res.label || 'Stickers', t0: t, t1: total(), ai: 'pop', ao: 'fade', lp: '', piv: pivotOf(res.bmp) }); tab = 'Texto'; ui(); draw(); ovSheet(o); } });
  }

  // ---------- plantillas ----------
  function tplSheet() {
    D.sheet('Plantillas', h('div', {}, ...TPL.map(T => D.row(T.em, T.n, T.d + (T.min === 2 && T.max === 2 ? ' · 2 fotos' : ''), () => { D.closeSheet(); useTpl(T); }))), note('Elegís tus fotos y se arma solo con música, transiciones, títulos y color. Después podés cambiar todo.'));
  }
  const lazyEl = () => { const e = document.createElement('video'); e.preload = 'none'; e.playsInline = true; e.muted = true; return e; };
  const ensureEl = c => { if (c.k !== 'v' || !c.src.lazy) return; const e = c.src.el; if (!e.getAttribute('src')) { e.preload = 'auto'; e.src = c.src.vurl; e.load(); } };
  const unloadEl = c => { if (c.k !== 'v' || !c.src.lazy) return; const e = c.src.el; if (e.getAttribute('src')) { e.pause(); e.removeAttribute('src'); e.load(); } };
  async function interest(c) { // puntaje cada 0,5 s: cuánto se mueve la imagen y cuánto suena (para elegir las mejores partes)
    if (c._score) return c._score; const dur = c.b, n = Math.max(1, Math.floor(dur * 2)), sc = new Float32Array(n);
    try { const pcm = await decodeAudio(c.src, 0, Math.min(dur, 240)); if (pcm) { const x = pcm.ch[0], hop = Math.round(pcm.sr / 2); for (let i = 0; i < n; i++) { const o = Math.round((i / 2 - pcm.t0) * pcm.sr); let q = 0, m = 0; for (let j = 0; j < hop; j += 16) { const v = x[o + j]; if (v === undefined) continue; q += v * v; m++; } sc[i] += m ? Math.sqrt(q / m) * 4 : 0; } } } catch (_) { }
    try { const e = c.src.el, cv2 = document.createElement('canvas'); cv2.width = 24; cv2.height = 14; const x2 = cv2.getContext('2d', { willReadFrequently: true }); let prev = null; const step = Math.max(.5, dur / 60);
      for (let tt = 0; tt < dur - .05; tt += step) { await seekEl(e, tt); x2.drawImage(e, 0, 0, 24, 14); const d = x2.getImageData(0, 0, 24, 14).data; if (prev) { let q = 0; for (let j = 0; j < d.length; j += 4) q += Math.abs(d[j] - prev[j]) + Math.abs(d[j + 1] - prev[j + 1]); const mv = q / (24 * 14 * 2 * 255); for (let i = Math.floor((tt - step) * 2); i <= Math.min(n - 1, Math.floor(tt * 2)); i++) if (i >= 0) sc[i] += mv * 3; } prev = d; } } catch (_) { }
    if (n > 2) sc[0] *= .6; c._score = sc; return sc; }
  function bestWindows(sc, len, m) { // m tramos de largo len (en s) que no se pisan, con más puntaje; en orden de tiempo
    const w = Math.max(1, Math.round(len * 2)), n = sc.length, pre = new Float32Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + sc[i]; const out = [], used = new Uint8Array(n);
    for (let k = 0; k < m; k++) { let bi = -1, bv = -1; for (let i = 0; i + w <= n; i++) { let ok = true; for (let j = i; j < i + w; j++) if (used[j]) { ok = false; break; } if (!ok) continue; const v = pre[i + w] - pre[i]; if (v > bv) { bv = v; bi = i; } } if (bi < 0) break; for (let j = Math.max(0, bi - 1); j < Math.min(n, bi + w + 1); j++) used[j] = 1; out.push(bi / 2); }
    return out.sort((a, b) => a - b); }
  function durSheet(n, vids = []) { // cuánto tiene que durar el video armado con la plantilla
    return new Promise(res => { let done = false; const fin = v => { if (done) return; done = true; D.closeSheet(); res(v); };
      const opts = [['Automático', null], ['15 s', 15], ['30 s', 30], ['45 s', 45], ['1 min', 60], ['1 min 30 s', 90], ['2 min', 120], ['Lo que dura la canción', 'song'], ...(vids.length ? [[vids.length === 1 ? 'Lo que dura el video' : 'Lo que dura el video más largo', 'long']] : [])];
      D.sheet('¿Cuánto tiene que durar?', h('div', {}, note(`${n} ${n === 1 ? 'foto o video' : 'fotos o videos'}. Cada uno dura lo mismo y los cortes van al ritmo de la música. Un video más corto que su parte se usa entero.`), h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;padding:8px 16px' }, ...opts.map(([t2, v]) => h('button.cp', { textContent: t2, onclick: () => fin(v) })))), h('div.act', {}, D.bt('Cancelar', () => fin(undefined))));
      setTimeout(() => { const sc = document.getElementById('scrim'); if (sc) sc.addEventListener('click', () => fin(undefined), { once: true }); }, 50);
    });
  }
  async function useTpl(T, given) { let goal2 = null;
    const L = given ? given.map(x => ({ video: false, x })) : await D.nat.pickMedia(T.max || 30); if (!L.length) return; if (T.min && L.length < T.min) return D.toast(`Esta plantilla usa ${T.min} fotos o videos`);
    const goal = given ? null : await durSheet(L.length, L.filter(it => it.video)); if (goal === undefined) return;
    let ok = false; boot();
    await D.busy(async () => {
      P = fresh(); hist = []; sel = 0; t = 0; tab = 'Texto'; if (music) { music.pause(); music = null; } const out = await addItems(L.map(it => it.video ? { video: true, x: it.x || { url: it.url } } : { video: false, x: it.x, url: it.url }), 0, true); if (!out) throw new Error('no se pudieron leer las fotos');
      P.fmt = T.fmt; let beat = .5;
      if (!lib) lib = await fetch('m/lista.json').then(r => r.ok ? r.json() : []).catch(() => []);
      const pool = lib.filter(q => q.m === T.m), tr0 = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
      if (tr0) { const buf = await decodeFile(await (await fetch('m/' + tr0.f)).arrayBuffer()), b0 = beatOf(buf); beat = b0.beat; P.music = { buf, name: tr0.n, url: 'm/' + tr0.f, vol: .8, from: b0.off, dur: buf.duration }; music = new Audio('m/' + tr0.f); music.preload = 'auto'; }
      const items = P.clips.slice(), n = items.length, vids = items.filter(c => c.k === 'v'), longest = Math.max(0, ...vids.map(c => c.b));
      if (goal === 'song' && P.music) goal2 = P.music.dur - P.music.from; else if (goal === 'long') goal2 = longest || null; else goal2 = goal;
      let k = Math.max(1, T.b); while (beat * k < (T.b === 1 ? .45 : 1.6)) k *= 2; let per = beat * k; /* largo de cada corte, al ritmo */
      for (const c of vids) await interest(c);
      const slots = items.map(() => 1), seg = per + Math.min(T.tr, per * .45); let photoD = null;
      if (goal2) { const S2 = Math.max(n, Math.round(goal2 / per)); let extra = S2 - n; const cap = items.map(c => c.k === 'v' ? Math.max(0, Math.floor(c.b / (seg + .5)) - 1) : 0); /* más partes de los videos largos, sin repetir pedazos */
        while (extra > 0) { let bi = -1, bv = 0; items.forEach((c, i) => { if (cap[i] > 0 && cap[i] / slots[i] > bv) { bv = cap[i] / slots[i]; bi = i; } }); if (bi < 0) break; slots[bi]++; cap[bi]--; extra--; }
        const vt = items.reduce((a2, c, i) => a2 + (c.k === 'v' ? Math.min(c.b, seg) * slots[i] : 0), 0), np = items.filter(c => c.k !== 'v').length; /* lo que falta lo cubren las fotos */
        if (np && vt + np * per < goal2) photoD = Math.min(Math.max(per, (goal2 - vt) / np), Math.max(5, per * 4)); /* una foto no queda quieta más de unos segundos */ else if (!np && vt < goal2 * .8) per = Math.min(per * 3, per * goal2 / Math.max(1, vt)); }
      const td = Math.min(T.tr, per * .45), plan = [];
      items.forEach((c, i) => { if (c.k !== 'v') { plan.push(c); return; } const want = per + td, L2 = Math.min(c.b, want); const st = c.b > want + .3 ? bestWindows(c._score, want, slots[i]) : [0]; st.forEach((a0, j) => plan.push({ ...c, a: a0, b: Math.min(c.b, a0 + L2), tr: null, th: null, ...(j ? { src: { ...c.src, el: lazyEl(), lazy: true } } : {}) })); /* cada pedazo con su propio reproductor (se carga recién al acercarse) para que no se trabe al pasar de uno a otro */ });
      let plan2 = plan; if (T.ramp) { plan2 = []; for (const c of plan) { if (c.k !== 'v' || c.b - c.a < 1.2) { plan2.push(c); continue; } const L3 = c.b - c.a, m1 = c.a + L3 * .55; plan2.push({ ...c, b: m1, sp: 2 }, { ...c, a: m1, b: m1 + L3 * .2, sp: .5, tr: null, nocut: 1, src: { ...c.src, el: lazyEl(), lazy: true } }); } } /* velocidad: rápido y después lento */
      if (T.slow) for (const c of plan2) if (c.k === 'v') { c.b = c.a + (c.b - c.a) * T.slow; c.sp = T.slow; }
      P.clips = plan2; P.clips.forEach((c, i) => { if (c.k !== 'v') c.d = (photoD || per) + (i ? td : 0); if (i && !c.nocut) c.tr = { k: T.t[(i - 1) % T.t.length], d: Math.min(td, clen(c) * .45) }; delete c.nocut; });
      for (const c of P.clips) if (!c.th) thumb(c);
      const fx = T.f && filterOp(T.f); if (fx) addL({ k: 'fx', op: fx, label: 'Filtro ' + T.f }); if (T.grain) addL({ k: 'fx', op: { kind: 'adjust', p: { gra: T.grain, vig: .3 } }, label: 'Grano' });
      const Tt = total(); P.fo = Math.min(1, Tt / 6); const S = starts();
      if (P.music && goal !== 'song') { const b1 = beatOf(P.music.buf); P.music.from = bestStart(P.music.buf, Math.min(Tt, P.music.dur), b1.beat, b1.off); P.music.fo2 = Math.min(1.5, Tt / 6); } /* el tramo más movido de la canción que entra en el video */
      const mf = T.mf ?? .8, M0 = (e, t0, d, f = mf) => { if (t0 >= Tt - .05) return; addL({ k: 'mo', e, f, label: MOM[e][0], t0: Math.max(0, t0), t1: Math.min(Tt, t0 + d) }); };
      if (T.cont != null) P.clips.forEach((c, i) => M0(T.cont, S[i], clen(c), mf * .8));
      if (T.mo) P.clips.forEach((c, i) => { if (i) M0(T.mo[(i - 1) % T.mo.length], S[i] + trd(i) * .85, MOM[T.mo[(i - 1) % T.mo.length]][1]); });
      if (T.bt != null) { const b0 = P.music ? (beat - P.music.from % beat) % beat : 0; for (let x = b0 + beat; x < Tt - .3; x += beat * (beat < .45 ? 2 : 1)) { if (S.some((s, i) => i && Math.abs(x - (s + trd(i))) < .3)) continue; M0(T.bt, x, Math.min(MOM[T.bt][1], beat * .9), mf * .7); } }
      if (T.labels) T.labels.forEach((s, i) => { if (i < S.length) addL({ k: 'text', s, t0: S[i] + trd(i), t1: S[i] + clen(P.clips[i]), st: T.st, x: .5, y: .12, size: .075, ai: T.ai, ao: 'fade', lp: '' }); });
      if (T.title) addL({ k: 'text', s: T.title, t0: .2, t1: Math.min(Tt, Math.max(2.4, per * 2)), st: T.st, x: .5, y: .45, size: .1, ai: T.ai, ao: 'fade', lp: T.lp || '' });
      if (T.end && Tt > 4) addL({ k: 'text', s: T.end, t0: Tt - Math.min(2.5, per * 2), t1: Tt, st: T.st, x: .5, y: .5, size: .08, ai: 'fade', ao: '', lp: '' });
      await fontsReady([T.st]); ok = true;
    }, 'Armando el video…', T.em, 'plantilla', 3000);
    if (!ok || !P || !P.clips.length) return; show(); seek(0); D.toast('Listo: tocá el video para verlo. Podés cambiar textos, música y transiciones');
  }

  // ---------- guardar ----------
  function saveSheet() {
    if (playing) pause(); if (!P || !P.clips.length) return; let q = D.S.vq || '1080';
    const go = mode => { let blob = null; D.busy(async () => { blob = await encodeVideo(q, x => window.__prog && window.__prog(x)); }, 'Grabando el video…', '🎬', 'exportar', Math.max(4000, total() * 900)).then(async () => { if (!blob) return; const d = new Date(), z = k => String(k).padStart(2, '0'), r = await D.nat.save(blob, `Revelado_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.mp4`, mode); if (r === 'error') return D.toast('No se pudo guardar. Revisá el espacio libre'); if (r === 'ok' && mode !== 'share') { D.closeSheet(); D.toast('Video guardado en la galería, álbum Revelado'); } }); };
    const gif = () => { let blob = null; D.busy(async () => { const { GIFEncoder, quantize, applyPalette } = await import('./vgif.js'), enc = GIFEncoder(); if (total() > 20) D.toast('El GIF se corta a los primeros 20 segundos'); const [w0, h0] = dims(4096), k = Math.min(1, 480 / Math.max(w0, h0)); await walk({ fps: 10, Q: [Math.round(w0 * k / 2) * 2, Math.round(h0 * k / 2) * 2], until: 20, each: async (a, W, H) => { const px = G.read(a), pal = quantize(px, 256, { format: 'rgb444' }), idx = applyPalette(px, pal, 'rgb444'); enc.writeFrame(idx, W, H, { palette: pal, delay: 100 }); } }); enc.finish(); blob = new Blob([enc.bytes()], { type: 'image/gif' }); }, 'Armando el GIF…', '🎞️', 'gif', Math.max(3000, total() * 600)).then(async () => { if (!blob) return; const r = await D.nat.save(blob, `Revelado_${Date.now()}.gif`, 'share'); if (r === 'error') D.toast('No se pudo guardar'); }); };
    const still = () => D.busy(async () => { const x = await frameCanvas({}); const b = await toBlob(x, 'image/png'); D.closeSheet(); hide(); await D.openPhoto(b); }, 'Sacando el cuadro…', '📸', 'cuadro', 1200);
    const info = h('p.ns'), upd = () => { const [W, H] = dims(q === '1080' ? 1080 : 720); info.textContent = `${W} × ${H} · ${fmtT(total())} · ${q === 'wa' ? 'liviano para mandar por WhatsApp' : 'buena calidad'}`; };
    const s2 = seg([['Hasta 1080p', '1080'], ['720p', '720'], ['WhatsApp', 'wa']], q, v => { q = D.S.vq = v; D.keep(); upd(); }); upd();
    D.sheet('Guardar video', s2, info, D.markInput(), h('div.act', {}, D.bt('Compartir', () => go('share'), false, 'share-2'), D.bt('Guardar', () => go('gallery'), true, 'download')), h('div.act', {}, D.bt('GIF animado', gif, false, 'film'), D.bt('Este cuadro como foto', still, false, 'image')), note('Mientras se graba no cierres la app. Un minuto de video tarda más o menos un minuto.'));
  }

  // ---------- pantalla ----------
  function show() { boot(); root.hidden = false; $('#home').hidden = true; $('#ed').hidden = true; if (P && P.clips.length) { ui(); requestAnimationFrame(() => seek(t)); } }
  function hide() { if (playing) pause(); root.hidden = true; }
  function free() { // descarta el video abierto y libera la memoria (videos, texturas y la placa gráfica del editor de video)
    try { if (playing) pause(); stopMedia(); } catch (_) { }
    const subs = []; if (P) { for (const c of P.clips) { subs.push(c); if (c.cells) for (const x of c.cells) if (x.c) subs.push(x.c); } for (const l of P.layers) if (l.c) subs.push(l.c); }
    for (const c of subs) { try { if (c.src && c.src.el) { c.src.el.pause(); c.src.el.removeAttribute('src'); c.src.el.load(); } if (c.src && c.src.bmp && c.src.bmp.close) c.src.bmp.close(); if (c.src && c.src.vurl && c.src.vurl.startsWith('blob:')) URL.revokeObjectURL(c.src.vurl); } catch (_) { } }
    if (music) { music.pause(); music = null; } P = null; hist = []; trCache = { key: null, urls: [] }; moCache = {}; sel = 0; t = 0; dock.replaceChildren(); track.replaceChildren(); $('#vundo').disabled = true;
    if (G) { const del = x => { try { if (x && x.t) G.del(x); } catch (_) { } }; for (const c of subs) { if (c.src) del(c.src.tex); del(c.ptex); } for (const u of ups) del(u); ups.length = 2; ups[0] = ups[1] = null; del(prevTex); prevTex = null; for (const x of txC.values()) del(x.tex); txC.clear(); for (const o of G.pool.splice(0)) del(o); for (const [, v] of VE.cache) del(v); VE.cache.clear(); }
  }
  async function start(items) { boot(); P = fresh(); hist = []; sel = 0; t = 0; tab = 'Cortar'; $('#vundo').disabled = true; if (music) { music.pause(); music = null; } root.hidden = false; $('#home').hidden = true; dock.replaceChildren(); track.replaceChildren(); const ok = await addItems(items, 0); hist = []; $('#vundo').disabled = true; if (!ok) { root.hidden = true; D.home(); return; } show(); seek(0); }
  // ---------- proyectos guardados: se guarda todo menos los reproductores; los videos se vuelven a abrir desde el teléfono ----------
  async function packProj() {
    const srcs = [], sid = new Map(), seen = new WeakMap();
    const imgBlob = async b => { const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); return await new Promise(r => c.toBlob(r, 'image/jpeg', .92)); };
    const walk = async v => {
      if (v == null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
      if (v instanceof Blob || ArrayBuffer.isView(v)) return v;
      if (typeof AudioBuffer !== 'undefined' && v instanceof AudioBuffer) return { __ab: { sr: v.sampleRate, ch: Array.from({ length: v.numberOfChannels }, (_, i) => v.getChannelData(i).slice()) } };
      if ((typeof ImageBitmap !== 'undefined' && v instanceof ImageBitmap) || v instanceof HTMLCanvasElement) return { __img: await imgBlob(v) };
      if (v.meta && v.read) { const key = v.meta; if (!sid.has(key)) { sid.set(key, srcs.length); srcs.push({ input: v.input instanceof Blob ? v.input : v.input ? { url: v.input.url } : null, cin: v.cin || null }); } return { __vs: sid.get(key), lazy: !!v.lazy }; }
      if (v.bmp && v.w && v.h && !v.meta) return { __ps: v.blob || await imgBlob(v.bmp) };
      if (Array.isArray(v)) { const o = []; for (const x of v) o.push(await walk(x)); return o; }
      if (Object.getPrototypeOf(v) !== Object.prototype) return undefined; /* texturas, reproductores y demás: se rehacen solos */
      if (seen.has(v)) return seen.get(v); const o = {}; seen.set(v, o); for (const k of Object.keys(v)) { if (k === 'el' || k === 'th0') continue; const x = await walk(v[k]); if (x !== undefined) o[k] = x; } return o; };
    const body = await walk(P);
    for (const sx of srcs) { const u = sx.cin ? sx.cin.url : sx.input && sx.input.url; if (u && D.nat.keepVideo) { const k = await D.nat.keepVideo(u).catch(() => null); if (k) sx.keep = k; else console.warn('proyecto: no se pudo copiar un video, se va a leer del original'); } } /* copia propia: así el proyecto abre aunque se reinicie el teléfono */
    return { v: 1, srcs, P: body };
  }
  async function unpackProj(d) {
    const base = [];
    for (const sx of d.srcs) { let c = null; try { if (sx.keep) c = await mkVideo0({ url: sx.keep, conv: 1 }); } catch (e) { console.warn('proyecto: copia guardada', e.message); } try { if (!c && sx.cin) c = await mkVideo0(sx.cin); } catch (_) { } if (!c && sx.input) c = await mkVideo(sx.input instanceof Blob ? sx.input : { url: sx.input.url }); if (c && !c.src.input) c.src.input = sx.input; base.push(c && c.src); }
    const walk = async v => {
      if (v == null || typeof v !== 'object' || v instanceof Blob || ArrayBuffer.isView(v)) return v;
      if (v.__ab) { const b = new AudioBuffer({ length: v.__ab.ch[0].length, sampleRate: v.__ab.sr, numberOfChannels: v.__ab.ch.length }); v.__ab.ch.forEach((x, i) => b.copyToChannel(x, i)); return b; }
      if (v.__img) return await createImageBitmap(v.__img);
      if (v.__vs != null) { const b = base[v.__vs]; if (!b) throw new Error('No se encontró uno de los videos del proyecto (¿lo borraste del teléfono?)'); return v.lazy ? { ...b, el: lazyEl(), lazy: true } : b; }
      if (v.__ps) { const bmp = await D.bitmap(v.__ps, 2048); return { bmp, w: bmp.width, h: bmp.height, blob: v.__ps }; }
      if (Array.isArray(v)) { const o = []; for (const x of v) o.push(await walk(x)); return o; }
      const o = {}; for (const k of Object.keys(v)) o[k] = await walk(v[k]); return o; };
    return await walk(d.P);
  }
  const wavURL = b => { const n = b.length, ch = b.numberOfChannels, dv = new DataView(new ArrayBuffer(44 + n * ch * 2)), ws = (o, s2) => [...s2].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0))); ws(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * 2, true); ws(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true); dv.setUint32(24, b.sampleRate, true); dv.setUint32(28, b.sampleRate * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true); ws(36, 'data'); dv.setUint32(40, n * ch * 2, true); const C = Array.from({ length: ch }, (_, i) => b.getChannelData(i)); let o = 44; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { dv.setInt16(o, clamp(C[c][i], -1, 1) * 32767, true); o += 2; } return URL.createObjectURL(new Blob([dv], { type: 'audio/wav' })); };
  async function saveProj(name) {
    if (!P || !P.clips.length) return; const d = await packProj(), L = (await D.nat.kv('get', 'vproj').catch(() => null)) || [], id = P.pid || ('p' + Date.now()); P.pid = id; d.P.pid = id;
    await D.nat.kv('put', 'vp:' + id, d); const th = P.clips[0] && P.clips[0].th || ''; const e = { id, name: name || (L.find(x => x.id === id) || {}).name || 'Proyecto ' + new Date().toLocaleDateString(), date: Date.now(), dur: total(), n: P.clips.length, th, keep: d.srcs.map(x => x.keep && x.keep.split('keep/')[1]).filter(Boolean) };
    await D.nat.kv('put', 'vproj', [e, ...L.filter(x => x.id !== id)].slice(0, 30)); D.toast('Proyecto guardado: ' + e.name);
  }
  async function openProj(id) {
    const d = await D.nat.kv('get', 'vp:' + id); if (!d) return D.toast('No se encontró el proyecto'); boot(); free(); let NP = null;
    await D.busy(async () => { NP = await unpackProj(d); }, 'Abriendo el proyecto…', '🎞️', 'proyecto', 4000); if (!NP) return;
    P = { ...fresh(), ...NP }; hist = []; sel = 0; t = 0; tab = 'Cortar'; $('#vundo').disabled = true; if (music) { music.pause(); music = null; } if (P.music && P.music.buf) { music = new Audio(P.music.url && P.music.url.startsWith('m/') ? P.music.url : wavURL(P.music.buf)); music.preload = 'auto'; }
    root.hidden = false; $('#home').hidden = true; dock.replaceChildren(); track.replaceChildren(); for (const c of P.clips) if (!c.th) thumb(c); show(); seek(0);
  }
  async function projSheet() {
    const L = (await D.nat.kv('get', 'vproj').catch(() => null)) || []; if (!L.length) return D.toast('Todavía no guardaste proyectos');
    const list = h('div', {}, ...L.map(e => h('div.ly', {}, e.th ? h('img', { src: e.th, style: 'width:42px;height:42px;object-fit:cover;border-radius:8px' }) : null, h('button.cp', { style: 'flex:1;text-align:left', textContent: `${e.name} · ${fmtT(e.dur)} · ${new Date(e.date).toLocaleDateString()}`, onclick: () => { D.closeSheet(); openProj(e.id).catch(x => D.toast(x.message)); } }), h('button.ib', { html: icon('trash-2'), 'aria-label': 'Borrar ' + e.name, onclick: () => D.sheet('¿Borrar el proyecto?', h('p', { textContent: `«${e.name}» se borra para siempre (tus videos y fotos del teléfono no se tocan).` }), h('div.act', {}, D.bt('No', () => projSheet()), D.bt('Borrar', async () => { await D.nat.kv('del', 'vp:' + e.id).catch(() => { }); const rest = L.filter(x => x.id !== e.id), used = new Set(rest.flatMap(x => x.keep || [])); D.nat.dropKept && D.nat.dropKept((e.keep || []).filter(n => !used.has(n))); await D.nat.kv('put', 'vproj', rest); D.closeSheet(); D.toast('Borrado'); }, true))) }))));
    D.sheet('Proyectos guardados', list);
  }
  function saveProjSheet(after) { const inp = h('input', { type: 'text', value: (P.pname || ''), placeholder: 'Nombre del proyecto', style: 'width:100%;padding:12px;border-radius:12px;font-size:16px' });
    D.sheet('Guardar proyecto', h('p', { textContent: 'Se guarda para seguir editándolo después. Los videos se vuelven a leer del teléfono, así que no los borres.' }), inp, h('div.act', {}, D.bt('Cancelar', () => D.closeSheet()), D.bt('Guardar', async () => { P.pname = inp.value.trim(); D.closeSheet(); await D.busy(() => saveProj(P.pname), 'Guardando el proyecto…', '💾', 'gproj', 2000); after && after(); }, true))); }
  async function begin() {
    const go = async kind => { D.closeSheet(); if (kind === 'v') { const x = await D.nat.pickVideo(); if (x) start([{ video: true, x }]); } else { const L = await D.nat.pickImages(30); if (L.length) start(L.map(x => ({ video: false, x }))); } };
    D.sheet('Video', h('div', {}, P && P.clips.length ? D.row('🎞️', 'Seguir con el anterior', `${P.clips.length} clips · ${fmtT(total())}`, () => { D.closeSheet(); show(); }) : null, D.row('💾', 'Proyectos guardados', 'Seguí uno que guardaste', () => { D.closeSheet(); projSheet(); }), D.row('✨', 'Plantillas', 'Elegís fotos y se arma solo, con música', () => { D.closeSheet(); tplSheet(); }), D.row('🎬', 'Editar un video', 'Cortar, unir, transiciones, textos, música', () => go('v')), D.row('🖼️', 'Video con fotos', 'Elegís fotos y lo armás a tu gusto', () => go('p')), D.row('🪟', 'Collage de video', 'Recuadros con videos y fotos a la vez', () => { D.closeSheet(); collageSheet(false); }), D.row('🧱', 'Empezar vacío', 'Vas sumando capas: videos, fotos, textos, música…', () => { D.closeSheet(); emptySheet(); })));
  }
  $('#vback').innerHTML = icon('arrow-left'); $('#vback').onclick = () => api.back(); $('#vundo').innerHTML = icon('undo-2'); $('#vundo').onclick = () => { if (!hist.length) return; P = hist.pop(); $('#vundo').disabled = !hist.length; sel = clamp(sel, 0, P.clips.length - 1); ui(); seek(Math.min(t, total())); }; $('#vok').onclick = saveSheet; playB.innerHTML = icon('play');
  addEventListener('resize', () => { if (!root.hidden) draw(); });
  const api = { open: begin, openWith: lines => start(lines.map(u => ({ video: u.includes('#video'), x: u.includes('#video') ? { url: u } : null, url: u }))).catch(e => D.toast(e.message)), start, show, hide, get shown() { return !root.hidden; }, back() { if (pmode === 'zone') { pmode = null; ui(); return; } if (playing) pause();
      D.sheet('¿Salir del video?', h('p', { textContent: 'Si salís sin guardar, se descarta lo que hiciste. «Guardar proyecto» lo deja para seguirlo después; «Guardar» (arriba) graba el video terminado.' }), h('div.act', {}, D.bt('Seguir editando', () => D.closeSheet()), D.bt('Guardar proyecto y salir', () => saveProjSheet(() => { free(); hide(); D.home(); })), D.bt('Salir sin guardar', () => { D.closeSheet(); free(); hide(); D.home(); }, true))); },
    free, saveProj, openProj, projSheet, get P() { return P; }, seek, get t() { return t; }, draw, encode: q => encodeVideo(q), frameCanvas, track: trackFaces, walk, pause, play, useTpl, autoSubs, mix: mixAudio, get tab() { return tab; }, set tab(x) { tab = x; ui(); }, get VE() { return VE; } };
  return api;
}
