// HDR scene -> screen: soft-threshold prefilter, dual-Kawase bloom, ACES filmic curve, vignette, grain.
import { QUAD_VS } from '../lab/gl/shaders.js'

const LEVELS = 6

const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uTex;
uniform vec2 uPx;      // one source texel in uv
in vec2 vUv;
out vec4 o;`

// Half-res. Four bilinear taps, each weighted by 1 / (1 + peak), so single hot pixels do not flicker.
const PRE_FS = `${HEAD}
uniform vec2 uKnee;    // threshold, knee width
vec4 tap(vec2 d) {
  vec3 c = texture(uTex, vUv + d * uPx).rgb;
  float m = max(c.r, max(c.g, c.b));
  if (!(m > 0.0)) return vec4(0.0);          // also drops NaN
  if (m > 64.0) { c *= 64.0 / m; m = 64.0; }
  float s = clamp(m - uKnee.x + uKnee.y, 0.0, 2.0 * uKnee.y);
  float w = max(s * s / (4.0 * uKnee.y), m - uKnee.x) / m;
  return vec4(c * w, 1.0) / (1.0 + m);
}
void main() {
  vec4 s = tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
  o = vec4(s.rgb / max(s.a, 1e-4), 1.0);
}`

const DOWN_FS = `${HEAD}
void main() {
  vec3 c = texture(uTex, vUv).rgb * 4.0;
  c += texture(uTex, vUv + uPx).rgb + texture(uTex, vUv - uPx).rgb;
  c += texture(uTex, vUv + vec2(uPx.x, -uPx.y)).rgb + texture(uTex, vUv + vec2(-uPx.x, uPx.y)).rgb;
  o = vec4(c / 8.0, 1.0);
}`

const UP_FS = `${HEAD}
void main() {
  vec2 h = uPx * 0.5;
  vec3 c = texture(uTex, vUv + vec2(-uPx.x, 0.0)).rgb + texture(uTex, vUv + vec2(uPx.x, 0.0)).rgb;
  c += texture(uTex, vUv + vec2(0.0, -uPx.y)).rgb + texture(uTex, vUv + vec2(0.0, uPx.y)).rgb;
  c += 2.0 * (texture(uTex, vUv + h).rgb + texture(uTex, vUv - h).rgb);
  c += 2.0 * (texture(uTex, vUv + vec2(h.x, -h.y)).rgb + texture(uTex, vUv + vec2(-h.x, h.y)).rgb);
  o = vec4(c / 12.0, 1.0);
}`

// The curve is applied to the peak channel and the hue ratio is kept, then only WHITE of the way to white is allowed.
// Per-channel ACES would turn ember, gold and emerald into the same white, and here colour carries the result.
const FINAL_FS = `${HEAD}
uniform sampler2D uBloom;
uniform float uTime, uExposure, uBloomAmt, uVignette, uGrain, uAspect;
const float WHITE = 0.38;
float aces(float x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
uint hash(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z;
  return v.x;
}
float rnd(uint s) { return float(hash(uvec3(gl_FragCoord.xy, s)) >> 8) / 16777216.0; }
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  if (!(dot(c, vec3(1.0)) >= 0.0)) c = vec3(0.0);
  c = (c + uBloomAmt * texture(uBloom, vUv).rgb) * uExposure;
  vec2 q = (vUv - 0.5) * vec2(min(uAspect, 1.8), 1.0);
  c *= mix(1.0, 1.0 - 0.55 * smoothstep(0.25, 1.05, length(q)), uVignette);
  float m = max(max(c.r, max(c.g, c.b)), 1e-6);
  vec3 hot = mix(vec3(1.0), vec3(1.0, 0.78, 0.38), clamp((c.r - c.g) / m, 0.0, 1.0));   // red highlights go orange, not pink
  vec3 col = aces(m) * mix(c / m, hot, WHITE * (1.0 - exp(-0.16 * max(m - 0.8, 0.0))));
  vec3 s = srgb(col);
  uint f = uint(uTime * 24.0) * 2u;                          // grain changes at 24 fps, like film
  float n = rnd(f) + rnd(f + 1u) - 1.0;                      // triangular, zero mean
  float l = dot(s, vec3(0.299, 0.587, 0.114));
  s += n * (1.0 / 255.0 + uGrain * 0.014 * (1.0 - 0.7 * l)); // at least one 8-bit step, which dithers gradients
  o = vec4(s, 1.0);
}`

function program(gl, fs) {
  const p = gl.createProgram()
  for (const [type, src] of [[gl.VERTEX_SHADER, QUAD_VS], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type)
    gl.shaderSource(s, src); gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('post: ' + gl.getShaderInfoLog(s))
    gl.attachShader(p, s); gl.deleteShader(s)
  }
  gl.bindAttribLocation(p, 0, 'aPos')
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('post: ' + gl.getProgramInfoLog(p))
  const loc = {}
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; loc[n] = gl.getUniformLocation(p, n) }
  return { p, loc }
}

export class Post {
  constructor(gl, quadVao) {
    this.gl = gl; this.quad = quadVao; this.w = this.h = 0; this.mips = []
    this.pre = program(gl, PRE_FS); this.down = program(gl, DOWN_FS); this.up = program(gl, UP_FS); this.final = program(gl, FINAL_FS)
  }
  free() {
    for (const m of this.mips) { this.gl.deleteTexture(m.tex); this.gl.deleteFramebuffer(m.fbo) }
    this.mips = []
  }
  resize(w, h) {
    if (w === this.w && h === this.h) return
    const gl = this.gl
    this.free(); this.w = w; this.h = h
    for (let i = 1; i <= LEVELS; i++) {
      const mw = Math.max(1, w >> i), mh = Math.max(1, h >> i), tex = gl.createTexture(), fbo = gl.createFramebuffer()
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, mw, mh)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
      this.mips.push({ tex, fbo, w: mw, h: mh })
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }
  pass(prog, src, sw, sh, dst) {
    const gl = this.gl
    gl.useProgram(prog.p)
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fbo : null)
    gl.viewport(0, 0, dst ? dst.w : this.w, dst ? dst.h : this.h)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src)
    gl.uniform1i(prog.loc.uTex, 0); gl.uniform2f(prog.loc.uPx, 1 / sw, 1 / sh)
  }
  // sceneTex: linear HDR, LINEAR filtered, the size given to resize(). Leaves blending off and the default framebuffer bound.
  render(sceneTex, { time = 0, exposure = 1, bloom = 1, vignette = 1, grain = 1 } = {}) {
    const gl = this.gl, M = this.mips, L = this.final.loc, quad = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindVertexArray(this.quad)
    gl.disable(gl.BLEND)
    if (bloom > 0) {
      this.pass(this.pre, sceneTex, this.w, this.h, M[0]); gl.uniform2f(this.pre.loc.uKnee, 0.65, 0.4); quad()
      for (let i = 1; i < M.length; i++) { this.pass(this.down, M[i - 1].tex, M[i - 1].w, M[i - 1].h, M[i]); quad() }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE)
      for (let i = M.length - 1; i > 0; i--) { this.pass(this.up, M[i].tex, M[i].w, M[i].h, M[i - 1]); quad() }
      gl.disable(gl.BLEND)
    }
    this.pass(this.final, sceneTex, this.w, this.h, null)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, M[0].tex); gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(L.uBloom, 1)
    gl.uniform1f(L.uTime, time % 3600); gl.uniform1f(L.uExposure, exposure); gl.uniform1f(L.uBloomAmt, bloom * 0.7 / M.length)
    gl.uniform1f(L.uVignette, vignette); gl.uniform1f(L.uGrain, grain); gl.uniform1f(L.uAspect, this.w / this.h)
    quad()
  }
  destroy() { this.free(); for (const p of [this.pre, this.down, this.up, this.final]) this.gl.deleteProgram(p.p) }
}
