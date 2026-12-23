const f = (name, p) => ({ name, p });
const c = (...a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
export const FILTERS = [
  ['Natural', [
    f('Claro', { exp: .1, sha: .25, vib: .18, con: .06 }), f('Nítido', { con: .16, cla: .28, tex: .2, vib: .12 }), f('Suave', { con: -.14, sha: .2, hil: -.2, sat: -.06, fad: .1 }),
    f('Fresco', { tem: -.12, vib: .3, exp: .06, sha: .15 }), f('Cálido', { tem: .22, vib: .15, con: .06 }), f('Vívido', { vib: .55, con: .14, cla: .15 }), f('Mate', { fad: .45, con: .04, sat: -.12 }), f('Bosque', { vib: .2, con: .1, tem: -.04, hsl: [[0, 0, 0], [0, 0, 0], [.25, -.1, 0], [.12, -.05, -.12], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] }),
  ]],
  ['Luminosos', [
    f('Radiante', { exp: .2, sha: .35, hil: -.25, vib: .22 }), f('Mañana', { exp: .18, bri: .12, tem: .16, sha: .3, hil: -.2, hi: [.04, .02, -.03] }), f('Ventana', { bri: .3, sha: .25, whi: .32, vib: .08 }), f('Clave alta', { exp: .28, bri: .28, con: -.04, sat: -.14, whi: .2 }),
    f('Blanco puro', { exp: .16, bri: .15, whi: .35, sha: .3, sat: -.05 }), f('Verano', { exp: .2, bri: .1, vib: .42, tem: .1, con: .06, sha: .25 }), f('Nórdico', { bri: .34, tem: -.08, sat: -.2, fad: .05, sha: .15, whi: .35 }), f('Cristalino', { exp: .16, cla: .22, sha: .4, vib: .25, whi: .2, hil: -.15 }),
    f('Primavera', { bri: .32, vib: .38, tin: .05, sha: .2, whi: .25 }), f('Caribe', { exp: .18, bri: .1, tem: -.09, vib: .42, sha: .3 }), f('Miel', { bri: .26, tem: .24, sha: .2, whi: .25, hi: [.05, .02, -.05], vib: .1 }), f('Vainilla', { bri: .32, tem: .13, fad: .07, sat: -.1, sha: .15, whi: .35 }),
    f('Nube', { bri: .42, con: -.06, sat: -.1, tin: .05, tex: -.2, whi: .35 }), f('Rescate', { sha: .55, bri: .36, whi: .12, vib: .1, den: .1 }), f('A contraluz', { sha: .5, exp: .1, bri: .2, hil: -.2, cla: .16, vib: .12 }), f('Gris claro', { mono: [.35, .55, .1], bri: .34, sha: .2, whi: .35 }),
  ]],
  ['Retrato', [
    f('Piel', { sha: .22, exp: .06, tem: .07, hil: -.15, tex: -.22, hsl: [[0, -.08, .05], [0, -.05, .14], [0, -.1, .04], [0, -.15, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] }), f('Porcelana', { exp: .12, con: -.08, sat: -.18, sha: .25, tex: -.3, tem: -.05 }), f('Dorado', { tem: .25, sha: .2, vib: .12, sh: [.03, .0, -.03], hi: [.05, .02, -.05] }),
    f('Durazno', { tem: .12, tin: .12, fad: .22, con: -.04, hi: [.05, .0, -.01] }), f('Estudio', { con: .2, cla: .14, vig: -.35, sat: -.08 }), f('Aire', { exp: .16, hil: -.3, sha: .3, sat: -.12, fad: .15, hi: [.0, .015, .04] }),
  ]],
  ['Cine', [
    f('Taquilla', { con: .16, sh: [-.07, .01, .08], hi: [.07, .015, -.07], vib: .1 }), f('Neo', { con: .2, sh: [-.03, .0, .12], hi: [.08, -.03, .07], vib: .25 }), f('Desierto', { tem: .24, con: .14, sh: [.02, .0, -.02], hi: [.07, .04, -.06], sat: -.1 }), f('Verdoso', { sh: [-.05, .04, -.01], hi: [.02, .035, -.03], con: .14, sat: -.15 }),
    f('Sin lejía', { sat: -.45, con: .34, cla: .2, gra: .15 }), f('Drama', { con: .28, cla: .45, sat: -.2, vig: -.4, bla: -.15 }), f('Niebla', { con: -.2, sat: -.3, fad: .3, sh: [-.02, .01, .04], hi: [0, .01, .02] }), f('Medianoche', { exp: -.22, tem: -.25, con: .18, sh: [-.03, .0, .09], sat: -.15, vig: -.35 }),
  ]],
  ['Película', [
    f('Rollo 200', { curve: c(0, .05, .25, .22, .7, .76, 1, .97), tem: .1, hi: [.03, .015, -.03], sh: [0, .01, .015], gra: .18 }), f('Rollo 400', { curve: c(0, .06, .3, .28, .7, .74, 1, .95), sat: -.08, sh: [-.01, .025, .01], hi: [.03, .01, -.01], gra: .26 }), f('Rollo 800', { curve: c(0, .08, .3, .27, .75, .78, 1, .94), sh: [-.02, .02, .045], hi: [.04, .01, -.02], gra: .42 }),
    f('Diapositiva', { con: .24, vib: .35, bla: -.18, sh: [0, -.01, .02], gra: .08 }), f('Instantánea', { fad: .4, tem: .12, sat: -.12, sh: [.02, .03, .05], hi: [.04, .03, -.04], vig: -.22, gra: .15 }), f('Vencida', { fad: .5, tin: .22, tem: .08, con: -.06, sh: [.05, -.01, .06], hi: [.05, .02, -.05], gra: .35 }), f('Cruzado', { curves: { rgb: c(0, 0, 1, 1), r: c(0, 0, .25, .17, .75, .85, 1, 1), g: c(0, 0, .3, .28, .7, .78, 1, 1), b: c(0, .16, .5, .5, 1, .84) }, con: .1 }), f('Album 70', { fad: .35, tem: .3, sat: -.2, sh: [.04, .01, -.02], hi: [.06, .04, -.06], gra: .22, vig: -.2 }),
  ]],
  ['Blanco y negro', [
    f('Neutro', { mono: [.3, .59, .11] }), f('Contraste', { mono: [.35, .5, .15], con: .4, cla: .2 }), f('Filtro rojo', { mono: [.85, .2, -.05], con: .16 }), f('Filtro verde', { mono: [.12, .8, .08], con: .08 }), f('Noir', { mono: [.4, .5, .1], con: .5, vig: -.5, gra: .3, exp: -.06 }), f('Plata', { mono: [.33, .5, .17], cla: .35, fad: .12, hi: [.012, .012, .016] }),
    f('Sepia', { mono: [.35, .55, .1], sh: [.05, .01, -.05], hi: [.06, .025, -.05], fad: .1 }), f('Selenio', { mono: [.3, .55, .15], sh: [.025, -.005, .035], hi: [.01, 0, .012], con: .18 }), f('Cianotipia', { mono: [.3, .5, .2], sh: [-.09, 0, .16], hi: [-.05, .01, .05], con: .1 }),
  ]],
  ['Color', [
    f('Atardecer', { tem: .32, tin: .14, vib: .3, sh: [.06, -.02, .05], hi: [.08, .02, -.06] }), f('Lavanda', { tin: .2, tem: -.14, fad: .22, sh: [.03, 0, .08], hi: [.03, 0, .05] }), f('Menta', { tem: -.08, tin: -.12, fad: .2, sh: [-.03, .03, .03], hi: [0, .03, .01] }), f('Océano', { tem: -.3, vib: .3, sh: [-.05, .015, .08], con: .08 }), f('Otoño', { tem: .16, vib: .15, hsl: [[0, .1, 0], [-.1, .2, 0], [-.45, .2, 0], [-.62, .05, 0], [-.1, -.3, 0], [0, -.2, 0], [0, 0, 0], [0, 0, 0]] }),
    f('Neón', { con: .24, vib: .7, sh: [.05, -.04, .12], hi: [.02, -.02, .08] }), f('Pastel', { exp: .14, con: -.22, sat: -.1, vib: .15, fad: .34 }), f('Algodón', { tin: .16, exp: .1, fad: .28, sh: [.04, .02, .07], hi: [.05, .0, .03] }), f('Tierra', { tem: .16, sat: -.28, con: .12, sh: [.03, .01, -.03], hi: [.03, .02, -.02] }), f('Acero', { tem: -.2, sat: -.4, con: .24, cla: .25 }),
  ]],
].map(([name, items]) => ({ name, items }));

export const ARTS = [
  ['lapiz', 'Lápiz', 'Trazo', .45, 'Color', 0], ['tinta', 'Tinta', 'Grosor', .3, 'Negros', .35], ['oleo', 'Óleo', 'Pincelada', .5, 'Relieve', .5], ['acuarela', 'Acuarela', 'Mancha', .5, 'Papel', .6], ['comic', 'Historieta', 'Línea', .4, 'Tonos', .3], ['semitono', 'Trama', 'Punto', .5, 'Color', 1],
  ['duotono', 'Duotono', 'Contraste', .5, null, 0], ['posterizar', 'Afiche', 'Reducción', .6, 'Limpieza', .5], ['neon', 'Neón', 'Grosor', .3, 'Fondo', .7], ['cristal', 'Vitral', 'Tamaño', .45, 'Bordes', .6], ['glitch', 'Interferencia', 'Fuerza', .5, 'Bandas', .4], ['vhs', 'Videocinta', 'Desgaste', .5, 'Líneas', .5],
  ['termica', 'Térmica', 'Suavidad', .3, 'Contraste', .5], ['infrarrojo', 'Infrarrojo', 'Contraste', .4, 'Tinte', .5], ['relieve', 'Relieve', 'Altura', .3, 'Color', 0],
  ['tele', 'Tele vieja', 'Curva', .5, 'Rayas', .7], ['antigua', 'Foto antigua', 'Desgaste', .5, 'Grano', .5], ['instantanea', 'Foto instantánea', 'Marco', .6, 'Tono', .6], ['cinemudo', 'Cine mudo', 'Rayones', .5, 'Parpadeo', .5],
  ['animado', 'Dibujo animado', 'Trazo', .4, 'Tonos', .4], ['cel', 'Anime plano', 'Trazo', .4, 'Estilo', .8], ['colores', 'Lápices de colores', 'Trazo', .4, 'Color', .5], ['carbon', 'Carbonilla', 'Trazo', .4, 'Difuminado', .4], ['tiza', 'Tiza en pizarrón', 'Trazo', .3, 'Relleno', .5],
  ['puntos', 'Puntillismo', 'Tamaño', .4, 'Color', .5], ['mosaico', 'Mosaico', 'Tamaño', .4, 'Juntas', .5], ['pixelart', 'Pixel art', 'Tamaño', .5, 'Colores', .5], ['pop', 'Arte pop', 'Puntos', .5, 'Paleta', .1], ['grabado', 'Grabado', 'Líneas', .5, 'Tinta', 0],
  ['plano', 'Plano técnico', 'Trazo', .3, 'Grilla', .6], ['crayon', 'Crayón', 'Cobertura', .4, 'Contorno', .5], ['kraft', 'Papel madera', 'Trazo', .4, 'Luces', .6], ['puntocruz', 'Punto cruz', 'Tamaño', .5, 'Colores', .5], ['sumie', 'Tinta oriental', 'Trazo', .4, 'Contorno', .6],
].map(([id, name, an, a, cn, cc]) => ({ id, name, an, a, cn, c: cc }));

export const BLENDS = [['Normal', 0], ['Multiplicar', 1], ['Trama', 2], ['Superponer', 3], ['Luz suave', 4], ['Luz fuerte', 11], ['Oscurecer', 5], ['Aclarar', 6], ['Sumar', 8], ['Diferencia', 7], ['Color', 9], ['Luminosidad', 10]];
