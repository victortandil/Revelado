// Herramientas con internet: Cloudflare Workers AI (FLUX.2, con la cuenta del usuario) y AI Horde (anónimo, gratis, por turnos)
import { net, version } from './native.js';

const HORDE = 'https://aihorde.net/api/v2/', HKEY = '0000000000', AGENT = `Revelado:${version}:github.com/victortandil`;
export const CF_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const CF_URL = `https://api.cloudflare.com/client/v4/accounts/{CUENTA}/ai/run/${CF_MODEL}`;

const wait = ms => new Promise(r => setTimeout(r, ms));
const b64of = b => new Promise((r, x) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.onerror = x; f.readAsDataURL(b); });
const fromB64 = (s, type) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); };
async function json(r) { const t = await r.blob.text(); try { return JSON.parse(t); } catch (_) { return { message: t.slice(0, 200) }; } }
const why = (r, j) => { const m = j && (j.message || (j.errors && j.errors[0] && j.errors[0].message)); if (r.status === 401 || r.status === 403) return 'La cuenta o el token no son válidos' + (m ? ` (${m})` : ''); if (r.status === 429) return 'Se agotó el uso gratis por ahora; probá más tarde'; return m || `El servidor respondió ${r.status}`; };

// píxeles RGBA → imagen; ajusta a w×h si hace falta. alpha: máscara opcional (1 byte por píxel, 255 = rellenar → transparente)
export async function toBlob(px, pw, ph, { w = pw, h = ph, type = 'image/webp', q = .92, alpha = null } = {}) {
  const c = document.createElement('canvas'); c.width = pw; c.height = ph; const g = c.getContext('2d'), d = new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, pw * ph * 4).slice(), pw, ph);
  if (alpha) for (let i = 0; i < pw * ph; i++) d.data[i * 4 + 3] = 255 - alpha[i];
  g.putImageData(d, 0, 0); let o = c; if (w !== pw || h !== ph) { o = document.createElement('canvas'); o.width = w; o.height = h; const k = o.getContext('2d'); k.imageSmoothingQuality = 'high'; k.drawImage(c, 0, 0, w, h); }
  return new Promise((r, x) => o.toBlob(b => b ? r(b) : x(new Error('no se pudo preparar la imagen')), type, q));
}
// imagen → RGBA de w×h (si se pide) para la textura del resultado
export async function toPx(blob, w, h) { const bm = await createImageBitmap(blob); w = w || bm.width; h = h || bm.height; const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bm, 0, 0, w, h); bm.close && bm.close(); return { px: new Uint8Array(g.getImageData(0, 0, w, h).data.buffer), w, h }; }
// lados redondeados al múltiplo m, con el lado mayor ≤ max
export const dims = (w, h, max, m = 64, min = 256) => { const k = Math.min(max / Math.max(w, h), 4), f = v => Math.max(min, Math.round(v * k / m) * m); return [f(w), f(h)]; };

// ---------- AI Horde ----------
let models = null;
export async function hordeModel(re) { // el modelo con más trabajadores conectados que cumpla re
  if (!models) { const r = await net('GET', HORDE + 'status/models?type=image', { headers: { 'Client-Agent': AGENT } }); if (r.status !== 200) throw new Error(why(r, await json(r))); models = await json(r); }
  const L = (Array.isArray(models) ? models : []).filter(m => re.test(m.name) && m.count > 0).sort((a, b) => b.count - a.count); return L.length ? L[0].name : null;
}
// job: { prompt, src(Blob webp), w, h, proc, denoise, steps, post, model }  · onWait(texto) · signal.aborted corta
export async function horde(job, onWait = () => { }, signal = {}) {
  const H = { apikey: HKEY, 'Client-Agent': AGENT, 'Content-Type': 'application/json' };
  const body = { prompt: job.prompt || 'high quality photo', params: { sampler_name: 'k_euler_a', karras: true, cfg_scale: job.cfg ?? 7, steps: job.steps ?? 20, width: job.w, height: job.h, n: 1, denoising_strength: job.denoise ?? .75, ...(job.post ? { post_processing: job.post, facefixer_strength: job.ff ?? .75 } : {}) }, source_image: await b64of(job.src), source_processing: job.proc || 'img2img', r2: false, nsfw: false, censor_nsfw: false, trusted_workers: false, slow_workers: true, ...(job.model ? { models: [job.model] } : {}) };
  onWait('Enviando la foto…'); const r = await net('POST', HORDE + 'generate/async', { headers: H, body: JSON.stringify(body) }), j = await json(r); if (r.status !== 202 && r.status !== 200 || !j.id) throw new Error(why(r, j));
  const id = j.id, t0 = Date.now(); let st = null;
  try {
    for (; ;) {
      if (signal.aborted) throw new Error('cancelado'); if (Date.now() - t0 > 15 * 60e3) throw new Error('Horde tardó más de 15 minutos; probá más tarde');
      await wait(st ? 5000 : 2500); const c = await net('GET', HORDE + 'generate/check/' + id, { headers: { 'Client-Agent': AGENT } }); st = await json(c); if (c.status !== 200) throw new Error(why(c, st));
      if (st.faulted) throw new Error('Horde no pudo procesarla; probá de nuevo'); if (st.is_possible === false) throw new Error('Ahora no hay voluntarios que puedan hacer este trabajo'); if (st.done) break;
      onWait(st.processing ? 'Un voluntario la está procesando…' : st.queue_position > 0 ? `En la fila: lugar ${st.queue_position}, unos ${Math.max(1, Math.round(st.wait_time || 0))} s` : 'Esperando un voluntario…');
    }
  } catch (e) { net('DELETE', HORDE + 'generate/status/' + id, { headers: { 'Client-Agent': AGENT } }).catch(() => { }); throw e; }
  onWait('Bajando el resultado…'); const s = await net('GET', HORDE + 'generate/status/' + id, { headers: { 'Client-Agent': AGENT } }), sj = await json(s), g = sj.generations && sj.generations[0];
  if (!g || !g.img) throw new Error(why(s, sj) || 'Horde no devolvió la imagen'); if (g.censored) throw new Error('El filtro de los voluntarios bloqueó la imagen');
  if (/^https?:/.test(g.img)) { const d = await net('GET', g.img); if (d.status !== 200) throw new Error('No se pudo bajar el resultado'); return d.blob; }
  return fromB64(g.img, 'image/webp');
}

// ---------- Cloudflare FLUX.2 ----------
// imgs: hasta 4 Blob (se achican a < 512 px, como pide el modelo) · w, h múltiplos de 16 entre 256 y 1920
export async function flux({ prompt, imgs = [], w, h, seed }) {
  const fd = new FormData(); fd.append('prompt', prompt); fd.append('width', String(w)); fd.append('height', String(h)); if (seed != null) fd.append('seed', String(seed));
  for (let i = 0; i < Math.min(4, imgs.length); i++) fd.append('input_image_' + i, await small(imgs[i], 511), `img${i}.jpg`);
  const pack = new Response(fd), ct = pack.headers.get('content-type'), body = await pack.blob();
  const r = await net('POST', CF_URL, { headers: { 'Content-Type': ct }, body }), j = await json(r); if (r.status !== 200) throw new Error(why(r, j));
  const img = (j.result && (j.result.image || j.result)) || j.image; if (typeof img !== 'string' || img.length < 100) throw new Error(why(r, j) || 'Cloudflare no devolvió la imagen');
  return fromB64(img, 'image/png');
}
async function small(b, max) { const bm = await createImageBitmap(b), k = Math.min(1, max / Math.max(bm.width, bm.height)), c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bm, 0, 0, c.width, c.height); return new Promise(r => c.toBlob(r, 'image/jpeg', .93)); }

// pedidos armados en inglés (el modelo entiende mejor), el texto del usuario va tal cual
export const TRYON = {
  prenda: 'Dress the person from image 1 in the garment shown in image 2. Keep the face, identity, hair, skin tone, body shape, pose, hands and background of image 1 exactly the same. Reproduce the garment from image 2 faithfully: same color, fabric, pattern, print, buttons and cut, fitted naturally to the body with realistic folds, shadows and lighting matching image 1. Photorealistic.',
  persona: 'Replace the clothes of the person in image 1 with the outfit worn by the person in image 2. Keep the face, identity, hair, skin tone, body shape, pose, hands and background of image 1 exactly the same. Copy only the clothing from image 2 faithfully (color, fabric, pattern, cut), adapted to the body and pose of image 1 with realistic folds, shadows and lighting. Photorealistic.',
};
export const EDIT_PRE = 'Edit image 1 as requested, keeping everything else (people, faces, composition, colors and details) the same. Request: ';
export const FILL_PRE = 'Image 1 has an area painted solid magenta. Replace only the magenta area with: ';
export const FILL_POST = '. Blend it seamlessly with the surrounding lighting, perspective, grain and texture. Keep everything outside the magenta area exactly the same. No magenta may remain.';
