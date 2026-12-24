// Efectos de voz: robot, eco, ardilla, grave, radio. Todo por código sobre el sonido ya decodificado.
export const VFX = [['Normal', ''], ['Robot', 'robot'], ['Eco', 'eco'], ['Ardilla', 'ardilla'], ['Grave', 'grave'], ['Radio', 'radio'], ['Cueva', 'cueva']];

function pitch(x, sr, ratio) { // cambia el tono sin cambiar la duración: dos lecturas con retardo que se cruzan
  const W = Math.round(sr * .045), y = new Float32Array(x.length), step = (1 - ratio) / W; let ph = 0;
  const at = p => { const i = Math.floor(p), f = p - i; return i < 0 || i + 1 >= x.length ? 0 : x[i] * (1 - f) + x[i + 1] * f; };
  for (let n = 0; n < x.length; n++) { const p2 = (ph + .5) % 1, g1 = 1 - Math.abs(2 * ph - 1), g2 = 1 - Math.abs(2 * p2 - 1); y[n] = at(n - ph * W) * g1 + at(n - p2 * W) * g2; ph += step; ph -= Math.floor(ph); }
  return y;
}
function biquad(x, sr, type, f0, q) { // filtro de 2 polos (fórmulas de Robert Bristow-Johnson)
  const w = 2 * Math.PI * f0 / sr, a = Math.sin(w) / (2 * q), c = Math.cos(w); let b0, b1, b2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; } else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  const a0 = 1 + a, a1 = -2 * c, a2 = 1 - a, y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let n = 0; n < x.length; n++) { const v = (b0 * x[n] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[n]; y2 = y1; y1 = v; y[n] = v; } return y;
}
function delay(x, sr, sec, fb, mix) { const D = Math.round(sr * sec), y = Float32Array.from(x), b = new Float32Array(x.length); for (let n = 0; n < x.length; n++) { const v = x[n] + (n >= D ? b[n - D] * fb : 0); b[n] = v; y[n] = x[n] * (1 - mix * .5) + (n >= D ? b[n - D] : 0) * mix; } return y; }

export function voiceFx(x, sr, kind) {
  if (!kind) return x; let y;
  if (kind === 'robot') { y = new Float32Array(x.length); for (let n = 0; n < x.length; n++) y[n] = x[n] * (.55 + .45 * Math.sin(2 * Math.PI * 70 * n / sr)); y = delay(y, sr, .012, .55, .6); }
  else if (kind === 'eco') y = delay(x, sr, .28, .45, .55);
  else if (kind === 'cueva') { y = x; for (const [d, f] of [[.037, .5], [.053, .45], [.079, .4], [.113, .35]]) y = delay(y, sr, d, f, .35); }
  else if (kind === 'ardilla') y = pitch(x, sr, 1.6);
  else if (kind === 'grave') y = pitch(x, sr, .72);
  else if (kind === 'radio') { y = biquad(biquad(x, sr, 'hp', 380, .8), sr, 'lp', 3200, .8); for (let n = 0; n < y.length; n++) y[n] = Math.tanh(y[n] * 3.2) * .55 + (Math.random() - .5) * .006; }
  else return x;
  let pk = 0; for (const v of y) pk = Math.max(pk, Math.abs(v)); if (pk > .98) for (let n = 0; n < y.length; n++) y[n] *= .98 / pk; return y;
}
