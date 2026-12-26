// Línea de tiempo del editor de video: ondas de sonido y gestos (mantener apretado para mover).
// ---------- ondas ----------
const PKS = new WeakMap(), HZ = 50;
function peaks(buf) { // intensidad del sonido, 50 valores por segundo entre 0 y 1
  let p = PKS.get(buf); if (p) return p; const x = buf.getChannelData(0), y = buf.numberOfChannels > 1 ? buf.getChannelData(1) : x, n = Math.max(1, Math.ceil(buf.duration * HZ)), hop = buf.sampleRate / HZ, st = Math.max(1, Math.floor(hop / 64)); p = new Float32Array(n); let mx = 0;
  for (let i = 0; i < n; i++) { const a = Math.floor(i * hop), b = Math.min(x.length, Math.floor((i + 1) * hop)); let q = 0, c = 0; for (let j = a; j < b; j += st) { const v = (x[j] + y[j]) / 2; q += v * v; c++; } p[i] = c ? Math.sqrt(q / c) : 0; if (p[i] > mx) mx = p[i]; }
  if (mx > 1e-4) for (let i = 0; i < n; i++) p[i] = Math.pow(p[i] / mx, .8); PKS.set(buf, p); return p; }
const WV = new WeakMap();
/** Lienzo con la onda. L: segundos que ocupa la barra; at(s): segundo del sonido que suena en ese punto de la barra; amp(s): volumen ahí. */
export function wave(o, buf, L, w, at, amp, key) {
  const W = Math.max(2, Math.min(4000, Math.round(w))), k = W + '|' + key, old = WV.get(o); if (old && old.k === k && old.b === buf) return old.c;
  const p = peaks(buf), c = document.createElement('canvas'), H = 60; c.className = 'vwv'; c.width = W; c.height = H; const g = c.getContext('2d'), step = 3;
  for (let x = 0; x < W; x += step) { const s = x / W * L, e = at(s), d = step / W * L * HZ, i0 = Math.max(0, Math.floor(e * HZ)), i1 = Math.min(p.length - 1, Math.max(i0, Math.floor(i0 + d))); let m = 0; for (let i = i0; i <= i1; i++) if (p[i] > m) m = p[i]; m = Math.min(1, m * amp(s)); const hh = Math.max(2, m * (H - 4)); g.fillStyle = `rgba(255,255,255,${(.38 + m * .5).toFixed(2)})`; g.fillRect(x, (H - hh) / 2, 2, hh); }
  WV.set(o, { k, b: buf, c }); return c; }

// ---------- mantener apretado ----------
/** begin(x, y) arranca el arrastre y devuelve { move(x, y), end(ok) }. Si el dedo se mueve antes de tiempo, es un desplazamiento común. */
export function holdDrag(e, tl, S, begin) {
  if (e.button || S.pinch) return; const x0 = e.clientX, y0 = e.clientY, id = e.pointerId; let G = null, last = [x0, y0], raf = 0;
  const auto = () => { if (!G) return; const R = tl.getBoundingClientRect(), [x, y] = last, z = 44; let dx = 0, dy = 0; if (x < R.left + z) dx = -(R.left + z - x) / 5; else if (x > R.right - z) dx = (x - R.right + z) / 5; if (y < R.top + 14) dy = -4; else if (y > R.bottom - 14) dy = 4; const a = tl.scrollLeft, b = tl.scrollTop; if (dx) tl.scrollLeft += Math.max(-9, Math.min(9, dx)); if (dy) tl.scrollTop += dy; if (tl.scrollLeft !== a || tl.scrollTop !== b) G.move(x, y); raf = requestAnimationFrame(auto); };
  const off = () => { clearTimeout(tm); cancelAnimationFrame(raf); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', cc); if (S.stop === cancel) S.stop = null; };
  const tm = setTimeout(() => { if (S.pinch) return off(); G = begin(x0, y0); if (!G) return off(); S.held = true; S.quiet = performance.now() + 1e6; if (navigator.vibrate) try { navigator.vibrate(18); } catch (_) { } raf = requestAnimationFrame(auto); }, 330);
  const fin = ok => { const g = G; G = null; off(); if (g) { S.held = false; S.quiet = performance.now() + 350; g.end(ok); } };
  const mv = ev => { if (ev.pointerId !== id) return; if (!G) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 9) off(); return; } last = [ev.clientX, ev.clientY]; G.move(...last); }, up = ev => { if (ev.pointerId === id) fin(true); }, cc = ev => { if (ev.pointerId === id) fin(false); }, cancel = () => fin(false);
  S.stop = cancel; addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', cc); }
/** Copia flotante del elemento, que sigue al dedo. */
export function ghost(el, x0, y0) { const r = el.getBoundingClientRect(), g = el.cloneNode(true), w = Math.min(r.width, 190), ox = r.width > w ? w / 2 : x0 - r.left; if (el.querySelector('canvas')) g.querySelector('canvas').remove(); g.classList.add('vghost'); g.style.cssText += `;position:fixed;left:0;top:0;width:${w}px;height:${r.height}px;z-index:90;pointer-events:none;margin:0`; document.body.append(g); el.classList.add('vlift'); const mv = (x, y) => { g.style.transform = `translate(${x - ox}px,${y - r.height * .75}px) scale(1.06)`; }; mv(x0, y0); return { mv, end() { g.remove(); el.classList.remove('vlift'); } }; }
/** Marca de dónde va a caer lo que se arrastra. */
export function marker() { const m = document.createElement('div'); m.className = 'vins'; document.body.append(m); return { at(x, y, w, hh) { m.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${hh}px;display:block`; }, hide() { m.style.display = 'none'; }, end() { m.remove(); } }; }
