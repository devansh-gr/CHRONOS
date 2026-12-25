// Renderer-free physics for the two-sided demo: same starts and same kicks on both sides, benchmark lock rule. No drawing in here.
import { Engine, MODES, COUNT, SIDE, STEPS, PER_DRAW, TOL } from '../lab/gl/engine.js'
export { COUNT, SIDE, STEPS, PER_DRAW, TOL }
export const HOLD = 5 * STEPS, FULL = 0.9995, START = [-0.517, 0.466]
const CTRL = { none: ['NONE'], lqr: ['LQR'], sac: ['SAC', 'SAC_CLEAN_0.03'], robust: ['SAC', 'SAC_ROBUST_0.03'], hybrid: ['HYBRID', 'SAC_CLEAN_0.03'] }
export const pct = v => Math.round(100 * v)   // nearest whole percent, the same for both sides

export class Duel {
  constructor(canvas, preset, { left = 'sac', right = 'hybrid', noise = 0.01, chaosT = 5, gather = 2.6, fast = 8, run = 1.7, auto = true } = {}) {
    Object.assign(this, { preset, left, right, noise, chaosT, gather, fast, run, auto })
    const E = this.engine = new Engine(canvas); this.gl = E.gl
    const p = preset.params, hb = preset.hybrid.by_u_max['0.03'], tb = preset.hybrid.tables[String(hb.R)], o = preset.orbits.find(q => q.id === 'P1-C')
    E.params = { d: p.d, a: p.a, b: p.b, g: p.g, w: p.w }; E.umax = 0.03; E.sigma = 0
    this.orbit = o.samples                       // 256 [x, v] points of the target, index = step within the period
    E.setOrbit({ samples: this.orbit, lqr_K: o.lqr_K }); E.setHybrid({ K: tb.K, P: tb.P, r: hb.r, r_exit: hb.r_exit })
    this.sides = [0, 1].map(() => ({ locked: 0, inside: 0 })); this.cpu = [0, 1].map(() => new Float32Array(COUNT * 4))
    this.acc = 0; this.last = null; this.paused = false; this.restart(START)
  }
  set(i, id) { const [m, pol] = CTRL[id], e = this.engine.ens[i]; e.mode = MODES[m]; e.policy = pol ? this.engine.pack(this.preset.sac_policies[pol]) : null }
  // phase: 'chaos' (no control) -> 'gather' (control on, fast-forward) -> 'locked' (right side fully locked). shaking is separate.
  restart(c = this.start, spread = 0.03) {
    this.start = c; this.engine.sigma = 0; this.engine.alignToPeriod(); this.engine.seedDroplet(c[0], c[1], spread); this.begin()
  }
  // Or start from 65,536 states spread over the whole attractor (already chaotic, so no chaos phase needed: pass chaosT 0).
  restartAttractor(T = 60) { this.start = null; this.engine.sigma = 0; this.engine.seedAttractor(T); this.begin() }
  begin() { this.t = 0; this.k0 = this.engine.k; this.acc = 0; this.idle = 0; this.phase = 'chaos'; this.shaking = false; this.touched = false; this.rate = this.gather; this.set(0, 'none'); this.set(1, 'none'); this.sides.forEach(s => { s.locked = s.inside = 0 }) }
  setLeft(id) { this.left = id; this.start ? this.restart() : this.restartAttractor(); this.touched = true }
  shake(on, byUser = true) { if (byUser) this.touched = true; if (on && this.phase === 'chaos') return; this.shaking = on; this.engine.sigma = on ? this.noise : 0; if (on) this.phase = 'locked', this.rate = this.run }
  get step() { return this.engine.k % STEPS }                   // index into this.orbit
  tex(i) { const e = this.engine.ens[i]; return e.tex[e.cur] }          // RGBA32F 256x256: x, v, streak (steps inside 0.05), effort
  prevTex(i) { const e = this.engine.ens[i]; return e.tex[1 - e.cur] }  // the same, 8 steps earlier
  // Call once per animation frame. onStep(i, n) runs after each 8-step advance, for trails. Returns the number of advances.
  frame(now, onStep) {
    const dt = this.last === null ? 0 : Math.min(0.1, Math.max(0, (now - this.last) / 1000)); this.last = now
    if (this.paused) return 0
    if (this.phase === 'chaos' && this.t >= this.chaosT) { this.phase = 'gather'; this.set(0, this.left); this.set(1, this.right) }
    if (this.phase === 'gather') {
      this.rate = Math.min(this.fast, this.rate + 1.4 * dt)
      if (this.sides[1].locked >= FULL || this.t > this.chaosT + 90) { this.phase = 'locked'; this.rate = this.run; this.idle = 0 }
    }
    if (this.phase === 'locked' && this.auto && !this.touched) {   // presses its own button until someone interacts
      this.idle += dt
      if (!this.shaking && this.idle > 1.2 && this.idle < 1.6) this.shake(true, false)
      if (this.shaking && this.idle > 5) this.shake(false, false)
      if (this.idle > 15) this.idle = 0
    }
    this.acc += dt * this.rate * STEPS / PER_DRAW
    const n = Math.min(8, Math.floor(this.acc)); this.acc = Math.min(1, this.acc - n)
    for (let i = 0; i < n; i++) { this.engine.advance(1, [0, 1]); onStep?.(i, n) }
    this.t = (this.engine.k - this.k0) / STEPS
    if (now >= (this.nextRead || 0)) { this.nextRead = now + 160; this.read() }
    return n
  }
  read() {   // copies both swarms to this.cpu[i] (4 floats a state) and updates the shares
    for (const i of [0, 1]) {
      const d = this.cpu[i] = this.engine.read(this.engine.ens[i]); let l = 0, m = 0
      for (let j = 2; j < d.length; j += 4) { if (d[j] >= HOLD) l++; if (d[j] >= 1) m++ }
      this.sides[i].locked = l / COUNT; this.sides[i].inside = m / COUNT
    }
  }
  // The real kick given to state 0 during the last n steps (same hash as the solver), in velocity units. 0 when nothing shakes.
  kick(n = PER_DRAW) { const E = this.engine; let s = 0; if (E.sigma) for (let i = 0; i < n; i++) s += gauss(E.k - n + i); return E.sigma * Math.sqrt(2 * Math.PI / E.params.w / STEPS) * s }
  destroy() { this.gl.getExtension('WEBGL_lose_context')?.loseContext() }
}
function gauss(k) {
  const u = Math.imul, c = 1013904223, m = 1664525; let x = c, y = c, z = (u(k, m) + c) >>> 0
  const mix = () => { x = (x + u(y, z)) >>> 0; y = (y + u(z, x)) >>> 0; z = (z + u(x, y)) >>> 0 }
  mix(); x = (x ^ x >>> 16) >>> 0; y = (y ^ y >>> 16) >>> 0; z = (z ^ z >>> 16) >>> 0; mix()
  return Math.sqrt(-2 * Math.log(Math.max(x / 4294967296, 1e-12))) * Math.cos(2 * Math.PI * y / 4294967296)
}
