// Recursos que se bajan una sola vez (modelos de IA y música): no vienen en el instalador, así las actualizaciones son livianas.
// Quedan guardados en el teléfono y funcionan sin internet. La lista (packs.json) la arma la compilación.
const N = window.Nativo && window.Nativo.packSizes ? window.Nativo : null;
const BASE = 'https://github.com/victortandil/revelado/releases/download/';
let man = null, cb = null; const okC = {};
const h = (t, a = {}, ...k) => { const [tag, ...cl] = t.split('.'), e = document.createElement(tag || 'div'); if (cl.length) e.className = cl.join(' '); for (const [q, v] of Object.entries(a)) { if (q === 'style') e.style.cssText = v; else if (q.startsWith('on')) e[q] = v; else if (q === 'textContent') e.textContent = v; else e.setAttribute(q, v); } e.append(...k.filter(Boolean)); return e; };
const mb = b => b >= 1 << 30 ? (b / (1 << 30)).toFixed(1).replace('.', ',') + ' GB' : Math.max(1, Math.round(b / (1 << 20))) + ' MB';
window.__pk = (a, b) => cb && cb(a, b); // avisos de la descarga que manda la parte nativa
async function load() { if (man) return man; try { man = await (await fetch(new URL('../packs.json', import.meta.url))).json(); } catch (_) { man = { tag: '', packs: {} }; } return man; }
const missing = P => { if (!N || !P) return []; const S = JSON.parse(N.packSizes(JSON.stringify(P.files.map(f => f[0])))); return P.files.filter((f, i) => S[i] !== f[1]); };

export async function list() { const m = await load(); return Object.entries(m.packs).map(([id, P]) => { const mis = missing(P), tot = P.files.reduce((a, f) => a + f[1], 0); return { id, name: P.n, size: tot, left: mis.reduce((a, f) => a + f[1], 0), ok: !mis.length }; }); }
export async function has(id) { if (!N || okC[id]) return true; const m = await load(), P = m.packs[id]; if (!P) return true; /* sin lista: recursos dentro de la app (versión de escritorio o de prueba) */ return okC[id] = !missing(P).length; }
export async function drop(id) { const m = await load(), P = m.packs[id]; if (N && P) { N.packDrop(JSON.stringify(P.files.map(f => f[0]))); delete okC[id]; } }

// Baja lo que falte de un recurso. onp(bajado, total). Devuelve true si quedó completo.
export async function fetchPack(id, onp = () => { }) {
  if (!N) return true; const m = await load(), P = m.packs[id]; if (!P) return true; const mis = missing(P), tot = mis.reduce((a, f) => a + f[1], 0); let done = 0;
  for (const f of mis) { await new Promise((ok, no) => { cb = (a, b) => { if (a === 'pct') onp(done + Math.min(f[1], +b), tot); else if (a === 'ok') { cb = null; ok(); } else if (a === 'error') { cb = null; no(new Error(b || 'no se pudo bajar')); } }; N.packGet(f[0], BASE + m.tag + '/' + f[2], f[1]); }); done += f[1]; onp(done, tot); }
  return okC[id] = !missing(P).length;
}

// Tarjeta propia (va por encima de todo): pregunta, muestra el avance y deja cancelar
function card() { let el = document.getElementById('pkcard'); if (el) el.remove(); el = h('div', { id: 'pkcard', style: 'position:fixed;inset:0;z-index:99999;background:#000a;display:grid;place-items:center;padding:22px' }); const box = h('div', { style: 'background:var(--p,#1c2440);color:var(--t,#fff);border:1.5px solid var(--ln,#fff3);border-radius:22px;padding:20px;max-width:420px;width:100%;display:flex;flex-direction:column;gap:12px;font:500 15px/1.35 inherit' }); el.append(box); document.body.append(el); return { el, box, close: () => el.remove() }; }
const btn = (t, f, main) => h('button', { textContent: t, onclick: f, style: `flex:1;min-height:46px;border-radius:14px;border:1.5px solid var(--kb,#fff4);font:700 15px inherit;color:${main ? '#fff' : 'var(--t,#fff)'};background:${main ? 'var(--ac,#ff8a3d)' : 'transparent'}` });

// Asegura que un recurso esté: si falta, pregunta y lo baja. Devuelve true si se puede seguir.
export async function need(id, why) {
  if (await has(id)) return true; const m = await load(), P = m.packs[id], mis = missing(P), tot = mis.reduce((a, f) => a + f[1], 0);
  return new Promise(res => { const c = card(), bar = h('div', { style: 'height:10px;border-radius:5px;background:#fff2;overflow:hidden' }, h('i', { style: 'display:block;height:100%;width:0;background:var(--ac,#ff8a3d);transition:width .25s' })), st = h('p', { style: 'margin:0;opacity:.85;font-size:13.5px' }), row = h('div', { style: 'display:flex;gap:10px' });
    const ask = err => { st.textContent = err ? 'No se pudo bajar: ' + err + '. Lo ya bajado queda guardado y sigue desde ahí.' : `Se baja una sola vez (${mb(tot)}) y queda guardado: después funciona sin internet. Conviene usar wifi.`; bar.style.display = 'none'; row.replaceChildren(btn('Ahora no', () => { c.close(); res(false); }), btn(err ? 'Reintentar' : 'Bajar ' + mb(tot), go, true)); };
    const go = async () => { if (N.packFree() < tot + (80 << 20)) return ask('no hay espacio libre suficiente (hacen falta ' + mb(tot) + ')'); bar.style.display = ''; st.textContent = 'Bajando… 0 %'; row.replaceChildren(btn('Cancelar', () => { N.packStop(); }));
      try { const ok = await fetchPack(id, (d, t) => { const q = t ? d / t : 1; bar.firstChild.style.width = (q * 100).toFixed(1) + '%'; st.textContent = `Bajando… ${Math.round(q * 100)} % (${mb(d)} de ${mb(t)})`; }); c.close(); res(ok); } catch (e) { ask(String(e.message) === 'cancelado' ? 'se canceló' : e.message); } };
    c.box.append(h('b', { textContent: (why || 'Para esto') + ' hace falta «' + P.n + '»', style: 'font-size:17px' }), st, bar, row); ask(); });
}

// Hoja de Opciones: qué hay bajado, cuánto ocupa, bajar o borrar
export async function manage() {
  const c = card(), body = h('div', { style: 'display:flex;flex-direction:column;gap:10px;max-height:60vh;overflow:auto' });
  const draw = async () => { const L = await list(); body.replaceChildren(...L.map(p => h('div', { style: 'display:flex;align-items:center;gap:10px' }, h('div', { style: 'flex:1;min-width:0' }, h('b', { textContent: p.name, style: 'display:block' }), h('span', { textContent: p.ok ? `Guardado · ${mb(p.size)}` : p.left < p.size ? `Falta bajar ${mb(p.left)} de ${mb(p.size)}` : `Sin bajar · ${mb(p.size)}`, style: 'font-size:13px;opacity:.8' })),
    N ? (p.ok ? btn('Borrar', async () => { await drop(p.id); draw(); }) : btn('Bajar', async () => { c.close(); await need(p.id, 'Para usarlo sin internet'); manage(); }, true)) : null)), !L.length ? h('p', { textContent: 'En esta versión los recursos vienen dentro de la app.', style: 'margin:0' }) : null); const b = body.querySelectorAll('button'); b.forEach(x => { x.style.flex = 'none'; x.style.padding = '0 14px'; x.style.minHeight = '40px'; }); };
  c.box.append(h('b', { textContent: 'Recursos guardados en el teléfono', style: 'font-size:17px' }), h('p', { textContent: 'Se bajan una sola vez y no se vuelven a bajar al actualizar la app.', style: 'margin:0;font-size:13.5px;opacity:.85' }), body, h('div', { style: 'display:flex' }, btn('Cerrar', c.close))); draw();
}

// Primera vez que se abre la app: lista de recursos para elegir cuáles bajar ya. Después se bajan desde Opciones o cuando una herramienta los necesite.
export async function firstRun() {
  if (!N) return; try { if (localStorage.getItem('pk1')) return; localStorage.setItem('pk1', '1'); } catch (_) { return; }
  const L = (await list()).filter(p => !p.ok); if (!L.length) return;
  const DEF = { ia: 1, voz: 1, musica: 1 }, NOTE = { ia: 'Varita, quitar fondo, eliminar objetos, estilos, caras', voz: 'Subtítulos automáticos en video', 'voz-precisa': 'Entiende mucho mejor, pero tarda más', voces: 'Para separar la voz de la música y subtitular canciones', musica: '105 canciones para tus videos' };
  const pick = new Set(L.filter(p => DEF[p.id]).map(p => p.id)), c = card(), body = h('div', { style: 'display:flex;flex-direction:column;gap:4px;max-height:52vh;overflow:auto' }), st = h('p', { style: 'margin:0;font-size:13.5px;opacity:.85' }), bar = h('div', { style: 'height:10px;border-radius:5px;background:#fff2;overflow:hidden;display:none' }, h('i', { style: 'display:block;height:100%;width:0;background:var(--ac,#ff8a3d);transition:width .25s' })), row = h('div', { style: 'display:flex;gap:10px' });
  const tot = () => L.filter(p => pick.has(p.id)).reduce((a, p) => a + p.left, 0), free = N.packFree();
  const ask = msg => { bar.style.display = 'none'; body.style.display = ''; st.textContent = msg || `Elegido: ${mb(tot())}. Libre en el teléfono: ${mb(free)}. Conviene usar wifi.`; row.replaceChildren(btn('Ahora no', c.close), pick.size ? btn('Bajar ' + mb(tot()), go, true) : null); };
  const go = async () => { if (free < tot() + (80 << 20)) return ask('No hay espacio libre suficiente para lo elegido: sacá algo de la lista.'); body.style.display = 'none'; bar.style.display = ''; row.replaceChildren(btn('Cancelar', () => N.packStop())); const ids = L.filter(p => pick.has(p.id)), T = tot(); let base = 0;
    try { for (const p of ids) { await fetchPack(p.id, (d, t) => { const q = (base + d) / T; bar.firstChild.style.width = (q * 100).toFixed(1) + '%'; st.textContent = `Bajando «${p.name}»… ${Math.round(q * 100)} % (${mb(base + d)} de ${mb(T)})`; }); base += p.left; pick.delete(p.id); } c.close(); }
    catch (e) { const rest = (await list()).filter(p => !p.ok); L.length = 0; L.push(...rest); draw(); ask(String(e.message) === 'cancelado' ? 'Se canceló. Lo ya bajado queda guardado.' : 'No se pudo bajar: ' + e.message + '. Lo ya bajado queda guardado.'); } };
  const draw = () => body.replaceChildren(...L.map(p => { const on = () => pick.has(p.id), b = h('button', { 'aria-pressed': on(), style: 'display:flex;align-items:center;gap:12px;text-align:left;padding:10px 6px;border:0;border-radius:12px;background:none;color:inherit;font:inherit;width:100%', onclick: () => { on() ? pick.delete(p.id) : pick.add(p.id); draw(); ask(); } }, h('span', { textContent: on() ? '☑' : '☐', style: 'font-size:22px;flex:none;color:' + (on() ? 'var(--ac,#ff8a3d)' : 'inherit') }), h('span', { style: 'flex:1;min-width:0' }, h('b', { textContent: p.name, style: 'display:block' }), h('span', { textContent: NOTE[p.id] || '', style: 'font-size:13px;opacity:.8' })), h('span', { textContent: mb(p.left), style: 'flex:none;font-size:13.5px;opacity:.9' })); return b; }));
  c.box.append(h('b', { textContent: '¿Bajamos los recursos ahora?', style: 'font-size:18px' }), h('p', { textContent: 'La app viene liviana. Los modelos de IA y la música se bajan una sola vez y quedan guardados (no se vuelven a bajar al actualizar). Lo que no bajes ahora se puede bajar después desde Opciones, o cuando una herramienta lo necesite.', style: 'margin:0;font-size:13.5px;opacity:.9' }), body, st, bar, row); draw(); ask();
}
