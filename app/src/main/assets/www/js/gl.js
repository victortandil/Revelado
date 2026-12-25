// Capa fina sobre WebGL2. Convención: la fila 0 de toda textura es la de arriba y el color va premultiplicado.
export const M = {
  id: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
  aff: (a, b, c, d, e, f) => [a, b, 0, c, d, 0, e, f, 1],
  mul(a, b) { const o = new Array(9); for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2]; return o; },
  inv(m) {
    const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, t = 1 / (a * A + b * B + c * C);
    return [A * t, (c * h - b * i) * t, (b * f - c * e) * t, B * t, (a * i - c * g) * t, (c * d - a * f) * t, C * t, (b * g - a * h) * t, (a * e - b * d) * t];
  },
  ap(m, x, y) { const w = m[2] * x + m[5] * y + m[8]; return [(m[0] * x + m[3] * y + m[6]) / w, (m[1] * x + m[4] * y + m[7]) / w]; },
  chain: (...l) => l.reduce(M.mul),
  T: (x, y) => M.aff(1, 0, 0, 1, x, y), S: (x, y) => M.aff(x, 0, 0, y, 0, 0),
  R: r => M.aff(Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0),
};
const VS = `#version 300 es
out vec2 vUv; uniform float uFlipY;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=p;if(uFlipY>0.5)vUv.y=1.-vUv.y;gl_Position=vec4(p*2.-1.,0,1);}`;

export class GL {
  constructor(canvas) {
    this.canvas = canvas;
    const g = this.g = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!g) throw new Error('webgl2');
    this.init();
  }
  init() {
    const g = this.g; this.progs = new Map(); this.pool = []; this.bytes = 0;
    const di = g.getExtension('WEBGL_debug_renderer_info'); this.gpu = di ? g.getParameter(di.UNMASKED_RENDERER_WEBGL) : ''; this.maxTex = Math.min(g.getParameter(g.MAX_TEXTURE_SIZE), 8192);
    this.vao = g.createVertexArray(); g.bindVertexArray(this.vao);
    g.disable(g.DITHER); g.pixelStorei(g.UNPACK_ALIGNMENT, 1); g.pixelStorei(g.PACK_ALIGNMENT, 1);
    this.white = this.tex(1, 1); this.clear(this.white, 1, 1, 1, 1);
    this.black = this.tex(1, 1); this.clear(this.black, 0, 0, 0, 0);
  }
  prog(key, fs) {
    let p = this.progs.get(key); if (p) return p;
    const g = this.g, src = typeof fs === 'function' ? fs() : fs, h = g.createProgram();
    for (const [t, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, src]]) {
      const o = g.createShader(t); g.shaderSource(o, s); g.compileShader(o); g.attachShader(h, o);
      if (!g.getShaderParameter(o, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error('Shader ' + key + ': ' + g.getShaderInfoLog(o));
    }
    g.linkProgram(h);
    if (!g.getProgramParameter(h, g.LINK_STATUS) && !g.isContextLost()) throw new Error('Link ' + key + ': ' + g.getProgramInfoLog(h));
    const u = {}, n = g.getProgramParameter(h, g.ACTIVE_UNIFORMS) || 0;
    let unit = 0;
    for (let i = 0; i < n; i++) { const a = g.getActiveUniform(h, i), nm = a.name.replace('[0]', ''); u[nm] = { l: g.getUniformLocation(h, a.name), t: a.type, n: a.size, unit: a.type === g.SAMPLER_2D ? unit++ : 0 }; }
    p = { h, u, key }; this.progs.set(key, p); return p;
  }
  tex(w, h, data = null, mip = false) {
    const g = this.g, t = g.createTexture(); w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    g.bindTexture(g.TEXTURE_2D, t);
    if (data && !(data instanceof Uint8Array)) { // un lienzo 2D trae el color sin premultiplicar: se premultiplica al subirlo (si no, los bordes suaves quedan con un halo claro)
      const cvs = (typeof HTMLCanvasElement !== 'undefined' && data instanceof HTMLCanvasElement) || (typeof OffscreenCanvas !== 'undefined' && data instanceof OffscreenCanvas);
      if (cvs) g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, data); if (cvs) g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }
    else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, data);
    for (const [k, v] of [[g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_MIN_FILTER, g.LINEAR]]) g.texParameteri(g.TEXTURE_2D, k, v);
    const o = { t, w, h, f: null, mip: false }; this.bytes += w * h * 4;
    if (mip) this.mips(o); return o;
  }
  texF(w, h, f) { const g = this.g, o = this.tex(1, 1); this.bytes += (w * h * 2 - 1) * 4; g.bindTexture(g.TEXTURE_2D, o.t); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, w, h, 0, g.RGBA, g.FLOAT, f); o.w = w; o.h = h; o.x2 = 1; return o; } // decimales para el relieve
  setF(o, f) { const g = this.g; g.bindTexture(g.TEXTURE_2D, o.t); g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, o.w, o.h, g.RGBA, g.FLOAT, f); }
  mips(o) { const g = this.g; g.bindTexture(g.TEXTURE_2D, o.t); g.generateMipmap(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); if (!o.mip) this.bytes += o.w * o.h * 4 / 3; o.mip = true; return o; }
  del(o) { if (!o || !o.t) return; const g = this.g; if (o.f) g.deleteFramebuffer(o.f); g.deleteTexture(o.t); this.bytes -= o.w * o.h * (o.x2 ? 8 : 4) * (o.mip ? 4 / 3 : 1); o.t = o.f = null; }
  // texturas temporales reutilizables
  tmp(w, h) { w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); const i = this.pool.findIndex(p => p.w === w && p.h === h); return i >= 0 ? this.pool.splice(i, 1)[0] : this.tex(w, h); }
  rel(...l) { for (const o of l) if (o && o.t) { if (o.mip) { this.del(o); continue; } this.pool.push(o); } while (this.pool.length > 10 || (this.pool.length && this.pool.reduce((a, p) => a + p.w * p.h, 0) > (this.poolPx || 14e6))) this.del(this.pool.shift()); }
  bind(o) {
    const g = this.g; if (!o) { g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, this.canvas.width, this.canvas.height); return; }
    if (!o.f) { o.f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, o.f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, o.t, 0); }
    else g.bindFramebuffer(g.FRAMEBUFFER, o.f);
    g.viewport(0, 0, o.w, o.h);
  }
  clear(o, r = 0, gg = 0, b = 0, a = 0) { const g = this.g; this.bind(o); g.disable(g.SCISSOR_TEST); g.clearColor(r, gg, b, a); g.clear(g.COLOR_BUFFER_BIT); }
  draw(p, target, uni = {}, opt = {}) {
    const g = this.g; g.useProgram(p.h);
    for (const k in p.u) {
      const u = p.u[k]; let v = uni[k];
      if (k === 'uFlipY') { g.uniform1f(u.l, target ? 0 : 1); continue; }
      switch (u.t) {
        case g.SAMPLER_2D: g.activeTexture(g.TEXTURE0 + u.unit); g.bindTexture(g.TEXTURE_2D, (v && v.t ? v : this.white).t); g.uniform1i(u.l, u.unit); break;
        case g.FLOAT: u.n > 1 ? g.uniform1fv(u.l, v || new Float32Array(u.n)) : g.uniform1f(u.l, v || 0); break;
        case g.INT: g.uniform1i(u.l, v | 0); break;
        case g.FLOAT_VEC2: g.uniform2fv(u.l, v || new Float32Array(2 * u.n)); break;
        case g.FLOAT_VEC3: g.uniform3fv(u.l, v || new Float32Array(3 * u.n)); break;
        case g.FLOAT_VEC4: g.uniform4fv(u.l, v || new Float32Array(4 * u.n)); break;
        case g.FLOAT_MAT3: g.uniformMatrix3fv(u.l, false, v || M.id()); break;
      }
    }
    this.bind(target);
    if (opt.scissor) { g.enable(g.SCISSOR_TEST); g.scissor(...opt.scissor); }
    if (opt.max) { g.enable(g.BLEND); g.blendEquation(g.MAX); g.blendFunc(g.ONE, g.ONE); }
    g.drawArrays(g.TRIANGLES, 0, 3);
    if (opt.max) g.disable(g.BLEND); if (opt.scissor) g.disable(g.SCISSOR_TEST);
    return target;
  }
  async readAsync(o) { // lectura sin frenar la placa: el teléfono sigue dibujando mientras copia
    const g = this.g, n = o.w * o.h * 4, pb = g.createBuffer(); this.bind(o); g.bindBuffer(g.PIXEL_PACK_BUFFER, pb); g.bufferData(g.PIXEL_PACK_BUFFER, n, g.STREAM_READ); g.readPixels(0, 0, o.w, o.h, g.RGBA, g.UNSIGNED_BYTE, 0); g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
    const f = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0); g.flush();
    try { for (let i = 0; i < 400; i++) { const s = g.clientWaitSync(f, 0, 0); if (s === g.ALREADY_SIGNALED || s === g.CONDITION_SATISFIED) break; if (s === g.WAIT_FAILED) throw new Error('lectura'); await new Promise(r => setTimeout(r, 16)); }
      const buf = new Uint8Array(n); g.bindBuffer(g.PIXEL_PACK_BUFFER, pb); g.getBufferSubData(g.PIXEL_PACK_BUFFER, 0, buf); g.bindBuffer(g.PIXEL_PACK_BUFFER, null); return buf; }
    finally { g.deleteSync(f); g.deleteBuffer(pb); } }
  read(o, x = 0, y = 0, w = o.w, h = o.h, buf) { const g = this.g; this.bind(o); buf = buf || new Uint8Array(w * h * 4); g.readPixels(x, y, w, h, g.RGBA, g.UNSIGNED_BYTE, buf); return buf; }
}
