// The hero scene: every state (x, v) drawn on the oscillator's energy surface, two controllers side by side.
// Height is the unforced energy v^2/2 + a x^2/2 + b x^4/4, so the two valleys are the real wells.
import { Engine, MODES, COUNT, SIDE, STEPS, PER_DRAW } from '../lab/gl/engine.js'
import { QUAD_VS } from '../lab/gl/shaders.js'
import { camera, invert, project } from './camera.js'
import { Post } from './post.js'

const HOLD = 5 * STEPS, UMAX = 0.03, MAX_DPR = 1.5, MAX_PIXELS = 2.8e6
const SX = 0.62, SY = 0.74, SZ = 0.85
const CONTROL = { none: ['NONE'], lqr: ['LQR'], sac: ['SAC', 'SAC_CLEAN_0.03'], robust: ['SAC', 'SAC_ROBUST_0.03'], hybrid: ['HYBRID', 'SAC_CLEAN_0.03'] }
const FOOT = 170                        // css px kept clear for the controls when the two views are stacked
export const START = [-0.517, 0.466]
const height = (x, v) => SZ * (0.5 * v * v - 0.5 * x * x + 0.25 * x ** 4)

const SURF = `
const vec3 S = vec3(${SX}, ${SY}, ${SZ});
float energy(vec2 s) { return 0.5 * s.y * s.y - 0.5 * s.x * s.x + 0.25 * s.x * s.x * s.x * s.x; }
vec3 world(vec2 s, float lift) { return vec3(s * S.xy, energy(s) * S.z + lift); }
const vec3 EMBER = vec3(1.0, 0.145, 0.023), GOLD = vec3(1.0, 0.50, 0.05), EMERALD = vec3(0.013, 0.95, 0.36);`

const NX = 150, NY = 110
const TERRAIN_VS = `#version 300 es
precision highp float; precision highp int;
uniform mat4 uVP; out vec2 vS; out vec3 vW; out vec4 vClip;
${SURF}
void main() {
  int cell = gl_VertexID / 6, c = gl_VertexID % 6;
  ivec2 q = ivec2(cell % ${NX}, cell / ${NX});
  q += ivec2[6](ivec2(0,0), ivec2(1,0), ivec2(0,1), ivec2(0,1), ivec2(1,0), ivec2(1,1))[c];
  vec2 u = vec2(q) / vec2(${NX}.0, ${NY}.0);
  vS = vec2(mix(-2.0, 2.0, u.x), mix(1.55, -1.55, u.y));        // far rows first: painter's order, no depth buffer
  vW = world(vS, 0.0); vClip = uVP * vec4(vW, 1.0); gl_Position = vClip;
}`
const TERRAIN_FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec3 uEye; uniform sampler2D uGlow; uniform vec4 uRect; uniform float uTime, uLock;
in vec2 vS; in vec3 vW; in vec4 vClip; out vec4 o;
${SURF}
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1,0)), f.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.07 + 7.1; a *= 0.5; } return s; }
vec3 soft(vec2 uv, float lod) {   // 13 taps in a disc hide the square texels of a coarse mip
  vec2 t = exp2(lod) / vec2(textureSize(uGlow, 0)); vec3 c = textureLod(uGlow, uv, lod).rgb; float w = 1.0;
  for (int i = 0; i < 12; i++) { float a = float(i) * 2.39996, q = sqrt((float(i) + 0.5) / 12.0), k = exp(-2.0 * q * q); c += textureLod(uGlow, uv + vec2(cos(a), sin(a)) * q * 2.6 * t, lod).rgb * k; w += k; }
  return c / w;
}
float line(float q, float w) { float d = abs(fract(q + 0.5) - 0.5); return 1.0 - smoothstep(w * 0.5, w * 1.6, d / max(fwidth(q), 1e-5)); }
void main() {
  float E = energy(vS);
  vec2 g = vec2(-vS.x + vS.x * vS.x * vS.x, vS.y) * S.z / S.xy;
  vec2 p = vW.xy * 9.0; float e = 0.08, n0 = fbm(p);
  g += vec2(fbm(p + vec2(e, 0.0)) - n0, fbm(p + vec2(0.0, e)) - n0) / e * 0.10;       // bump
  vec3 N = normalize(vec3(-g, 1.0)), V = normalize(uEye - vW), L = normalize(vec3(-0.5, 0.65, 0.55)), H = normalize(L + V);
  float rough = mix(0.35, 0.75, n0), ndv = max(dot(N, V), 0.0);
  float spec = pow(max(dot(N, H), 0.0), mix(90.0, 14.0, rough)) * mix(0.5, 0.12, rough);
  float fres = pow(1.0 - ndv, 4.0);
  float ao = mix(0.35, 1.0, smoothstep(-0.27, 0.35, E));                                 // valleys sit in shade
  vec3 c = vec3(0.022, 0.026, 0.037) * (0.25 + 2.2 * pow(max(dot(N, L), 0.0), 1.5)) * ao + vec3(0.10, 0.12, 0.16) * spec + vec3(0.05, 0.06, 0.09) * fres;
  c += vec3(0.030, 0.033, 0.040) * line(E * 10.0, 0.8) * smoothstep(1.3, 0.1, E) * smoothstep(0.0, 0.03, length(g));
  vec2 uv = uRect.xy + (vClip.xy / vClip.w * 0.5 + 0.5) * uRect.zw + N.xy * 0.012;       // light thrown by the swarm
  vec3 glow = soft(uv, 3.0) * 0.45 + soft(uv, 5.0) * 0.6;
  c += min(glow, vec3(1.2)) * (0.10 + 0.5 * spec + 0.25 * (1.0 - rough));
  float edge = smoothstep(1.78, 1.42, abs(vS.x)) * smoothstep(1.22, 0.80, vS.y) * smoothstep(-1.55, -1.15, vS.y);
  o = vec4(c * edge, 1.0) + vec4(vec3(0.0012, 0.0016, 0.0024) * (1.0 - edge), 0.0);
}`

const DOT_HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uCur, uPrev; uniform mat4 uVP; uniform vec2 uRes; uniform float uPx, uGain; flat out vec3 vCol;
${SURF}
float hash(int i) { uint n = uint(i) * 747796405u + 2891336453u; n = ((n >> ((n >> 28u) + 4u)) ^ n) * 277803737u; return float((n >> 22u) ^ n) / 4294967296.0; }
vec3 cls(float cap) { return cap >= ${HOLD}.0 ? EMERALD : cap >= 1.0 ? GOLD : EMBER; }`
const HEAD_VS = `${DOT_HEAD}
void main() {
  vec4 s = texelFetch(uCur, ivec2(gl_VertexID % 256, gl_VertexID / 256), 0);
  gl_Position = abs(s.r) > 20.0 ? vec4(2, 2, 2, 1) : uVP * vec4(world(s.rg, 0.012 + 0.012 * hash(gl_VertexID)), 1.0);
  gl_PointSize = uPx * 4.4 / gl_Position.w; vCol = cls(s.b) * uGain;
}`
const LINE_VS = `${DOT_HEAD}
void main() {
  int i = gl_VertexID / 2; ivec2 p = ivec2(i % 256, i / 256);
  vec4 a = texelFetch(uPrev, p, 0), b = texelFetch(uCur, p, 0); float l = 0.012 + 0.012 * hash(i);
  vec4 A = uVP * vec4(world(a.rg, l), 1.0), B = uVP * vec4(world(b.rg, l), 1.0);
  gl_Position = abs(b.r) > 20.0 ? vec4(2, 2, 2, 1) : (gl_VertexID & 1) == 0 ? A : B;
  vCol = cls(b.b) * uGain / max(length((B.xy / B.w - A.xy / A.w) * 0.5 * uRes), 1.0);
}`
const HEAD_FS = `#version 300 es
precision highp float; flat in vec3 vCol; out vec4 o;
void main() { vec2 d = gl_PointCoord * 2.0 - 1.0; float r = min(dot(d, d), 1.0); o = vec4(vCol * exp(-4.0 * r) * (1.0 - r) * (1.0 - r), 0.0); }`
const LINE_FS = `#version 300 es
precision highp float; flat in vec3 vCol; out vec4 o; void main() { o = vec4(vCol, 0.0); }`

const TRACK_VS = `#version 300 es
precision highp float; layout(location = 0) in vec4 aP; uniform mat4 uVP; out float vU; out float vPh;
void main() { gl_Position = uVP * vec4(aP.xyz, 1.0); vU = float(gl_VertexID & 1) * 2.0 - 1.0; vPh = aP.w; }`
const TRACK_FS = `#version 300 es
precision highp float; in float vU, vPh; uniform float uPhase, uLock, uOn; out vec4 o;
void main() {
  float w = abs(vU), core = exp(-w * w * 26.0), halo = exp(-w * w * 5.0) * (1.0 - w);
  float behind = fract(uPhase - vPh);                                        // 0 at the comet, growing behind it
  float run = exp(-behind * 5.0);
  vec3 base = mix(vec3(0.34, 0.31, 0.25), vec3(0.03, 0.55, 0.24), uLock);
  o = vec4(base * (0.75 * core + 0.12 * halo) + vec3(0.02, 0.95, 0.38) * uLock * run * (1.6 * core + 0.5 * halo), 0.0) * uOn;
}`
const MARK_FS = `#version 300 es
precision highp float; uniform vec2 uC, uRes; uniform float uRad, uLock, uOn; in vec2 vUv; out vec4 o;
void main() {
  float d = length((vUv - uC) * uRes) / uRad;
  float ring = exp(-pow((d - 1.0) * 9.0, 2.0)) * 0.9;
  vec3 star = vec3(0.45, 1.0, 0.68) * 4.0 * exp(-d * d * 9.0) + vec3(0.013, 0.95, 0.36) * (1.1 * exp(-d * d * 1.4) + 0.10 / (1.0 + d * d) * exp(-0.35 * d));
  o = vec4(vec3(0.9, 0.86, 0.76) * ring * (1.0 - 0.7 * uLock) + star * uLock, 0.0) * uOn;
}`
const ADD_FS = `#version 300 es
precision highp float; precision highp sampler2D; uniform sampler2D uTex; in vec2 vUv; out vec4 o;
void main() { vec3 c = texture(uTex, vUv).rgb; float m = max(c.r, max(c.g, c.b)); o = vec4(m > 1e-6 ? c * (2.2 * (1.0 - exp(-m / 2.2)) / m) : vec3(0.0), 0.0); }`
const FADE_FS = `#version 300 es
precision highp float; out vec4 o; void main() { o = vec4(0.0); }`

function link(gl, vs, fs) {
  const p = gl.createProgram()
  for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
    gl.attachShader(p, s)
  }
  gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p))
  const u = {}
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n) }
  return { p, u }
}

export class Landscape {
  constructor(canvas, preset) {
    this.canvas = canvas; this.preset = preset
    const E = this.engine = new Engine(canvas), gl = this.gl = E.gl
    const p = preset.params, hb = preset.hybrid.by_u_max['0.03'], tb = preset.hybrid.tables[String(hb.R)]
    E.params = { d: p.d, a: p.a, b: p.b, g: p.g, w: p.w }; E.umax = UMAX
    this.orbit = preset.orbits.find(o => o.id === 'P1-C').samples
    this.lqrK = preset.orbits.find(o => o.id === 'P1-C').lqr_K   // the benchmark's tuned LQR (R = 10) for noise 0 and 0.01
    this.setNoise(0); E.setHybrid({ K: tb.K, P: tb.P, r: hb.r, r_exit: hb.r_exit })
    this.P = {
      terrain: link(gl, TERRAIN_VS, TERRAIN_FS), head: link(gl, HEAD_VS, HEAD_FS), line: link(gl, LINE_VS, LINE_FS),
      track: link(gl, TRACK_VS, TRACK_FS), mark: link(gl, QUAD_VS, MARK_FS), add: link(gl, QUAD_VS, ADD_FS), fade: link(gl, QUAD_VS, FADE_FS),
    }
    this.post = new Post(gl, E.quad)
    this.buildTrack()
    this.rate = 2; this.acc = 0; this.last = null; this.paused = false; this.time = 0; this.jolt = 0
    this.tilt = 0.8; this.track = 1; this.trackNow = 0
    this.sides = [0, 1].map(() => ({ locked: 0, inside: 0, lock: 0 })); this.t = 0
    this.epoch = 0; this.nextRead = 0; this.buf = new Float32Array(COUNT * 4)
    this.pbo = [0, 1].map(() => { const b = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.bufferData(gl.PIXEL_PACK_BUFFER, COUNT * 16, gl.STREAM_READ); return b })
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    this.setControllers('sac', 'hybrid'); this.resize(); this.seed(START)
  }
  buildTrack() {
    const gl = this.gl, O = this.orbit, L = O.length, W = 0.034, d = []
    const pt = i => { const [x, v] = O[(i + L) % L]; return [x * SX, v * SY, height(x, v) + 0.008] }
    for (let i = 0; i <= L; i++) {
      const a = pt(i - 1), b = pt(i + 1), c = pt(i), tx = b[0] - a[0], ty = b[1] - a[1], m = Math.hypot(tx, ty) || 1
      for (const s of [-1, 1]) d.push(c[0] - ty / m * W * s, c[1] + tx / m * W * s, c[2], i / L)
    }
    this.trackN = d.length / 4; this.trackVao = gl.createVertexArray(); gl.bindVertexArray(this.trackVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null)
  }
  setController(i, id) {
    const [mode, pol] = CONTROL[id], e = this.engine.ens[i]
    e.mode = MODES[mode]; e.policy = pol ? this.engine.pack(this.preset.sac_policies[pol]) : null
  }
  setControllers(a, b) { this.setController(0, a); this.setController(1, b) }
  setNoise(s) { this.engine.sigma = s; this.engine.setOrbit({ samples: this.orbit, lqr_K: this.lqrK }) }
  // Same cloud on both sides. The noise hash depends only on the particle and the step, so the kicks are identical too.
  seed(center, spread = 0.03, align = true) {
    if (align) this.engine.alignToPeriod()
    this.engine.seedDroplet(center[0], center[1], spread)
    this.epoch++; this.acc = 0; this.t = 0
    for (const s of this.sides) s.locked = s.inside = 0
    this.clearTrails()
  }

  // Tap -> the state (x, v) under the finger, found by marching the view ray down to the surface.
  pick(clientX, clientY) {
    const b = this.canvas.getBoundingClientRect(), px = (clientX - b.left) / b.width * this.w, py = (1 - (clientY - b.top) / b.height) * this.h
    const s = this.rects.findIndex(r => px >= r[0] && px <= r[0] + r[2] && py >= r[1] && py <= r[1] + r[3])
    if (s < 0) return null
    const r = this.rects[s], m = this.cams[s].inv, cx = (px - r[0]) / r[2] * 2 - 1, cy = (py - r[1]) / r[3] * 2 - 1
    const at = z => { const c = i => m[i] * cx + m[4 + i] * cy + m[8 + i] * z + m[12 + i], w = c(3); return [c(0) / w, c(1) / w, c(2) / w] }
    const A = at(-1), B = at(1), lo = (1.4 - A[2]) / (B[2] - A[2]), hi = (-0.4 - A[2]) / (B[2] - A[2])
    for (let i = 0; i <= 400; i++) {
      const t = lo + (hi - lo) * i / 400, q = [0, 1, 2].map(j => A[j] + t * (B[j] - A[j])), x = q[0] / SX, v = q[1] / SY
      if (q[2] <= height(x, v)) return Math.abs(x) < 1.9 && Math.abs(v) < 1.4 ? [x, v] : null
    }
    return null
  }

  resize() {
    const gl = this.gl, c = this.canvas, cw = Math.max(1, c.clientWidth), ch = Math.max(1, c.clientHeight)
    const s = Math.min(window.devicePixelRatio || 1, MAX_DPR, Math.sqrt(MAX_PIXELS / (cw * ch)))
    const w = Math.max(2, Math.round(cw * s)), h = Math.max(2, Math.round(ch * s))
    if (w === this.w && h === this.h) return
    this.w = c.width = w; this.h = c.height = h; this.px = s; this.free()
    const target = mip => {
      const tex = gl.createTexture(), fbo = gl.createFramebuffer()
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      if (mip) gl.generateMipmap(gl.TEXTURE_2D)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
      return { tex, fbo }
    }
    this.trail = target(true); this.scene = target(false); this.post.resize(w, h)
    const stack = w < h * 0.9                                                 // phones: one above the other
    this.stack = stack
    const f = Math.round(FOOT * s), m = (h - f) >> 1                          // css: .h-side.b uses the same split
    this.rects = stack ? [[0, f + m, w, h - f - m], [0, f, w, m]] : [[0, 0, w >> 1, h], [w >> 1, 0, w - (w >> 1), h]]
    this.cams = this.rects.map(r => { const a = r[2] / r[3]; const c = camera(a, this.tilt, 3.05 * Math.max(1, 1.16 / a))
      for (let i = 0; i < 4; i++) c.vp[i * 4 + 1] -= (stack ? 0.16 : 0.13) * c.vp[i * 4 + 3]   // leave room for the numbers above
      return { ...c, inv: invert(c.vp) } })
    this.clearTrails(); this.stale = true
  }
  clearTrails() { const gl = this.gl; if (!this.trail) return; gl.bindFramebuffer(gl.FRAMEBUFFER, this.trail.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null) }

  quad() { this.gl.bindVertexArray(this.engine.quad); this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4) }
  // Fade the trails, then add both swarms at their current states. With parts > 1 only one share of each swarm is drawn, that much brighter.
  splat(boost, part = 0, parts = 1) {
    const gl = this.gl, E = this.engine, P = this.P, size = Math.floor(COUNT / parts)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.trail.fbo); gl.viewport(0, 0, this.w, this.h)
    gl.enable(gl.BLEND); gl.useProgram(P.fade.p); gl.blendColor(0.88, 0.88, 0.88, 1); gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR); this.quad()
    gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(E.pointsVao)
    this.rects.forEach((r, s) => {
      const e = E.ens[s]; gl.viewport(...r)
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, e.tex[1 - e.cur]); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.tex[e.cur])
      for (const [Q, gain, mode, m] of [[P.line, 0.075, gl.LINES, 2], [P.head, 0.013, gl.POINTS, 1]]) {
        gl.useProgram(Q.p); gl.uniform1i(Q.u.uCur, 0); gl.uniform1i(Q.u.uPrev, 1); gl.uniformMatrix4fv(Q.u.uVP, false, this.cams[s].vp)
        gl.uniform2f(Q.u.uRes, r[2], r[3]); gl.uniform1f(Q.u.uPx, 3 * this.px); gl.uniform1f(Q.u.uGain, gain * boost * parts); gl.drawArrays(mode, part * size * m, size * m)
      }
    })
    gl.disable(gl.BLEND)
  }
  // Jump ahead without drawing.
  skip(periods) { this.engine.advance(Math.round(periods * STEPS / PER_DRAW), [0, 1]); this.stale = true }

  frame(now) {
    const gl = this.gl, E = this.engine, P = this.P
    const dt = this.last === null ? 0 : Math.min(0.1, Math.max(0, (now - this.last) / 1000)); this.last = now
    if (!this.paused) { this.acc += dt * this.rate * STEPS / PER_DRAW; this.time += dt }
    const n = Math.min(8, Math.floor(this.acc)); this.acc = Math.min(1, this.acc - n)   // a slow GPU runs slower instead of falling behind
    const quad = () => this.quad()
    for (let i = 0; i < n; i++) {
      E.advance(1, [0, 1])
      this.splat(1, i, n)
    }
    if (!n && this.stale) this.splat(5)                 // paused: a resize wiped the picture, so draw the swarm once
    if (n || this.stale) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.trail.tex); gl.generateMipmap(gl.TEXTURE_2D) }
    this.stale = false
    this.t = (E.k - E.ens[0].kSeed) / STEPS
    this.readStats(now)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo); gl.viewport(0, 0, this.w, this.h)
    gl.clearColor(0.0012, 0.0016, 0.0024, 1); gl.clear(gl.COLOR_BUFFER_BIT)
    this.trackNow += (this.track - this.trackNow) * (1 - Math.exp(-dt * 3))
    const kp = E.k % this.orbit.length, [ox, ov] = this.orbit[kp]
    this.rects.forEach((r, s) => {
      const cam = this.cams[s], S = this.sides[s]
      S.lock += (S.locked - S.lock) * (1 - Math.exp(-dt * 5))
      gl.viewport(...r); gl.enable(gl.SCISSOR_TEST); gl.scissor(...r)
      gl.useProgram(P.terrain.p); gl.bindVertexArray(E.pointsVao); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.trail.tex)
      gl.uniform1i(P.terrain.u.uGlow, 0); gl.uniformMatrix4fv(P.terrain.u.uVP, false, cam.vp); gl.uniform3f(P.terrain.u.uEye, ...cam.eye)
      gl.uniform4f(P.terrain.u.uRect, r[0] / this.w, r[1] / this.h, r[2] / this.w, r[3] / this.h)
      gl.drawArrays(gl.TRIANGLES, 0, 6 * NX * NY)
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE)
      gl.useProgram(P.track.p); gl.bindVertexArray(this.trackVao); gl.uniformMatrix4fv(P.track.u.uVP, false, cam.vp)
      gl.uniform1f(P.track.u.uPhase, kp / this.orbit.length); gl.uniform1f(P.track.u.uLock, S.lock); gl.uniform1f(P.track.u.uOn, this.trackNow); gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.trackN)
      gl.useProgram(P.mark.p); const c = project(cam.vp, ox * SX, ov * SY, height(ox, ov) + 0.012)
      gl.uniform2f(P.mark.u.uC, c[0] / 2 + 0.5, c[1] / 2 + 0.5); gl.uniform2f(P.mark.u.uRes, r[2], r[3]); gl.uniform1f(P.mark.u.uRad, 0.022 * Math.min(r[2], r[3])); gl.uniform1f(P.mark.u.uLock, S.lock); gl.uniform1f(P.mark.u.uOn, this.trackNow)
      quad(); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST)
    })
    gl.viewport(0, 0, this.w, this.h); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE)
    gl.useProgram(P.add.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.trail.tex); gl.uniform1i(P.add.u.uTex, 0); quad()
    gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.post.render(this.scene.tex, { time: now / 1000 })
  }
  readStats(now) {   // both sides, about 6 times a second, without stalling the GPU
    const gl = this.gl, E = this.engine, q = this.pending
    if (q) {
      const st = gl.clientWaitSync(q.sync, 0, 0)
      if (st === gl.TIMEOUT_EXPIRED) return
      gl.deleteSync(q.sync); this.pending = null
      if (q.epoch !== this.epoch || st === gl.WAIT_FAILED) return
      this.pbo.forEach((b, s) => {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.buf)
        let l = 0, m = 0
        for (let i = 2; i < this.buf.length; i += 4) { if (this.buf[i] >= HOLD) l++; if (this.buf[i] >= 1) m++ }
        this.sides[s].locked = l / COUNT; this.sides[s].inside = m / COUNT
      })
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    } else if (now >= this.nextRead) {
      this.nextRead = now + 160
      this.pbo.forEach((b, s) => {
        const e = E.ens[s]; gl.bindFramebuffer(gl.FRAMEBUFFER, e.fbo[e.cur])
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, e.tex[e.cur], 0); gl.readBuffer(gl.COLOR_ATTACHMENT0)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.readPixels(0, 0, SIDE, SIDE, gl.RGBA, gl.FLOAT, 0)
      })
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      this.pending = { sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), epoch: this.epoch }; gl.flush()
    }
  }
  free() { for (const t of [this.trail, this.scene]) if (t) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fbo) } this.trail = this.scene = null }
  destroy() { this.free(); for (const k in this.P) this.gl.deleteProgram(this.P[k].p); this.pbo.forEach(b => this.gl.deleteBuffer(b)); for (const e of this.engine.ens) e.tex.forEach(t => this.gl.deleteTexture(t)) }
}
