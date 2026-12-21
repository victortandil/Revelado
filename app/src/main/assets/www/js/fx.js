// Vida: rebote al tocar, chispas, confeti y barras de progreso de colores.
import { UI } from './data.js';
export const emo = (e, s = 34) => `<img class="em" src="e/${UI[e] || e}.webp" width="${s}" height="${s}" alt="" draggable="false">`;
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches; const COL = ['#ff5a6e', '#ffb13d', '#ffe14d', '#4fd66b', '#35c9ff', '#8a6bff', '#ff6bd1'];
export const cfg = { vib: true };
export function burst(x, y, n = 9, r = 46) { if (calm()) return; for (let i = 0; i < n; i++) { const d = document.createElement('i'), a = i / n * 6.283 + Math.random() * .5, q = r * (.6 + Math.random() * .7), z = 5 + Math.random() * 6; d.className = 'spk'; d.style.cssText = `left:${x - z / 2}px;top:${y - z / 2}px;width:${z}px;height:${z}px;background:${COL[(Math.random() * 7) | 0]}`; document.body.append(d); d.animate([{ transform: 'scale(.3)', opacity: 1 }, { transform: `translate(${Math.cos(a) * q}px,${Math.sin(a) * q}px) scale(1.1)`, opacity: 1, offset: .55 }, { transform: `translate(${Math.cos(a) * q * 1.2}px,${Math.sin(a) * q * 1.2 + 16}px) scale(0)`, opacity: 0 }], { duration: 520 + Math.random() * 200, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = () => d.remove(); } }
export function confetti() { if (calm()) return; const W = innerWidth, H = innerHeight; for (let i = 0; i < 70; i++) { const d = document.createElement('i'), x = Math.random() * W, w = 6 + Math.random() * 7; d.className = 'spk'; d.style.cssText = `left:${x}px;top:-20px;width:${w}px;height:${w * (.5 + Math.random())}px;border-radius:2px;background:${COL[i % 7]}`; document.body.append(d); d.animate([{ transform: 'translate(0,0) rotate(0)' }, { transform: `translate(${(Math.random() - .5) * 160}px,${H + 40}px) rotate(${(Math.random() - .5) * 1400}deg)` }], { duration: 1500 + Math.random() * 1500, delay: Math.random() * 350, easing: 'cubic-bezier(.3,.2,.7,1)' }).onfinish = () => d.remove(); } }
export function bindPress() {
  let el = null; const off = ok => { if (!el) return; const b = el; el = null; b.classList.remove('dn'); if (!calm()) { b.classList.remove('bo'); void b.offsetWidth; b.classList.add('bo'); setTimeout(() => b.classList.remove('bo'), 460); } };
  document.addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; el = b; b.classList.add('dn'); if (cfg.vib && navigator.vibrate) try { navigator.vibrate(9); } catch (_) { } }, true);
  document.addEventListener('pointerup', () => off(true), true); document.addEventListener('pointercancel', () => off(false), true);
  document.addEventListener('click', e => { const b = e.target.closest('.ok,.done,.pr,#bexp,#hopen'); if (b && e.clientX) burst(e.clientX, e.clientY, 11, 54); }, true);
}
// barra que avanza según lo que tardó la última vez; termina cuando termina el trabajo de verdad
export function bar(key, guess = 1500) {
  let mem = {}; try { mem = JSON.parse(localStorage.getItem('rvt') || '{}'); } catch (_) { } const est = mem[key] || guess, el = document.createElement('div'), f = document.createElement('div'), t0 = performance.now(); el.className = 'pb'; f.className = 'pf'; f.innerHTML = '<b></b>'; el.append(f);
  requestAnimationFrame(() => requestAnimationFrame(() => { f.style.transition = `transform ${est * 1.15}ms cubic-bezier(.15,.5,.5,1)`; f.style.transform = 'translateX(-8%)'; }));
  return { el, done() { mem[key] = Math.round(performance.now() - t0); try { localStorage.setItem('rvt', JSON.stringify(mem)); } catch (_) { } f.style.transition = 'transform .16s'; f.style.transform = 'none'; } };
}
