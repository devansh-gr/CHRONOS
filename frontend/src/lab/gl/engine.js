import { QUAD_VS, STEP_FS, POINTS_VS, POINTS_FS, FADE_FS, COMPOSITE_FS, BASIN_FS } from './shaders.js'

export const SIDE = 256
export const COUNT = SIDE * SIDE
export const STEPS = 256           // RK4 steps per forcing period
export const PER_DRAW = 8          // RK4 steps per draw = SAC decision interval
export const TOL = 0.05
export const MODES = { NONE: 0, PYRAGAS: 1, LQR: 2, SAC: 3, HYBRID: 4 }

function compile(gl, type, src) {
  const s = gl.createShader(type)
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
  return s
}
function program(gl, vs, fs) {
  const p = gl.createProgram()
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs))
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p))
  const loc = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '')
    loc[name] = gl.getUniformLocation(p, name)
  }
  return { p, loc }
}
function tex(gl, w, h, fmt, data = null, filter) {
  const t = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, t)
  const [ifmt, f, ty] = fmt
  gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, f, ty, data)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter ?? gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter ?? gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return t
}

// One ensemble of 65,536 states with its own controller.
class Ensemble {
  constructor(gl, eng) {
    this.gl = gl
    this.eng = eng
    const F = [gl.RGBA32F, gl.RGBA, gl.FLOAT]
    this.tex = [tex(gl, SIDE, SIDE, F), tex(gl, SIDE, SIDE, F)]
    this.fbo = this.tex.map(() => gl.createFramebuffer())
    this.cur = 0
    this.mode = MODES.NONE
    this.policy = null   // packed SAC weights for this ensemble
    this.kSeed = 0
    this.hist = null     // [array0, array1] for Pyragas, D/4 layers each
    this.histD = 0
  }
  upload(data) {
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, this.tex[this.cur])
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, SIDE, gl.RGBA, gl.FLOAT, data)
    this.kSeed = this.eng.k
  }
  ensureHistory(D) {
    const gl = this.gl
    if (this.hist && this.histD === D) return
    this.freeHistory()
    this.histD = D
    this.hist = [0, 1].map(() => {
      const t = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t)
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32F, SIDE, SIDE, D / 4)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      return t
    })
  }
  freeHistory() {
    if (this.hist) this.hist.forEach(t => this.gl.deleteTexture(t))
    this.hist = null
    this.histD = 0
  }
}

export class Engine {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, alpha: false })
    if (!gl) throw new Error('WebGL2 is not available in this browser')
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float is required (float render targets)')
    this.gl = gl
    this.canvas = canvas
    this.k = 0
    this.params = { d: 0.3, a: -1, b: 1, g: 0.5, w: 1.2 }
    this.umax = 0.03
    this.sigma = 0
    this.kp = 1.0
    this.step = gl.createVertexArray()
    this.progs = {
      step: program(gl, QUAD_VS, STEP_FS),
      points: program(gl, POINTS_VS, POINTS_FS),
      fade: program(gl, QUAD_VS, FADE_FS),
      composite: program(gl, QUAD_VS, COMPOSITE_FS),
      basin: program(gl, QUAD_VS, BASIN_FS),
    }
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    for (const k of ['step', 'fade', 'composite', 'basin']) {
      const l = gl.getAttribLocation(this.progs[k].p, 'aPos')
      if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0) }
    }
    this.quad = vao
    this.pointsVao = gl.createVertexArray()
    this.ens = [new Ensemble(gl, this), new Ensemble(gl, this)]   // [controlled (or basin left), ghost (or basin right)]
    this.orbit = null
    this.orbitTex = null
    this.histFbo = gl.createFramebuffer()
    this.acc = null
    this.accFbo = gl.createFramebuffer()
    this.resize()
  }

  resize() {
    const gl = this.gl
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), h = Math.max(1, Math.round(this.canvas.clientHeight * dpr))
    if (this.canvas.width === w && this.canvas.height === h && this.acc) return
    this.canvas.width = w
    this.canvas.height = h
    if (this.acc) gl.deleteTexture(this.acc)
    this.acc = tex(gl, w, h, [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], null, gl.LINEAR)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.accFbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.acc, 0)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    this.dpr = dpr
  }

  // Phase-plane window: v in [-vr, vr] fills the height, x gets the same scale across the width.
  view(vr = 2.2) {
    const aspect = this.canvas.width / this.canvas.height
    return { cx: 0, cv: 0, sx: 1 / (vr * aspect), sv: 1 / vr, xr: vr * aspect, vr }
  }

  setOrbit(orb) {
    const gl = this.gl
    this.orbit = orb
    const L = orb.samples.length
    const data = new Float32Array(L * 4)
    for (let i = 0; i < L; i++) {
      data[4 * i] = orb.samples[i][0]; data[4 * i + 1] = orb.samples[i][1]
      data[4 * i + 2] = orb.lqr_K[i][0]; data[4 * i + 3] = orb.lqr_K[i][1]
    }
    if (this.orbitTex) gl.deleteTexture(this.orbitTex)
    this.orbitTex = tex(gl, L, 1, [gl.RGBA32F, gl.RGBA, gl.FLOAT], data)
  }

  setHybrid(h) {
    const gl = this.gl
    this.hybrid = h
    if (this.hybTex) gl.deleteTexture(this.hybTex)
    this.hybTex = null
    if (!h) return
    const L = h.K.length, data = new Float32Array(L * 8)
    for (let i = 0; i < L; i++) {
      data.set([h.K[i][0], h.K[i][1], h.P[i][0], h.P[i][1]], 4 * i)
      data[4 * (L + i)] = h.P[i][2]
    }
    this.hybTex = tex(gl, L, 2, [gl.RGBA32F, gl.RGBA, gl.FLOAT], data)
  }

  // Packs exported actor weights into the texel layout the shader reads (cached on the weights object).
  pack(w) {
    if (!w) return null
    if (w._packed) return w._packed
    const d = new Float32Array(345 * 4), W1 = d.subarray(0, 256), W2 = d.subarray(288, 1312), W3 = d.subarray(1344, 1376)
    for (let n = 0; n < 32; n++) {
      for (let i = 0; i < 6; i++) W1[n * 8 + i] = w.W1[n][i]
      for (let i = 0; i < 32; i++) W2[n * 32 + i] = w.W2[n][i]
      W3[n] = w.W3[0][n]
    }
    d.set(w.b1, 256); d.set(w.b2, 1312); d[1376] = w.b3[0]
    return (w._packed = d)
  }

  netTex(d) {
    const gl = this.gl, m = (this.nets ||= new Map())
    if (!m.has(d)) m.set(d, tex(gl, 345, 1, [gl.RGBA32F, gl.RGBA, gl.FLOAT], d))
    return m.get(d)
  }

  // Seeds: Float32Array RGBA per state (x, v, 0, id), uploaded into both ensembles.
  seed(fill, both = true) {
    const data = new Float32Array(COUNT * 4)
    for (let i = 0; i < COUNT; i++) {
      const [x, v] = fill(i)
      data[4 * i] = x; data[4 * i + 1] = v; data[4 * i + 2] = 0; data[4 * i + 3] = 0
    }
    this.ens[0].upload(data)
    if (both) this.ens[1].upload(data)
    this.clearInk()
  }
  seedDroplet(x0, v0, eps) {
    let s = 12345
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    this.seed(() => {
      const r = eps * Math.sqrt(rnd()), th = 2 * Math.PI * rnd()
      return [x0 + r * Math.cos(th), v0 + r * Math.sin(th)]
    })
  }
  seedGrid() {
    this.alignToPeriod()
    this.seed(i => [-2 + 4 * ((i % SIDE) + 0.5) / SIDE, -2 + 4 * (Math.floor(i / SIDE) + 0.5) / SIDE])
  }
  // Uniform box, then free flow for `periods` so every state sits on the attractor.
  seedAttractor(periods = 60) {
    let s = 777
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    this.alignToPeriod()
    const modes = this.ens.map(e => e.mode)
    this.ens.forEach(e => { e.mode = MODES.NONE })
    this.seed(() => [-1.5 + 3 * rnd(), -1 + 2 * rnd()])
    for (let i = 0; i < periods * STEPS / PER_DRAW; i++) this.advance(1, [0])
    this.copyEnsemble(0, 1)
    this.ens.forEach((e, i) => { e.mode = modes[i]; e.kSeed = this.k })
    this.resetCapture()
  }
  alignToPeriod() {
    const r = this.k % STEPS
    if (r) this.k += STEPS - r     // phase 0 without integrating: states are reseeded right after
  }
  copyEnsemble(from, to) {
    const gl = this.gl
    const a = this.ens[from], b = this.ens[to]
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, a.fbo[a.cur])
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a.tex[a.cur], 0)
    gl.bindTexture(gl.TEXTURE_2D, b.tex[b.cur])
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, SIDE, SIDE)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
  }
  resetCapture() {
    for (const e of this.ens) {
      const d = this.read(e)
      for (let i = 0; i < COUNT; i++) d[4 * i + 2] = 0
      e.upload(d)
    }
  }

  // Advance `draws` x 8 RK4 steps. `which` selects ensembles to integrate.
  advance(draws, which = [0, 1]) {
    const gl = this.gl
    const P = this.progs.step, L = P.loc
    const { d, a, b, g, w } = this.params
    const T = 2 * Math.PI / w, h = T / STEPS
    gl.useProgram(P.p)
    gl.bindVertexArray(this.quad)
    gl.viewport(0, 0, SIDE, SIDE)
    gl.disable(gl.BLEND)
    gl.uniform1f(L.uD, d); gl.uniform1f(L.uA, a); gl.uniform1f(L.uB, b); gl.uniform1f(L.uG, g); gl.uniform1f(L.uOmega, w)
    gl.uniform1f(L.uH, h); gl.uniform1f(L.uUmax, this.umax); gl.uniform1f(L.uSigma, this.sigma)
    gl.uniform1f(L.uKp_gain, this.kp); gl.uniform1f(L.uTol, TOL)
    let loaded = null
    if (this.hybrid) { gl.uniform1f(L.uR2in, this.hybrid.r ** 2); gl.uniform1f(L.uR2out, this.hybrid.r_exit ** 2) }
    gl.uniform1i(L.uHyb, 3); gl.uniform1i(L.uNet, 4)
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.hybTex)
    const Lo = this.orbit ? this.orbit.samples.length : STEPS
    gl.uniform1i(L.uL, Lo)
    gl.uniform1i(L.uState, 0); gl.uniform1i(L.uOrbit, 1); gl.uniform1i(L.uHist, 2)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.orbitTex)
    for (let n = 0; n < draws; n++) {
      gl.uniform1i(L.uKo, this.k % Lo)
      gl.uniform1i(L.uKp, this.k % STEPS)
      gl.uniform1ui(L.uKn, this.k >>> 0)
      for (const i of which) {
        const e = this.ens[i]
        let mode = e.mode
        if ((mode === MODES.LQR || mode === MODES.SAC || mode === MODES.PYRAGAS) && !this.orbitTex) mode = MODES.NONE
        if ((mode === MODES.SAC || mode === MODES.HYBRID) && !e.policy) mode = MODES.NONE
        if (mode === MODES.HYBRID && !this.hybTex) mode = MODES.NONE
        if ((mode === MODES.SAC || mode === MODES.HYBRID) && loaded !== e.policy) {
          gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.netTex(e.policy))
          loaded = e.policy
        }
        gl.uniform1i(L.uMode, mode)
        const dst = 1 - e.cur
        gl.bindFramebuffer(gl.FRAMEBUFFER, e.fbo[dst])
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, e.tex[dst], 0)
        let bufs = [gl.COLOR_ATTACHMENT0]
        if (mode === MODES.PYRAGAS) {
          const D = Lo
          e.ensureHistory(D)
          const win = Math.floor(this.k / D), slot = this.k % D
          gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, e.hist[win % 2], 0, slot / 4)
          gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, e.hist[win % 2], 0, slot / 4 + 1)
          bufs = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, e.hist[(win + 1) % 2])
          gl.uniform1i(L.uSlot, slot)
          gl.uniform1i(L.uHistReady, this.k - e.kSeed >= D ? 1 : 0)
        } else {
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, null, 0)
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, null, 0)
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.dummyArray())
          gl.uniform1i(L.uHistReady, 0)
        }
        gl.drawBuffers(bufs)
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.tex[e.cur])
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        e.cur = dst
      }
      this.k += PER_DRAW
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }
  dummyArray() {
    if (this._dummy) return this._dummy
    const gl = this.gl
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32F, 1, 1, 1)
    return (this._dummy = t)
  }

  clearInk() {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.accFbo)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  // Ink: fade the accumulation, splat both ensembles, composite onto paper.
  render({ decay, ghost, strobe }) {
    const gl = this.gl
    this.resize()
    const V = this.view()
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.accFbo)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.bindVertexArray(this.quad)
    gl.enable(gl.BLEND)
    gl.useProgram(this.progs.fade.p)
    gl.blendColor(decay[0], decay[1], decay[2], 1)   // per-ink fade: carbon, vermilion, ghost
    gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.blendFunc(gl.ONE, gl.ONE)
    const P = this.progs.points
    gl.useProgram(P.p)
    gl.bindVertexArray(this.pointsVao)
    gl.uniform4f(P.loc.uView, V.cx, V.cv, V.sx, V.sv)
    gl.uniform1f(P.loc.uSize, Math.max(1, this.dpr * 0.9))
    gl.uniform1i(P.loc.uState, 0)
    const w = strobe ? 0.5 : 0.09
    for (const [i, isGhost] of ghost ? [[1, true], [0, false]] : [[0, false]]) {
      const e = this.ens[i]
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.tex[e.cur])
      gl.uniform1i(P.loc.uGhost, isGhost ? 1 : 0)
      gl.uniform1f(P.loc.uWeight, w)
      gl.uniform1f(P.loc.uVermWeight, strobe ? 0.5 : 0.02)
      gl.drawArrays(gl.POINTS, 0, COUNT)
    }
    gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    const C = this.progs.composite
    gl.useProgram(C.p)
    gl.bindVertexArray(this.quad)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.acc)
    gl.uniform1i(C.loc.uAcc, 0)
    gl.uniform4f(C.loc.uView, V.cx, V.cv, V.sx, V.sv)
    gl.uniform1f(C.loc.uA, this.params.a); gl.uniform1f(C.loc.uB, this.params.b)
    gl.uniform3f(C.loc.uGain, 1.6, 1.4, 1.1)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  renderBasin(split, elapsed, hold) {
    const gl = this.gl
    this.resize()
    const V = this.view()
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    const B = this.progs.basin
    gl.useProgram(B.p)
    gl.bindVertexArray(this.quad)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.ens[0].tex[this.ens[0].cur])
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.ens[1].tex[this.ens[1].cur])
    gl.uniform1i(B.loc.uLeft, 0); gl.uniform1i(B.loc.uRight, 1)
    gl.uniform4f(B.loc.uView, V.cx, V.cv, V.sx, V.sv)
    gl.uniform1f(B.loc.uSplit, split); gl.uniform1f(B.loc.uElapsed, elapsed); gl.uniform1f(B.loc.uHold, hold)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  read(e) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, e.fbo[e.cur])
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, e.tex[e.cur], 0)
    gl.readBuffer(gl.COLOR_ATTACHMENT0)
    const out = new Float32Array(COUNT * 4)
    gl.readPixels(0, 0, SIDE, SIDE, gl.RGBA, gl.FLOAT, out)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return out
  }

  // Fraction of states held inside tolerance for at least `hold` steps.
  stats(hold = STEPS) {
    return this.ens.map(e => {
      const d = this.read(e)
      let c = 0
      for (let i = 0; i < COUNT; i++) if (d[4 * i + 2] >= hold) c++
      return c / COUNT
    })
  }
}
