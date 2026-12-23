// Plantillas de video: con las fotos o videos que elegís se arma todo solo (cortes al ritmo, transiciones, música, textos y color).
// t: transiciones (índices de TRANS) que se van alternando; b: pulsos por foto; f: filtro; m: ánimo de la música.
export const TRANS = ['Fundido', 'A negro', 'A blanco', 'Entra de la derecha', 'Entra de la izquierda', 'Entra de abajo', 'Entra de arriba', 'Empujar', 'Empujar arriba', 'Barrido', 'Barrido inverso', 'Barrido vertical', 'Diagonal', 'Círculo que abre', 'Círculo que cierra', 'Acercar', 'Alejar', 'Desenfoque', 'Pixelado', 'Giro', 'Persianas', 'Persianas verticales', 'Damero', 'Corazón', 'Destello', 'Falla', 'Onda', 'Puertas', 'Remolino', 'Zoom veloz', 'Cubo', 'Luz cálida'];
export const TPL = [
  { id: 'recuerdos', em: '🕰️', n: 'Recuerdos', d: 'Suave y nostálgico', m: 'Suave', b: 4, t: [0, 31, 0, 17], f: 'Mate', title: 'Recuerdos', st: 'elegante', ai: 'fade', end: 'Gracias por tanto', fmt: '9:16', tr: .9 },
  { id: 'ritmo', em: '⚡', n: 'Ritmo rápido', d: 'Cortes al pulso, destellos', m: 'Movida', b: 1, t: [24, 25, 29, 18, 7], f: 'Vívido', title: 'VAMOS', st: 'redes', ai: 'pop', lp: 'pulse', fmt: '9:16', tr: .25 },
  { id: 'viaje', em: '✈️', n: 'Viaje', d: 'Deslizados y títulos', m: 'Alegre', b: 2, t: [7, 3, 8, 4, 12], f: 'Caribe', title: 'Mi viaje', st: 'cartel', ai: 'up', end: 'Hasta la próxima', fmt: '9:16', tr: .5 },
  { id: 'cumple', em: '🎂', n: 'Cumpleaños', d: 'Corazones, zoom y festejo', m: 'Alegre', b: 2, t: [23, 15, 13, 24], f: 'Radiante', title: '¡Feliz cumpleaños!', st: 'degradado', ai: 'pop', lp: 'swing', fmt: '9:16', tr: .6 },
  { id: 'amor', em: '💕', n: 'Amor', d: 'Corazones y fundidos', m: 'Suave', b: 4, t: [23, 0, 13], f: 'Primavera', title: 'Te quiero', st: 'firma', ai: 'zoom', lp: 'pulse', fmt: '9:16', tr: .8 },
  { id: 'antes', em: '🔁', n: 'Antes y después', d: 'Dos fotos con barrido', m: 'Movida', b: 4, t: [9], f: '', title: '', labels: ['ANTES', 'DESPUÉS'], st: 'resaltado', ai: 'pop', fmt: '9:16', tr: 1, min: 2, max: 2 },
  { id: 'cine', em: '🎬', n: 'Cine', d: 'Lento, a negro, títulos', m: 'Emotiva', b: 4, t: [1, 0, 17], f: 'Taquilla', title: 'Una historia', st: 'elegante', ai: 'fade', end: 'Fin', fmt: '16:9', tr: 1.1 },
  { id: 'finde', em: '🎉', n: 'Fin de semana', d: 'Empujes y giros', m: 'Movida', b: 2, t: [8, 19, 7, 27], f: 'Verano', title: 'FINDE', st: 'historieta', ai: 'drop', lp: 'shake', fmt: '9:16', tr: .4 },
  { id: 'bebe', em: '🍼', n: 'Bebé', d: 'Pastel y círculos', m: 'Tranquila', b: 4, t: [13, 0, 14], f: 'Blanco puro', title: 'Bienvenido al mundo', st: 'rosa', ai: 'pop', lp: 'float', fmt: '9:16', tr: .8 },
  { id: 'mascota', em: '🐶', n: 'Mascota', d: 'Divertido, rebotes', m: 'Alegre', b: 2, t: [15, 26, 22, 4], f: 'Claro', title: 'Mi mejor amigo', st: 'amarillo', ai: 'pop', lp: 'swing', fmt: '9:16', tr: .5 },
  { id: 'presenta', em: '📊', n: 'Presentación', d: 'Limpia y prolija', m: 'Relajada', b: 4, t: [9, 11, 0], f: 'Nítido', title: 'Presentación', st: 'caja', ai: 'right', fmt: '16:9', tr: .6 },
  { id: 'retro', em: '📼', n: 'Retro', d: 'Fallas, pixelado y grano', m: 'Movida', b: 2, t: [25, 18, 20, 24], f: 'Instantánea', grain: .35, title: 'RETRO', st: 'neon', ai: 'type', lp: 'glow', fmt: '9:16', tr: .45 },
  { id: 'naturaleza', em: '🌿', n: 'Naturaleza', d: 'Ondas y desenfoques', m: 'Relajada', b: 4, t: [26, 17, 0, 28], f: 'Bosque', title: 'Naturaleza', st: 'sombra', ai: 'up', fmt: '9:16', tr: 1 },
  { id: 'cuadrado', em: '⬛', n: 'Publicación cuadrada', d: 'Para el muro, 1:1', m: 'Alegre', b: 2, t: [22, 21, 20], f: 'Fresco', title: '', st: 'clasico', fmt: '1:1', tr: .5 },
];
// pulso de la canción: energía cada 10 ms y autocorrelación entre 60 y 180 pulsos por minuto
export function beatOf(buf) {
  const x = buf.getChannelData(0), sr = buf.sampleRate, hop = Math.round(sr / 100), n = Math.min(Math.floor(x.length / hop), 100 * 60), e = new Float32Array(n), on = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < hop; j++) { const v = x[i * hop + j]; s += v * v; } e[i] = Math.sqrt(s / hop); if (i) on[i] = Math.max(0, e[i] - e[i - 1]); }
  let best = 50, bv = -1; for (let L = 33; L <= 100; L++) { let s = 0; for (let i = L; i < n; i++) s += on[i] * on[i - L]; s /= (n - L); if (s > bv) { bv = s; best = L; } }
  let off = 0, ov = -1; for (let o = 0; o < best; o++) { let s = 0; for (let i = o; i < n; i += best) s += on[i]; if (s > ov) { ov = s; off = o; } }
  return { beat: best / 100, off: off / 100 };
}
