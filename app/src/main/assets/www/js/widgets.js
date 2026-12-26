import { icon } from './icons.js';
import { hex2rgb, rgb2hex } from './engine.js';
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, props = {}, ...kids) {
  const [t, ...cl] = tag.split('.'), e = document.createElement(t || 'div'); if (cl.length) e.className = cl.join(' '); if (t === 'button') e.type = 'button';
  for (const k in props) { const v = props[k]; if (v == null) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else if (k in e && k !== 'style' && k !== 'list') e[k] = v; else e.setAttribute(k, v); }
  e.append(...kids.flat().filter(x => x != null && x !== false)); return e;
}
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// Tiempo en MM:SS (o HH:MM:SS). Lo que dura menos de un segundo lleva decimales: MM:SS.DD. exact: también si no es un número entero de segundos
export function fmtT(s, exact) { let c = Math.max(0, Math.round((s || 0) * 100)); const show = c > 0 && c < 100 || exact && c % 100, p = x => String(x).padStart(2, '0'), H = Math.floor(c / 360000), M = Math.floor(c / 6000) % 60, S = Math.floor(c / 100) % 60; return (H ? p(H) + ':' : '') + p(M) + ':' + p(S) + (show ? '.' + p(c % 100) : ''); }
export function slider({ min = -100, max = 100, val = 0, def = 0, label = 'Valor', on, end }) {
  const fl = h('div.fl', {}, h('b')), th = h('div.th'), z = h('div.z'), el = h('div.sl', { role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-valuemin': min, 'aria-valuemax': max }, h('div.tr'), fl, z, th); let v = clamp(val, min, max) /* un valor fuera de rango no deja la bolita fuera de la pantalla */, last = 0, moved;
  const pc = x => (x - min) / (max - min) * 100; const draw = () => { const a = pc(v), b = pc(clamp(def, min, max)), o = min < 0 ? b : 0; fl.style.left = Math.min(a, o) + '%'; fl.style.width = Math.abs(a - o) + '%'; th.style.left = a + '%'; z.style.left = b + '%'; el.setAttribute('aria-valuenow', v); }; draw();
  const set = (n, fire) => { n = clamp(Math.round(n), min, max); if (n === v) return; v = n; draw(); fire && on && on(v); };
  // solo se mueve si arrastrás de costado desde la bolita: deslizar para arriba o abajo hace scroll del panel
  // end.pre: el aviso se da antes del cambio (para guardar el punto de deshacer con el valor anterior)
  const pre = () => { if (end && end.pre) end(v); }, post = () => { if (end && !end.pre) end(v); };
  let sx = null, sy, sv, go = false; el.addEventListener('pointerdown', e => { const r = el.getBoundingClientRect(), t = performance.now(), near = Math.abs(e.clientX - (r.left + pc(v) / 100 * r.width)) < 34; if (!near) { sx = null; return; } if (t - last < 280 && !moved) { pre(); set(def, true); post(); last = 0; sx = null; return; } last = t; moved = false; go = false; sx = e.clientX; sy = e.clientY; sv = v; th.classList.add('hold'); });
  el.addEventListener('pointermove', e => { if (sx == null) return; const dx = e.clientX - sx, dy = e.clientY - sy; if (!go) { if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { sx = null; th.classList.remove('hold'); return; } if (Math.abs(dx) < 5) return; go = true; moved = true; pre(); try { el.setPointerCapture(e.pointerId); } catch (_) { } } const r = el.getBoundingClientRect(); let n = sv + dx / r.width * (max - min); if (min < 0 && Math.abs(n - def) < (max - min) * .012) n = def; set(n, true); });
  const up = () => { th.classList.remove('hold'); if (sx == null) return; const was = go; sx = null; go = false; if (was) post(); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); pre(); set(v + d, true); post(); } });
  el.set = n => { v = clamp(n, min, max); draw(); }; return el;
}
export function labeled(label, o) { const f = o.unit ? v => fmtT(v / o.unit, true) : String, out = h('output' + (o.unit ? '.tm' : ''), { textContent: f(o.val) }); const on = o.on; const s = slider({ ...o, label, on: v => { out.textContent = f(v); on(v); } }); const e = h('div.lb', {}, h('span', { textContent: label }), s, out); e.set = v => { s.set(v); out.textContent = f(v); }; return e; }
export function seg(items, val, on) { const e = h('div.sg', { role: 'group' }); e.set = v => [...e.children].forEach((b, i) => { b.classList.toggle('on', items[i][1] === v); b.setAttribute('aria-pressed', items[i][1] === v); }); for (const [t, v] of items) e.append(h('button', { textContent: t, onclick: () => { e.set(v); on.call(e, v); } })); e.set(val); return e; }
export function chips(items, val, on) { const e = h('div.hs'); e.set = v => [...e.children].forEach((b, i) => b.classList.toggle('on', items[i][1] === v)); for (const [t, v] of items) e.append(h('button.cp', { textContent: t, onclick: ev => { e.set(v); ev.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); on(v); } })); e.set(val); return e; }
// fila de parámetros con un solo control deslizante
export function params(defs, vals, on, end) { // defs: [key,label,min,max,def,unit] (unit: si es un tiempo, cuántas partes tiene un segundo: 10 = décimas, 1 = segundos)
  const row = h('div.hs'), box = h('div'), e = h('div.pc', { style: 'padding:0' }, defs.length > 1 ? row : null, box); let cur = 0; const bs = defs.map((d, i) => h('button.pm', { onclick: () => pick(i) }, h('b'), h('span', { textContent: d[1] }))); row.append(...bs);
  const lab = () => bs.forEach((b, i) => { const d = defs[i], v = vals[d[0]] ?? d[4]; b.firstChild.textContent = d[5] ? fmtT(v / d[5], true) : v > 0 && d[2] < 0 ? '+' + v : v; b.classList.toggle('ch', v !== d[4]); b.classList.toggle('on', i === cur); });
  const pick = i => { cur = i; const d = defs[i]; const o = { min: d[2], max: d[3], def: d[4], val: vals[d[0]] ?? d[4], label: d[1], unit: d[5], on: v => { vals[d[0]] = v; lab(); on(d[0], v); }, end }; box.replaceChildren(defs.length > 1 ? slider(o) : labeled(d[1], o)); lab(); if (defs.length > 1) bs[i].scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); };
  e.refresh = () => pick(cur); pick(0); return e;
}
export const ibtn = (ic, label, on, cls = '') => h('button.ib' + cls, { html: icon(ic), 'aria-label': label, title: label, onclick: on });
export const SW = ['#ffffff', '#111111', '#e5383b', '#ff8c42', '#ffd23f', '#3bb273', '#2ec4e6', '#3a6ff7', '#8a4fff', '#f26ca7'];
const hsv = (H, s, v) => { const f = n => { const k = (n + H / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
const tohsv = ([r, g, b]) => { const m = Math.max(r, g, b), d = m - Math.min(r, g, b); let H = 0; if (d) H = m === r ? ((g - b) / d) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(H * 60 + 360) % 360, m ? d / m : 0, m]; };
export function colorPicker(val, on) { // hex
  let [H, s, v] = tohsv(hex2rgb(val)); const a = h('i'), b = h('i'), sv = h('div.sv', {}, a), hu = h('div.hu', {}, b), inp = h('input.hex', { value: val, maxLength: 7, 'aria-label': 'Código de color', style: 'margin:0;width:120px' }), sw = h('div.hs', { style: 'align-items:center;padding:3px 20px;gap:9px' });
  const out = f => { const c = rgb2hex(hsv(H, s, v)); sv.style.background = `linear-gradient(0deg,#000,#0000),linear-gradient(90deg,#fff,hsl(${H} 100% 50%))`; a.style.left = s * 100 + '%'; a.style.top = (1 - v) * 100 + '%'; b.style.left = H / 3.6 + '%'; if (f !== 'in') inp.value = c; if (f) on(c); };
  const drag = (el, fn) => { let d = false; el.addEventListener('pointerdown', e => { d = true; el.setPointerCapture(e.pointerId); fn(e, el.getBoundingClientRect()); }); el.addEventListener('pointermove', e => d && fn(e, el.getBoundingClientRect())); el.addEventListener('pointerup', () => d = false); el.addEventListener('pointercancel', () => d = false); };
  drag(sv, (e, r) => { s = clamp((e.clientX - r.left) / r.width, 0, 1); v = 1 - clamp((e.clientY - r.top) / r.height, 0, 1); out(1); }); drag(hu, (e, r) => { H = clamp((e.clientX - r.left) / r.width, 0, .9999) * 360; out(1); });
  const set = (c, f) => { [H, s, v] = tohsv(hex2rgb(c)); out(f); }; inp.oninput = () => { if (/^#[0-9a-f]{6}$/i.test(inp.value)) set(inp.value, 'in'); }; for (const c of SW) sw.append(h('button.sw', { style: 'background:' + c, 'aria-label': 'Color ' + c, onclick: () => set(c, 1) })); out(); return [sv, hu, sw, inp];
}

// Abre o cierra un panel deslizándolo (el resto de la pantalla acompaña el movimiento)
export function slide(el, open, done) {
  if (open) el.style.display = ''; const fin = () => { el.style.overflow = ''; if (!open) el.style.display = 'none'; done && done(); };
  if (!el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return fin();
  const hh = open ? el.scrollHeight : el.offsetHeight; el.style.overflow = 'hidden'; if (el._sl) el._sl.cancel();
  const a = el._sl = el.animate([{ height: (open ? 0 : hh) + 'px', opacity: open ? 0 : 1 }, { height: (open ? hh : 0) + 'px', opacity: open ? 1 : 0 }], { duration: 280, easing: 'cubic-bezier(.3,.75,.3,1)', fill: 'forwards' }); a.onfinish = () => { el._sl = null; fin(); a.cancel(); }; /* fill: sin esto hay un cuadro a tamaño completo antes de ocultarse */
}
