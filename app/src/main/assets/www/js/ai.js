import { aiRun, aiFree, hasAI } from './native.js'; import { info, warn } from './log.js';
let W = null, n = 0, tm = 0; const Q = new Map();
import { has as pkHas, need as pkNeed } from './packs.js';
let iaOk = false;
export function ai(t, a) { // los modelos se bajan una sola vez: si faltan, se pregunta antes de la primera tarea
  if (!iaOk) return pkHas('ia').then(ok => ok || pkNeed('ia', 'Para las herramientas con IA')).then(ok => { if (!ok) throw new Error('Faltan los modelos de IA (se bajan una sola vez)'); iaOk = true; return ai(t, a); });
  clearTimeout(tm); if (!W) { W = new Worker(new URL('ai-worker.js', import.meta.url), { type: 'module' }); const me = W, die = m => { for (const q of Q.values()) q[1](new Error(m)); Q.clear(); me.terminate(); if (W === me) W = null; }; me.onmessage = async e => { const d = e.data; if (d.warn) return warn(d.warn); if (d.rt) { try { me.postMessage({ rt: d.rt, r: await aiRun(d) }); } catch (x) { me.postMessage({ rt: d.rt, e: String(x.message || x) }); } return; } const q = Q.get(d.id); Q.delete(d.id); if (q) d.e ? q[1](new Error(d.e)) : q[0](d.r); }; me.onerror = e => die(e.message || 'no se pudo iniciar la IA'); me.postMessage({ nat: hasAI }); }
  const t0 = performance.now(); return new Promise((r, x) => { Q.set(++n, [r, x]); W.postMessage({ id: n, t, a }); }).then(r => { info(`IA ${t}: ${Math.round(performance.now() - t0)} ms`); return r; }, e => { warn(`IA ${t}: ${e.message}`); throw e; });
}
export function abortAI() { if (!W) return; for (const q of Q.values()) q[1](new Error('cancelado')); Q.clear(); W.terminate(); W = null; aiFree(); } // corta lo que esté haciendo la IA
export function rest() { clearTimeout(tm); tm = setTimeout(() => { if (!Q.size && W) { W.terminate(); W = null; aiFree(); } }, 40000); } // libera memoria tras un rato sin uso
