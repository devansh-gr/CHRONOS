// The portrait. 65,536 uncontrolled strips, already chaotic, each leave one speck of ink at random moments, so ink in a pixel = time spent there.
// Nothing is blurred: a pixel is a plain count, turned to grey by one curve (TONE).
import { Engine, COUNT, STEPS, PER_DRAW } from '../../lab/gl/engine.js'

// Grey per tenfold of density, and the density where that scale begins. Reaches full ink at 0.66, about the densest 1% of the inked area.
const TONE = [1.5, 0.18], TONE_DARK = [1.45, 0.24]     // pale ink on dark looks heavier, so it is laid thinner: full at 0.93, the densest 0.2%
const HEAD = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n'
function program(gl, vs, fs) {
  const p = gl.createProgram(), L = {}
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const o = gl.createShader(t); gl.shaderSource(o, HEAD + s); gl.compileShader(o)
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o))
    gl.attachShader(p, o)
  }
  gl.linkProgram(p)
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; L[n] = gl.getUniformLocation(p, n) }
  return { p, L }
}
const QUAD = 'void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }'

// A strip's place at a random moment in part [uS.x, uS.y] of its last 8 solver steps: the cubic through both ends with the true slopes.
const SPECK = `uniform sampler2D uA, uB; uniform vec4 uMap, uForce; uniform vec2 uRes, uPhase, uS; uniform float uDt; uniform uint uSeed; uniform int uFirst;
float acc(vec2 q, float ph) { return -uForce.x * q.y - uForce.y * q.x - uForce.z * q.x * q.x * q.x + uForce.w * cos(ph); }
float rnd(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; return float(v.x >> 8u) / 16777216.0; }
void main() {
  int i = (uFirst + gl_VertexID) % 65536; ivec2 t = ivec2(i & 255, i >> 8); vec2 a = texelFetch(uA, t, 0).xy, b = texelFetch(uB, t, 0).xy;
  float s = mix(uS.x, uS.y, rnd(uvec3(i, gl_VertexID, uSeed))), s2 = s * s, s3 = s2 * s;
  vec2 da = vec2(a.y, acc(a, uPhase.x)) * uDt, db = vec2(b.y, acc(b, uPhase.y)) * uDt;
  vec2 q = (2.0 * s3 - 3.0 * s2 + 1.0) * a + (s3 - 2.0 * s2 + s) * da + (3.0 * s2 - 2.0 * s3) * b + (s3 - s2) * db;
  gl_Position = vec4((uMap.xy + q * uMap.zw) / uRes * 2.0 - 1.0, 0.0, 1.0); gl_PointSize = 1.0;
}`

// Grey is linear in the logarithm of density: uTone.x = grey per tenfold, uTone.y = density that starts to show.
const PRINT = `uniform sampler2D uInk; uniform vec3 uGround, uBlack; uniform vec3 uTone; out vec4 o;
void main() { float d = texelFetch(uInk, ivec2(gl_FragCoord.xy), 0).r * uTone.z; o = vec4(mix(uGround, uBlack, clamp(uTone.x * log(1.0 + d / uTone.y) / 2.302585, 0.0, 1.0)), 1.0); }`

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)

export class Ink {
  constructor(canvas, preset, colours, dark) {
    const E = this.E = new Engine(canvas), gl = this.gl = E.gl, p = preset.params
    E.params = { d: p.d, a: p.a, b: p.b, g: p.g, w: p.w }; E.umax = 0; E.sigma = 0
    this.vao = gl.createVertexArray(); this.fbo = gl.createFramebuffer(); this.colours = colours.map(rgb); this.left = 60 * STEPS / PER_DRAW
    this.blank()
    this.format = gl.getExtension('EXT_float_blend') ? gl.R32F : gl.R16F   // 16 bit counts stop at 2,048, which is already black
    this.seed = 0; this.tone = dark ? TONE_DARK : TONE
  }
  blank() { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(...this.colours[0], 1); gl.clear(gl.COLOR_BUFFER_BIT) }
  // The slow start, one small piece per call so that no frame runs late: programs, scattered strips, then 60 beats for them to become chaotic. True when done.
  prepare() {
    const { gl, E } = this
    if (!this.speck) { this.speck = program(gl, SPECK, 'out vec4 o; void main() { o = vec4(1.0); }'); return false }
    if (!this.print) {
      this.print = program(gl, QUAD, PRINT); let s = 777; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
      E.seed(() => [-1.5 + 3 * rnd(), -1 + 2 * rnd()], false); gl.deleteTexture(E.acc)   // the engine's own full-size buffer, not used here
      return false
    }
    if (this.left > 0) { E.advance(160, [0]); this.left -= 160 }
    return this.left <= 0
  }
  // map: device pixels, y up: [x of 0, y of 0, pixels per unit position, pixels per unit speed]
  size(w, h, map) {
    const gl = this.gl; Object.assign(this, { w, h, map }); gl.canvas.width = w; gl.canvas.height = h
    if (this.tex) gl.deleteTexture(this.tex)
    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texStorage2D(gl.TEXTURE_2D, 1, this.format, w, h)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    Object.assign(this, { beats: 0, specks: 0, owed: 0, first: 0, f: 1 }); this.blank()
  }
  // Specks per beat: 10 a pixel for the first, so that there is a picture at once, then 32. Every beat is laid whole, so the mix does not change the greys.
  get perBeat() { return (this.beats < 1 ? 10 : 32) * this.w * this.h }
  // Let the swarm move on by `beats`, laying specks at an even rate.
  run(beats) {
    const E = this.E, whole = STEPS / PER_DRAW, rate = this.perBeat / whole; let left = beats * whole
    while (left > 1e-9) {
      if (this.f > 1 - 1e-9) { E.advance(1, [0]); this.f = 0 }
      const part = Math.min(left, 1 - this.f), n = Math.floor(this.owed += part * rate); this.owed -= n
      if (n) this.lay(this.f, this.f + part, n)
      this.f += part; left -= part
    }
    this.beats += beats
  }
  // n specks, taking the strips in turn, each at its own random moment between s0 and s1.
  lay(s0, s1, n) {
    const gl = this.gl, E = this.E, { L } = this.speck, e = E.ens[0], p = E.params, ph = E.k % STEPS / STEPS * 2 * Math.PI, dph = PER_DRAW / STEPS * 2 * Math.PI
    gl.useProgram(this.speck.p); gl.bindVertexArray(this.vao); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, this.w, this.h)
    gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, e.tex[e.cur]); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.tex[1 - e.cur])
    gl.uniform1i(L.uA, 0); gl.uniform1i(L.uB, 1); gl.uniform4fv(L.uMap, this.map); gl.uniform4f(L.uForce, p.d, p.a, p.b, p.g)
    gl.uniform2f(L.uRes, this.w, this.h); gl.uniform2f(L.uPhase, ph - dph, ph); gl.uniform2f(L.uS, s0, s1); gl.uniform1f(L.uDt, dph / p.w); gl.uniform1ui(L.uSeed, ++this.seed); gl.uniform1i(L.uFirst, this.first)
    gl.drawArrays(gl.POINTS, 0, n); gl.disable(gl.BLEND); this.specks += n; this.first = (this.first + n) % COUNT
  }
  // Density is share of time per unit of (position x speed), so the grey does not depend on screen size or on how much ink has been laid.
  show() {
    const gl = this.gl, { L } = this.print
    gl.useProgram(this.print.p); gl.bindVertexArray(this.vao); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.w, this.h)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(L.uInk, 0)
    gl.uniform3fv(L.uGround, this.colours[0]); gl.uniform3fv(L.uBlack, this.colours[1])
    gl.uniform3f(L.uTone, ...this.tone, this.map[2] * this.map[3] * Math.min(1, this.beats) / Math.max(1, this.specks))
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  destroy() { this.gl.getExtension('WEBGL_lose_context')?.loseContext() }
}
