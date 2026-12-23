// Plantillas de video: con las fotos o videos que elegís se arma todo solo (cortes al ritmo, transiciones, música, textos y color).
// t: transiciones (índices de TRANS) que se van alternando; b: pulsos por foto; f: filtro; m: ánimo de la música.
export const TRANS = ['Fundido', 'A negro', 'A blanco', 'Entra de la derecha', 'Entra de la izquierda', 'Entra de abajo', 'Entra de arriba', 'Empujar', 'Empujar arriba', 'Barrido', 'Barrido inverso', 'Barrido vertical', 'Diagonal', 'Círculo que abre', 'Círculo que cierra', 'Acercar', 'Alejar', 'Desenfoque', 'Pixelado', 'Giro', 'Persianas', 'Persianas verticales', 'Damero', 'Corazón', 'Destello', 'Falla', 'Onda', 'Puertas', 'Remolino', 'Zoom veloz', 'Cubo', 'Luz cálida'];
// efectos de momento (capa ⚡): [nombre, duración en s, emoji]
export const MOM = [['Flash blanco', .35, '⚪'], ['Flash de color', .4, '🌈'], ['Distorsión', .6, '📺'], ['Separar colores', .5, '🔴'], ['Sacudida', .5, '💥'], ['Golpe de zoom', .45, '🔍'], ['Zoom lento', 2.5, '🎥'], ['Desenfoque rápido', .5, '💨'], ['Ondas', 1, '🌊'], ['Estroboscopio', .8, '💡'], ['Rebote', .8, '🏀'], ['Bamboleo', .8, '🌀'], ['Latido', 2, '💓'], ['Video viejo', 2, '📼'], ['Negativo', .3, '🔄'], ['Blanco y negro', .8, '⚫'], ['Espejos', .6, '🪞'], ['Remolino', .8, '🌪️']];
// mo: efectos en cada corte; bt: efecto en cada pulso; cont: efecto que dura toda cada foto (movimiento); mf: fuerza
export const TPL = [
  { id: 'recuerdos', mo: [15, 7], cont: 6, mf: .6, em: '🕰️', n: 'Recuerdos', d: 'Suave y nostálgico', m: 'Suave', b: 4, t: [0, 31, 0, 17], f: 'Mate', title: 'Recuerdos', st: 'elegante', ai: 'fade', end: 'Gracias por tanto', fmt: '9:16', tr: .9 },
  { id: 'ritmo', mo: [0, 2, 5, 4, 3], bt: 5, mf: .9, em: '⚡', n: 'Ritmo rápido', d: 'Cortes al pulso, destellos', m: 'Movida', b: 1, t: [24, 25, 29, 18, 7], f: 'Vívido', title: 'VAMOS', st: 'redes', ai: 'pop', lp: 'pulse', fmt: '9:16', tr: .25 },
  { id: 'viaje', mo: [5, 0], cont: 6, mf: .7, em: '✈️', n: 'Viaje', d: 'Deslizados y títulos', m: 'Alegre', b: 2, t: [7, 3, 8, 4, 12], f: 'Caribe', title: 'Mi viaje', st: 'cartel', ai: 'up', end: 'Hasta la próxima', fmt: '9:16', tr: .5 },
  { id: 'cumple', mo: [1, 10, 0], bt: 10, mf: .8, em: '🎂', n: 'Cumpleaños', d: 'Corazones, zoom y festejo', m: 'Cumpleaños', b: 2, t: [23, 15, 13, 24], f: 'Radiante', title: '¡Feliz cumpleaños!', st: 'degradado', ai: 'pop', lp: 'swing', fmt: '9:16', tr: .6 },
  { id: 'amor', mo: [0, 12], cont: 6, mf: .55, em: '💕', n: 'Amor', d: 'Corazones y fundidos', m: 'Suave', b: 4, t: [23, 0, 13], f: 'Primavera', title: 'Te quiero', st: 'firma', ai: 'zoom', lp: 'pulse', fmt: '9:16', tr: .8 },
  { id: 'antes', mo: [0], mf: .8, em: '🔁', n: 'Antes y después', d: 'Dos fotos con barrido', m: 'Movida', b: 4, t: [9], f: '', title: '', labels: ['ANTES', 'DESPUÉS'], st: 'resaltado', ai: 'pop', fmt: '9:16', tr: 1, min: 2, max: 2 },
  { id: 'cine', mo: [7], cont: 6, mf: .5, em: '🎬', n: 'Cine', d: 'Lento, a negro, títulos', m: 'Emotiva', b: 4, t: [1, 0, 17], f: 'Taquilla', title: 'Una historia', st: 'elegante', ai: 'fade', end: 'Fin', fmt: '16:9', tr: 1.1 },
  { id: 'finde', mo: [4, 2, 11], bt: 5, mf: .85, em: '🎉', n: 'Fin de semana', d: 'Empujes y giros', m: 'Movida', b: 2, t: [8, 19, 7, 27], f: 'Verano', title: 'FINDE', st: 'historieta', ai: 'drop', lp: 'shake', fmt: '9:16', tr: .4 },
  { id: 'bebe', mo: [8], cont: 6, mf: .45, em: '🍼', n: 'Bebé', d: 'Pastel y círculos', m: 'Infantil', b: 4, t: [13, 0, 14], f: 'Blanco puro', title: 'Bienvenido al mundo', st: 'rosa', ai: 'pop', lp: 'float', fmt: '9:16', tr: .8 },
  { id: 'mascota', mo: [10, 4], bt: 10, mf: .8, em: '🐶', n: 'Mascota', d: 'Divertido, rebotes', m: 'Infantil', b: 2, t: [15, 26, 22, 4], f: 'Claro', title: 'Mi mejor amigo', st: 'amarillo', ai: 'pop', lp: 'swing', fmt: '9:16', tr: .5 },
  { id: 'presenta', cont: 6, mf: .35, em: '📊', n: 'Presentación', d: 'Limpia y prolija', m: 'Relajada', b: 4, t: [9, 11, 0], f: 'Nítido', title: 'Presentación', st: 'caja', ai: 'right', fmt: '16:9', tr: .6 },
  { id: 'retro', mo: [2, 3, 14], bt: 2, cont: 13, mf: .8, em: '📼', n: 'Retro', d: 'Fallas, pixelado y grano', m: 'Movida', b: 2, t: [25, 18, 20, 24], f: 'Instantánea', grain: .35, title: 'RETRO', st: 'neon', ai: 'type', lp: 'glow', fmt: '9:16', tr: .45 },
  { id: 'naturaleza', mo: [8, 7], cont: 6, mf: .6, em: '🌿', n: 'Naturaleza', d: 'Ondas y desenfoques', m: 'Relajada', b: 4, t: [26, 17, 0, 28], f: 'Bosque', title: 'Naturaleza', st: 'sombra', ai: 'up', fmt: '9:16', tr: 1 },
  { id: 'operativo', mo: [4, 0, 2, 5], bt: 5, mf: .9, em: '🚓', n: 'Operativo', d: 'Acción: sacudidas, flashes y zoom', m: 'Acción', b: 2, t: [24, 7, 15, 25, 1], f: 'Nítido', title: 'OPERATIVO', st: 'resaltado', ai: 'drop', lp: '', end: 'Misión cumplida', fmt: '9:16', tr: .3 },
  { id: 'rock', mo: [2, 4, 3, 9], bt: 5, mf: .85, em: '🎸', n: 'Rock', d: 'Cortes duros y distorsión', m: 'Rock', b: 2, t: [1, 25, 18, 7], f: 'Vívido', title: 'ROCK', st: 'neon', ai: 'pop', lp: 'shake', fmt: '9:16', tr: .3 },
  { id: 'epico', mo: [5, 7], cont: 6, mf: .7, em: '🏆', n: 'Épico', d: 'Lento, grandioso, con zoom', m: 'Épica', b: 4, t: [1, 17, 0, 24], f: 'Taquilla', title: 'LEYENDA', st: 'elegante', ai: 'zoom', end: 'Continuará…', fmt: '16:9', tr: .9 },
  { id: 'cuadrado', mo: [5, 0], mf: .7, em: '⬛', n: 'Publicación cuadrada', d: 'Para el muro, 1:1', m: 'Alegre', b: 2, t: [22, 21, 20], f: 'Fresco', title: '', st: 'clasico', fmt: '1:1', tr: .5 },
];
// pulso de la canción: energía cada 10 ms y autocorrelación entre 60 y 180 pulsos por minuto
export function beatOf(buf) {
  const x = buf.getChannelData(0), sr = buf.sampleRate, hop = Math.round(sr / 100), n = Math.min(Math.floor(x.length / hop), 100 * 60), e = new Float32Array(n), on = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < hop; j++) { const v = x[i * hop + j]; s += v * v; } e[i] = Math.sqrt(s / hop); if (i) on[i] = Math.max(0, e[i] - e[i - 1]); }
  let best = 50, bv = -1; for (let L = 33; L <= 100; L++) { let s = 0; for (let i = L; i < n; i++) s += on[i] * on[i - L]; s /= (n - L); if (s > bv) { bv = s; best = L; } }
  let off = 0, ov = -1; for (let o = 0; o < best; o++) { let s = 0; for (let i = o; i < n; i += best) s += on[i]; if (s > ov) { ov = s; off = o; } }
  return { beat: best / 100, off: off / 100 };
}
