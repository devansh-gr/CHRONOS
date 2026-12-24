// Duffing ensemble with the backend's exact control laws (RK4, h = T/256, SAC held for 8 steps).
// Plain JS so the same file runs in the browser and in Node for parity checks.

export const N = 256, REPEAT = 8, LOCK = 0.05, HOLD = 5 * N   // locked = |e| < 0.05 held for 5 T, the benchmark rule

export function rng(seed) {
  let s = seed >>> 0
  const u = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) }
}

export function mlp(w) {
  const h1 = new Float64Array(w.b1.length), h2 = new Float64Array(w.b2.length)
  return o => {
    for (let j = 0; j < h1.length; j++) { let s = w.b1[j]; const r = w.W1[j]; for (let i = 0; i < 6; i++) s += r[i] * o[i]; h1[j] = Math.tanh(s) }
    for (let j = 0; j < h2.length; j++) { let s = w.b2[j]; const r = w.W2[j]; for (let i = 0; i < h1.length; i++) s += r[i] * h1[i]; h2[j] = Math.tanh(s) }
    let s = w.b3[0]; for (let i = 0; i < h2.length; i++) s += w.W3[0][i] * h2[i]
    return Math.tanh(s)
  }
}

// ctx: { prm: {d,a,b,g,w}, orbit: samples [[x,v]] (256), lqrK [[k1,k2]], hyb: {K, P, r, r_exit}, sac: weights, umax }
export class Lane {
  constructor(ctx, ctrl, x0, v0, sigma = 0, seed = 1) {
    this.ctx = ctx; this.ctrl = ctrl; this.sigma = sigma
    this.policy = ctx.sac ? mlp(ctx.sac) : null
    this.reset(x0, v0, seed)
  }
  reset(x0, v0, seed = 1) {
    const m = x0.length
    this.m = m; this.k = 0; this.rand = rng(seed)
    this.x = Float64Array.from(x0); this.v = Float64Array.from(v0)
    this.u = new Float64Array(m); this.usac = new Float64Array(m); this.inside = new Uint8Array(m)
    this.err = new Float64Array(m); this.streak = new Uint16Array(m); this.locked = 0
  }
  force() {
    const { orbit, lqrK, hyb, umax } = this.ctx, i = this.k % N, [xs, vs] = orbit[i]
    const c = this.ctrl, ph = 2 * Math.PI * i / N, sp = Math.sin(ph), cp = Math.cos(ph)
    const clip = u => Math.max(-umax, Math.min(umax, u))
    for (let j = 0; j < this.m; j++) {
      const ex = this.x[j] - xs, ev = this.v[j] - vs
      if (c === 'lqr') this.u[j] = clip(-(lqrK[i][0] * ex + lqrK[i][1] * ev))
      else if (c === 'sac' || c === 'hybrid') {
        if (this.k % REPEAT === 0) this.usac[j] = umax * this.policy([this.x[j], this.v[j], sp, cp, ex, ev])
        if (c === 'sac') this.u[j] = this.usac[j]
        else {
          const P = hyb.P[i], lev = P[0] * ex * ex + 2 * P[1] * ex * ev + P[2] * ev * ev
          this.inside[j] = this.inside[j] ? lev <= hyb.r_exit ** 2 : lev <= hyb.r ** 2
          this.u[j] = this.inside[j] ? clip(-(hyb.K[i][0] * ex + hyb.K[i][1] * ev)) : this.usac[j]
        }
      } else this.u[j] = 0
    }
  }
  step() {
    const { d, a, b, g, w } = this.ctx.prm, T = 2 * Math.PI / w, h = T / N, t = this.k * h
    this.force()
    const f = (t, x, v, u) => -d * v - a * x - b * x * x * x + g * Math.cos(w * t) + u
    const nz = this.sigma * Math.sqrt(h)
    for (let j = 0; j < this.m; j++) {
      const x = this.x[j], v = this.v[j], u = this.u[j]
      const k1x = v, k1v = f(t, x, v, u)
      const k2x = v + h / 2 * k1v, k2v = f(t + h / 2, x + h / 2 * k1x, v + h / 2 * k1v, u)
      const k3x = v + h / 2 * k2v, k3v = f(t + h / 2, x + h / 2 * k2x, v + h / 2 * k2v, u)
      const k4x = v + h * k3v, k4v = f(t + h, x + h * k3x, v + h * k3v, u)
      this.x[j] = x + h / 6 * (k1x + 2 * k2x + 2 * k3x + k4x)
      this.v[j] = v + h / 6 * (k1v + 2 * k2v + 2 * k3v + k4v) + (nz > 0 ? nz * this.rand.n() : 0)
    }
    this.k++
    const [xs, vs] = this.ctx.orbit[this.k % N]
    let locked = 0
    for (let j = 0; j < this.m; j++) {
      this.err[j] = Math.hypot(this.x[j] - xs, this.v[j] - vs)
      this.streak[j] = this.err[j] < LOCK ? Math.min(this.streak[j] + 1, 65535) : 0
      if (this.streak[j] >= HOLD) locked++
    }
    this.locked = locked / this.m
  }
}

export function context(preset, umax = 0.03) {
  const o = preset.orbits.find(o => o.id === 'P1-C'), p = preset.params
  const hb = preset.hybrid.by_u_max['0.03'], tb = preset.hybrid.tables[String(hb.R)]
  return {
    prm: { d: p.d, a: p.a, b: p.b, g: p.g, w: p.w }, umax,
    orbit: o.samples, lqrK: o.lqr_K, mu: o.mu_real || o.mu,
    hyb: { K: tb.K, P: tb.P, r: hb.r, r_exit: hb.r_exit },
    sac: preset.sac_policies['SAC_CLEAN_0.03'],
  }
}

// Demo start: 100 states in a Gaussian cluster (spread 0.03) around an attractor point, picked offline so the
// 100-state race lands near the 1,000-state benchmark (search over 375 attractor section points).
export const DEMO = { center: [-0.517, 0.466], spread: 0.03, count: 100, seed: 5, noiseSeed: 11 }
export function cluster({ center, spread, count, seed } = DEMO) {
  const r = rng(seed), x0 = [], v0 = []
  for (let j = 0; j < count; j++) { x0.push(center[0] + spread * r.n()); v0.push(center[1] + spread * r.n()) }
  return [x0, v0]
}
