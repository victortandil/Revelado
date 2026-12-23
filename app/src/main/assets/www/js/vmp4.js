// Lector de MP4 propio: lee solo las cajas que hacen falta, por rangos, sin cargar el archivo entero.
// Devuelve la lista de muestras de video y audio con su lugar en el archivo, para decodificarlas con WebCodecs.
const txt = (u, i) => String.fromCharCode(u[i], u[i + 1], u[i + 2], u[i + 3]);
const hex = (n, w = 2) => n.toString(16).padStart(w, '0');
function* boxes(u, a, b) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  while (a + 8 <= b) { let s = v.getUint32(a), hs = 8; const t = txt(u, a + 4); if (s === 1) { s = Number(v.getBigUint64(a + 8)); hs = 16; } else if (s === 0) s = b - a; if (s < hs || a + s > b) return; yield { t, a: a + hs, b: a + s }; a += s; }
}
const kid = (u, bx, t) => { for (const c of boxes(u, bx.a, bx.b)) if (c.t === t) return c; return null; };
const path = (u, bx, ...ts) => { let c = bx; for (const t of ts) { if (!c) return null; c = kid(u, c, t); } return c; };

export async function readMp4(read, size) {
  let off = 0, moov = null, guard = 0; const seen = [];
  while (off + 8 <= size && guard++ < 1000) {
    const h = await read(off, Math.min(size, off + 16)), v = new DataView(h.buffer, h.byteOffset, h.byteLength); let s = v.getUint32(0), hs = 8; const t = txt(h, 4);
    if (s === 1) { s = Number(v.getBigUint64(8)); hs = 16; } else if (s === 0) s = size - off;
    seen.push(t + ':' + s); if (s < 8) break; if (t === 'moov') { moov = await read(off + hs, off + s); break; } off += s;
  }
  if (!moov) throw new Error('No es un video MP4 que se pueda leer (' + size + ' B; ' + seen.slice(0, 6).join(' ') + ')');
  const u = moov, V = new DataView(u.buffer, u.byteOffset, u.byteLength), root = { a: 0, b: u.length }, out = { video: null, audio: null, dur: 0 };
  const mv = kid(u, root, 'mvhd'); if (mv) { const ver = u[mv.a], ts = V.getUint32(mv.a + (ver ? 20 : 12)), d = ver ? Number(V.getBigUint64(mv.a + 24)) : V.getUint32(mv.a + 16); out.dur = d / ts; }
  for (const tr of boxes(u, 0, u.length)) {
    if (tr.t !== 'trak') continue;
    const hd = path(u, tr, 'mdia', 'hdlr'); if (!hd) continue; const kind = txt(u, hd.a + 8); if (kind !== 'vide' && kind !== 'soun') continue;
    const md = path(u, tr, 'mdia', 'mdhd'), ver = u[md.a], ts = V.getUint32(md.a + (ver ? 20 : 12));
    const stbl = path(u, tr, 'mdia', 'minf', 'stbl'); if (!stbl) continue;
    const stsd = kid(u, stbl, 'stsd'), e0 = stsd.a + 8, es = V.getUint32(e0), et = txt(u, e0 + 4), ent = { t: et, a: e0 + 8, b: e0 + es };
    // tiempos y lugares de cada muestra
    const stts = kid(u, stbl, 'stts'), ctts = kid(u, stbl, 'ctts'), stsc = kid(u, stbl, 'stsc'), stsz = kid(u, stbl, 'stsz'), stco = kid(u, stbl, 'stco') || kid(u, stbl, 'co64'), stss = kid(u, stbl, 'stss'), big = !kid(u, stbl, 'stco');
    const n = V.getUint32(stsz.a + 8), fixed = V.getUint32(stsz.a + 4), S = new Array(n);
    let dts = 0, k = 0; for (let i = 0, c = V.getUint32(stts.a + 4); i < c; i++) { const cnt = V.getUint32(stts.a + 8 + i * 8), d = V.getUint32(stts.a + 12 + i * 8); for (let j = 0; j < cnt && k < n; j++, k++) { S[k] = { d: dts, dur: d, c: 0, s: fixed || V.getUint32(stsz.a + 12 + k * 4), k: !stss }; dts += d; } }
    for (; k < n; k++) S[k] = { d: dts, dur: 0, c: 0, s: fixed || V.getUint32(stsz.a + 12 + k * 4), k: !stss };
    if (ctts) { const cv = u[ctts.a]; k = 0; for (let i = 0, c = V.getUint32(ctts.a + 4); i < c; i++) { const cnt = V.getUint32(ctts.a + 8 + i * 8), o = cv ? V.getInt32(ctts.a + 12 + i * 8) : V.getUint32(ctts.a + 12 + i * 8); for (let j = 0; j < cnt && k < n; j++) S[k++].c = o; } }
    if (stss) for (let i = 0, c = V.getUint32(stss.a + 4); i < c; i++) { const j = V.getUint32(stss.a + 8 + i * 4) - 1; if (S[j]) S[j].k = true; }
    const nch = V.getUint32(stco.a + 4), CO = i => big ? Number(V.getBigUint64(stco.a + 8 + i * 8)) : V.getUint32(stco.a + 8 + i * 4), sc = []; for (let i = 0, c = V.getUint32(stsc.a + 4); i < c; i++) sc.push([V.getUint32(stsc.a + 8 + i * 12) - 1, V.getUint32(stsc.a + 12 + i * 12)]);
    k = 0; for (let ch = 0; ch < nch && k < n; ch++) { let per = sc[0][1]; for (const [f, p] of sc) if (f <= ch) per = p; let o = CO(ch); for (let j = 0; j < per && k < n; j++, k++) { S[k].o = o; o += S[k].s; } }
    // lista de edición: corre el comienzo (cuadros B o el relleno del audio)
    let shift = 0; const elst = path(u, tr, 'edts', 'elst'); if (elst) { const ev = u[elst.a], c = V.getUint32(elst.a + 4); for (let i = 0; i < c; i++) { const mt = ev ? Number(V.getBigInt64(elst.a + 8 + i * 20 + 8)) : V.getInt32(elst.a + 8 + i * 12 + 4); if (mt >= 0) { shift = mt; break; } } }
    const smp = S.map(q => ({ o: q.o, s: q.s, t: (q.d + q.c - shift) / ts, d: q.d / ts, dur: q.dur / ts, k: q.k }));
    if (kind === 'vide' && !out.video) {
      const w = V.getUint16(ent.a + 24), h = V.getUint16(ent.a + 26); let codec = null, desc;
      for (const c of boxes(u, ent.a + 78, ent.b)) {
        const p = u.subarray(c.a, c.b);
        if (c.t === 'avcC') { codec = `${et === 'avc3' ? 'avc3' : 'avc1'}.${hex(p[1])}${hex(p[2])}${hex(p[3])}`; desc = p.slice(); }
        else if (c.t === 'hvcC') { const ps = p[1] >> 6, tier = (p[1] >> 5) & 1, pi = p[1] & 31; let cf = (p[2] << 24 | p[3] << 16 | p[4] << 8 | p[5]) >>> 0, r = 0; for (let i = 0; i < 32; i++) { r = (r << 1) | (cf & 1); cf >>>= 1; } let cons = [...p.subarray(6, 12)]; while (cons.length && !cons[cons.length - 1]) cons.pop(); codec = `${et === 'hev1' ? 'hev1' : 'hvc1'}.${['', 'A', 'B', 'C'][ps]}${pi}.${(r >>> 0).toString(16)}.${tier ? 'H' : 'L'}${p[12]}${cons.map(x => '.' + x.toString(16)).join('')}`; desc = p.slice(); }
        else if (c.t === 'vpcC') { codec = `vp09.${String(p[4]).padStart(2, '0')}.${String(p[5]).padStart(2, '0')}.${String(p[6] >> 4).padStart(2, '0')}`; }
        else if (c.t === 'av1C') { const pr = p[1] >> 5, lv = p[1] & 31, ti = p[2] >> 7, hb = (p[2] >> 6) & 1, tw = (p[2] >> 5) & 1; codec = `av01.${pr}.${String(lv).padStart(2, '0')}${ti ? 'H' : 'M'}.${hb ? (tw ? 12 : 10) : '08'}`; desc = p.slice(); }
      }
      const th = kid(u, tr, 'tkhd'), tv = u[th.a], mo = th.a + 4 + (tv ? 32 : 20) + 16, a = V.getInt32(mo), b = V.getInt32(mo + 4); let rot = Math.round(Math.atan2(b, a) * 180 / Math.PI); rot = ((rot % 360) + 360) % 360; rot = Math.round(rot / 90) * 90 % 360;
      const keys = smp.filter(q => q.k).length, last = smp.length ? Math.max(...smp.map(q => q.t + q.dur)) : 0, fps = smp.length > 1 ? Math.round(smp.length / Math.max(.001, last - Math.min(...smp.map(q => q.t))) * 100) / 100 : 30;
      out.video = { codec, desc, cw: w, ch: h, rot, w: rot % 180 ? h : w, h: rot % 180 ? w : h, fps, keys, samples: smp, fourcc: et };
      out.dur = Math.max(out.dur, last);
    } else if (kind === 'soun' && !out.audio) {
      const av = V.getUint16(ent.a + 8), chn = V.getUint16(ent.a + 16), sr = V.getUint32(ent.a + 24) >>> 16, ka = ent.a + 28 + (av === 1 ? 16 : av === 2 ? 36 : 0); let codec = null, desc, rate = sr, chans = chn;
      for (const c of boxes(u, ka, ent.b)) {
        if (c.t === 'esds') { // buscar DecoderConfig (4) y DecoderSpecificInfo (5)
          let i = c.a + 4; const len = () => { let l = 0, b; do { b = u[i++]; l = (l << 7) | (b & 127); } while (b & 128); return l; };
          while (i < c.b) { const tag = u[i++], l = len(); if (tag === 3) { i += 3; continue; } if (tag === 4) { const oti = u[i]; i += 13; if (oti !== 0x40 && oti !== 0x66 && oti !== 0x67) codec = 'mp3'; continue; } if (tag === 5) { desc = u.slice(i, i + l); const aot = desc[0] >> 3; codec = codec === 'mp3' ? null : 'mp4a.40.' + (aot === 31 ? 32 + (((desc[0] & 7) << 3) | (desc[1] >> 5)) : aot); break; } i += l; }
          if (!codec && !desc) codec = 'mp4a.40.2';
        } else if (c.t === 'dOps') { codec = 'opus'; chans = u[c.a + 1] || chn; rate = 48000; }
      }
      if (et === 'mp4a' && !codec) codec = 'mp4a.40.2';
      out.audio = { codec, desc, sr: rate, ch: chans, samples: smp, fourcc: et };
    }
  }
  return out;
}

// Fuentes de bytes: un Blob (archivo elegido) o una dirección de la app que acepta pedidos por rango.
export const blobReader = b => (a, z) => b.slice(a, z).arrayBuffer().then(x => new Uint8Array(x));
export const urlReader = url => async (a, z) => { const r = await fetch(url, { headers: { Range: `bytes=${a}-${z - 1}` } }); if (!r.ok) throw new Error('lectura del video'); const x = new Uint8Array(await r.arrayBuffer()); /* por el largo y no por el código: el WebView a veces dice 200 aunque mande solo el pedazo pedido */ return x.length >= z && x.length > z - a ? x.subarray(a, z) : x.length > z - a ? x.subarray(0, z - a) : x; };
