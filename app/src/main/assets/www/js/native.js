// Puente con Android; en un navegador común usa alternativas web (sirve para desarrollo).
const N = window.Nativo; export const REPO = 'victortandil/revelado';
export const version = N ? N.version() : '0.0.0'; export const isApp = !!N;
const wait = {}; let seq = 1; let updCb = null, inCb = null;
window.__nat = (k, a, b) => { if (k === 'pk') { window.__pk && window.__pk(a, b); return; } if (k === 'dl') dlCb && dlCb(a, b); else if (k === 'upd') updCb && updCb(a, b); else if (k === 'mus') musCb && musCb(a, b); else if (k === 'in') inCb && inCb(a); else if (wait[a]) { const f = wait[a]; delete wait[a]; f(b); } };
// canciones del teléfono: llegan de a tandas. cb(tipo, dato): part (lista), end, denied, error
let musCb = null; export const hasSongs = !!(N && N.songs);
export function songs(cb) { musCb = cb; N.songs(); } export function songsStop() { musCb = null; N && N.songsStop && N.songsStop(); }
export const songURL = id => '/song/' + id + '?vid'; export const appSettings = () => N && N.appSettings && N.appSettings();
export const onIncoming = f => { inCb = f; const p = N && N.pending(); if (p) f(p); };
const call = fn => new Promise(r => { const id = String(seq++); wait[id] = r; fn(id); });
export async function pickFile(mime, accept) { if (N) { const u = await call(id => N.pickType(id, mime)); return u ? loadUrl(u + '?raw') : null; } return new Promise(r => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => r(i.files[0] || null); i.oncancel = () => r(null); i.click(); }); }
export async function loadMany(u, max) { const L = u.split('\n'), R = await Promise.all(L.slice(0, max).map(q => loadUrl(q).catch(() => null))), o = R.filter(Boolean); o.bad = R.length - o.length; o.more = Math.max(0, L.length - max); return o; }
export async function pickMedia(max) { // fotos y videos: [{url, video}] o, en la computadora, [{x: File, video}]
  if (N && N.pickMedia) { const u = await call(id => N.pickMedia(id)); if (!u) return []; return u.split('\n').slice(0, max).map(q => ({ url: q.replace(/#video$/, ''), video: /#video$/.test(q) })); }
  return new Promise(r => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*,video/*'; i.multiple = true; i.onchange = () => r([...i.files].slice(0, max).map(f => ({ x: f, video: f.type.startsWith('video/') }))); i.oncancel = () => r([]); i.click(); });
}
export async function pickImages(max) { if (N && N.pickMany) { const u = await call(id => N.pickMany(id)); if (!u) return []; return loadMany(u, max); } return new Promise(r => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = max > 1; i.onchange = () => r([...i.files].slice(0, max)); i.oncancel = () => r([]); i.click(); }); }
export const hasTTS = !!(N && N.ttsSay);
export const ttsVoices = async () => { if (!hasTTS) return []; const r = await call(id => N.ttsVoices(id)); try { return JSON.parse(r || '[]'); } catch (_) { return []; } };
export const ttsSay = (text, voice, rate, pitch) => hasTTS ? call(id => N.ttsSay(id, text, voice, rate, pitch)) : Promise.resolve(null);
export async function keepVideo(u) { if (!N || !N.keepVideo) return null; return await call(id => N.keepVideo(id, u)); }
export function dropKept(L) { if (N && N.dropKept && L.length) N.dropKept(L.join(',')); }
export async function convertVideo(u) { if (!N || !N.convertVideo) return null; return await call(id => N.convertVideo(id, u)); }
/** Uno o varios videos: [{url}] o, en la computadora, [File]. */
export async function pickVideos(max = 30) { if (N && N.pickVideos) { const u = await call(id => N.pickVideos(id)); return u ? u.split('\n').slice(0, max).map(q => ({ url: q.replace(/#video$/, '') })) : []; } if (N) { const u = await call(id => N.pickType(id, 'video/*')); return u ? [{ url: u }] : []; } return new Promise(r => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'video/*'; i.multiple = true; i.onchange = () => r([...i.files].slice(0, max)); i.oncancel = () => r([]); i.click(); }); }
export async function pickImage() {
  if (N) { const u = await call(id => N.pick(id)); return u ? loadUrl(u) : null; }
  return new Promise(r => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => r(i.files[0] || null); i.oncancel = () => r(null); i.click(); });
}
export async function loadUrl(u) { const r = await fetch(u); if (!r.ok) throw new Error('lectura'); return r.blob(); }
export async function save(blob, name, mode) { // mode: gallery | share | as
  if (!N) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return 'ok'; }
  return call(async id => {
    if (!N.begin(id, name, blob.type, mode)) return window.__nat('r', id, 'error');
    const st = 768 * 1024; for (let i = 0; i < blob.size; i += st) {
      const b = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.slice(f.result.indexOf(',') + 1)); f.readAsDataURL(blob.slice(i, i + st)); });
      if (!N.chunk(b)) return window.__nat('r', id, 'error');
    } N.end();
  });
}
export const newer = (a, b) => { const x = a.replace(/^v/, '').split('.').map(Number), y = b.replace(/^v/, '').split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
export async function checkUpdate() {
  let r; try { r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' }); } catch (e) { r = { ok: false, status: 'red' }; }
  if (!r.ok) { const t = N && N.latestTag ? await new Promise(ok => setTimeout(() => ok(N.latestTag()))) : ''; if (!t) throw new Error(r.status); return newer(t, version) ? { v: t.replace(/^v/, ''), url: `https://github.com/${REPO}/releases/download/${t}/Revelado.apk`, size: 0, notes: '' } : null; }
  const j = await r.json(), a = (j.assets || []).find(x => x.name.endsWith('.apk')); return a && newer(j.tag_name, version) ? { v: j.tag_name.replace(/^v/, ''), url: a.browser_download_url, size: a.size, notes: j.body || '' } : null;
}
export function install(url, cb) { updCb = cb; N ? N.install(url) : cb('error', 'Solo disponible en la app'); }
export const hasAI = !!(N && N.aiBegin);
const b64 = blob => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.slice(f.result.indexOf(',') + 1)); f.readAsDataURL(blob); });
export async function aiRun({ model, feeds, outs, drop }) { // manda los datos al motor nativo y trae los resultados como binario
  const F = [], parts = []; for (const k in feeds) { const f = feeds[k]; if (f.ref) { F.push({ k, ref: f.ref }); continue; } const u = f.d; parts.push(new Uint8Array(u.buffer, u.byteOffset, u.byteLength)); F.push({ k, t: f.t, dims: f.dims, mean: f.mean, std: f.std, len: u.byteLength }); }
  const id = N.aiBegin(JSON.stringify({ model, feeds: F, outs, drop })), all = new Blob(parts), st = 3 * 262144; for (let i = 0; i < all.size; i += st) if (!N.aiChunk(id, await b64(all.slice(i, i + st)))) throw new Error('sin memoria para la IA');
  const u = await call(c => N.aiRun(c, id)); if (!u || u.startsWith('error:')) throw new Error(u ? u.slice(6) : 'sin respuesta'); const b = await (await fetch(u)).arrayBuffer(), v = new DataView(b), R = []; let p = 0; for (const o of outs) { if (o.keep) { R.push(null); continue; } const n = v.getInt32(p, true); p += 4; const q = b.slice(p, p + n); p += n; R.push(o.t === 'u8' ? new Uint8Array(q) : new Float32Array(q)); } return R;
}
// red: el teléfono hace el pedido (evita CORS); el token de Cloudflare queda guardado en Android, nunca en la web
export const hasNet = !!(N && N.netRun); export const netHasKey = () => { try { return N ? N.netHasKey() : !!localStorage.getItem('cfk'); } catch (_) { return false; } };
export const netSetKey = (a, t) => { if (N) N.netSetKey(a, t); else localStorage.setItem('cfk', JSON.stringify([a, t])); };
export async function net(method, url, { headers = {}, body = null } = {}) { // → { status, blob }
  if (!N) { let u = url; const hd = { ...headers }; if (u.includes('{CUENTA}')) { const [a, t] = JSON.parse(localStorage.getItem('cfk') || '["",""]'); u = u.replace('{CUENTA}', a); hd.Authorization = 'Bearer ' + t; } const r = await fetch(u, { method, headers: hd, body }); return { status: r.status, blob: await r.blob() }; }
  const id = N.netBegin(); if (body) { const all = body instanceof Blob ? body : new Blob([body]), st = 3 * 262144; for (let i = 0; i < all.size; i += st) if (!N.aiChunk(id, await b64(all.slice(i, i + st)))) throw new Error('sin memoria'); }
  const u = await call(c => N.netRun(c, id, method, url, JSON.stringify(headers))); if (!u || u.startsWith('error:')) throw new Error(u ? u.slice(6) : 'sin respuesta'); const sp = u.indexOf(' '); return { status: +u.slice(0, sp), blob: await loadUrl(u.slice(sp + 1)) };
}
// stickers de WhatsApp: los guarda la app y WhatsApp los lee directamente
export const APK_URL = 'https://github.com/victortandil/Revelado/releases/latest/download/Revelado.apk'; export const shareApp = w => { if (N && N.shareApp) { N.shareApp(w); return true; } if (navigator.share && w !== 'apk') { navigator.share({ title: 'Revelado', url: APK_URL }).catch(() => { }); return true; } return false; };
export const hasWA = !!(N && N.waAdd); export const waApp = () => N && N.waApp ? N.waApp() : '';
export async function waAdd(blob, emoji) { const r = N.waAdd(await b64(blob), emoji); if (r.startsWith('error:')) throw new Error(r.slice(6)); return JSON.parse(r); }
export const waPacks = () => { try { return JSON.parse(N.waPacks()); } catch (_) { return []; } }; export const waRemove = (id, f) => N.waRemove(id, f);
export const waEnable = (id, name) => call(c => N.waEnable(c, id, name));
export const aiFree = () => { try { N && N.aiFree && N.aiFree(); } catch (_) { } };
export const LAMA = { url: `https://github.com/victortandil/Revelado/releases/download/modelos/lama.onnx`, size: 107782990 };
export const hasModel = () => N ? N.hasModel && N.hasModel('lama') : false; let dlCb = null;
export const getModel = cb => new Promise(r => { dlCb = (k, v) => k === 'pct' ? cb(+v) : (dlCb = null, r(k === 'ok' ? '' : v || 'falló la descarga')); N.getModel('lama', LAMA.url, LAMA.size); }); export const dropModel = () => N && N.dropModel('lama');
export const crashes = () => { try { return N && N.crashes ? JSON.parse(N.crashes()) : []; } catch (_) { return []; } }; export const device = () => { try { return N && N.device ? N.device() : navigator.userAgent; } catch (_) { return navigator.userAgent; } };
export const setBars = (dark, col) => N && N.bars(dark, col); export const exit = () => N && N.exit();

const toB = (cv, t, q) => new Promise((r, x) => cv.toBlob(b => b ? r(b) : x(new Error('codificación')), t, q));
export const FORMATS = { jpg: ['JPG', 'image/jpeg', true, true], png: ['PNG', 'image/png'], webp: ['WebP', 'image/webp', true], pdf: ['PDF', 'application/pdf', true, true], tiff: ['TIFF', 'image/tiff', false, true] }; // nombre, mime, calidad, fondo blanco
export async function encode(cv, fmt, q, page) {
  if (fmt === 'jpg' || fmt === 'webp') return toB(cv, FORMATS[fmt][1], q); if (fmt === 'png') return toB(cv, 'image/png');
  const W = cv.width, H = cv.height;
  if (fmt === 'tiff') {
    const x = cv.getContext('2d'), n = 11, hd = 8 + 2 + n * 12 + 4 + 6 + 16, b = new Uint8Array(hd + W * H * 3), v = new DataView(b.buffer); v.setUint32(0, 0x002a4949, true); v.setUint32(4, 8, true); v.setUint16(8, n, true); let o = 10; const bx = 8 + 2 + n * 12 + 4;
    for (const [t, ty, c, val] of [[256, 4, 1, W], [257, 4, 1, H], [258, 3, 3, bx], [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, hd], [277, 3, 1, 3], [278, 4, 1, H], [279, 4, 1, W * H * 3], [282, 5, 1, bx + 6], [283, 5, 1, bx + 6]]) { v.setUint16(o, t, true); v.setUint16(o + 2, ty, true); v.setUint32(o + 4, c, true); v.setUint32(o + 8, val, true); o += 12; }
    for (let i = 0; i < 3; i++) v.setUint16(bx + i * 2, 8, true); v.setUint32(bx + 6, 300, true); v.setUint32(bx + 10, 1, true);
    let p = hd; for (let y = 0; y < H; y += 256) { const h = Math.min(256, H - y), d = x.getImageData(0, y, W, h).data; for (let i = 0; i < d.length; i += 4) { b[p++] = d[i]; b[p++] = d[i + 1]; b[p++] = d[i + 2]; } } return new Blob([b], { type: 'image/tiff' });
  }
  const jpg = await toB(cv, 'image/jpeg', q); let pw = W * .24, ph = H * .24, x = 0, y = 0, w = pw, h = ph; if (page === 'a4') { [pw, ph] = W > H ? [841.89, 595.28] : [595.28, 841.89]; const k = Math.min((pw - 56) / W, (ph - 56) / H); w = W * k; h = H * k; x = (pw - w) / 2; y = (ph - h) / 2; }
  const f = n => n.toFixed(2), ct = `q ${f(w)} 0 0 ${f(h)} ${f(x)} ${f(y)} cm /I Do Q`, parts = ['%PDF-1.4\n'], off = []; let len = parts[0].length; const add = s => { parts.push(s); len += s.size ?? s.length; }; const obj = (i, s) => { off[i] = len; add(`${i} 0 obj\n${s}`); };
  obj(1, '<</Type/Catalog/Pages 2 0 R>>\nendobj\n'); obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n'); obj(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${f(pw)} ${f(ph)}]/Resources<</XObject<</I 5 0 R>>>>/Contents 4 0 R>>\nendobj\n`); obj(4, `<</Length ${ct.length}>>stream\n${ct}\nendstream\nendobj\n`);
  obj(5, `<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.size}>>stream\n`); add(jpg); add('\nendstream\nendobj\n'); const xr = len; add(`xref\n0 6\n0000000000 65535 f \n${off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
// borrador automático en IndexedDB
const db = () => new Promise((r, x) => { const q = indexedDB.open('revelado', 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onsuccess = () => r(q.result); q.onerror = () => x(q.error); });
export async function kv(op, k, v) { const d = await db(); return new Promise((r, x) => { const t = d.transaction('k', op === 'get' ? 'readonly' : 'readwrite'), s = t.objectStore('k'), q = op === 'get' ? s.get(k) : op === 'del' ? s.delete(k) : s.put(v, k); t.oncomplete = () => { r(q.result); d.close(); }; t.onerror = t.onabort = () => { x(t.error); d.close(); }; }); }
