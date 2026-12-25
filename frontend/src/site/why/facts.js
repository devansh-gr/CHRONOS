// Every number this section prints, computed from the preset with the exact controllers in sim.js.
import { Lane, N, HOLD, LOCK } from '../../sim.js'

const fill = (n, v) => Array(n).fill(v)
export const relax = (ctx, ctrl, n, seed, [x, v]) => { const L = new Lane(ctx, ctrl, fill(n, x), fill(n, v), 0, seed); L.streak.fill(HOLD); return L }

// The path the AI settles on with no shake, for one beat: state, offset from the target, push.
export function settle(ctx) {
  const L = new Lane(ctx, 'sac', [ctx.orbit[0][0]], [ctx.orbit[0][1]])
  for (let i = 0; i < 40 * N; i++) L.step()
  const state = [], off = [], push = []
  for (let i = 0; i < N; i++) { const o = ctx.orbit[i]; state.push([L.x[0], L.v[0]]); off.push([L.x[0] - o[0], L.v[0] - o[1]]); L.step(); push.push(L.u[0]) }
  const d = off.map(e => Math.hypot(...e)), mean = a => a.reduce((s, q) => s + q, 0) / a.length
  return { state, off, push, min: Math.min(...d), max: Math.max(...d), mean: mean(d), work: mean(push.map(Math.abs)) / ctx.umax, peak: Math.max(...push.map(Math.abs)) / ctx.umax }
}

// Control experiment, a quarter beat per call: the hybrid's own feedback, but told to hold the AI's settled path instead of the target.
class Displaced extends Lane {
  force() {
    const i = this.k % N, [k1, k2] = this.ctx.hyb.K[i], [xs, vs] = this.path.state[i], m = this.ctx.umax
    for (let j = 0; j < this.m; j++) this.u[j] = Math.max(-m, Math.min(m, this.path.push[i] - k1 * (this.x[j] - xs) - k2 * (this.v[j] - vs)))
  }
}
export function* displaced(ctx, path, beats, noise, n = 600) {
  const L = new Displaced(ctx, '', fill(n, path.state[0][0]), fill(n, path.state[0][1]), noise, 3)
  L.path = path; L.streak.fill(HOLD)
  for (let i = 0; i < beats * N; i++) { L.step(); if (i % 64 === 63) yield null }
  return L.locked
}

// Strips released all over the chaos under AI + math. Advances one beat per call, so the page never stalls; returns paths when done.
export function* arrivals(ctx, starts, beats = 25) {
  const n = starts.length, L = new Lane(ctx, 'hybrid', starts.map(s => s[0]), starts.map(s => s[1])), was = new Uint8Array(n), at = fill(n, -1), P = starts.map(() => [])
  for (let k = 0; k < beats * N; k++) {
    const [xs, vs] = ctx.orbit[k % N]
    for (let j = 0; j < n; j++) P[j].push([L.x[j] - xs, L.v[j] - vs])
    L.step()
    for (let j = 0; j < n; j++) { if (L.inside[j] && !was[j]) at[j] = k; was[j] = L.inside[j] }
    if (k % N === N - 1) yield null
  }
  const paths = P.map((p, j) => L.streak[j] >= HOLD && at[j] >= 0 && { out: p.slice(Math.max(0, at[j] - N), at[j] + 1), in: p.slice(at[j], at[j] + 3 * N), at: at[j] % N }).filter(Boolean)
  return { paths, phase: paths.map(p => p.at).sort((a, b) => a - b)[paths.length >> 1] }
}

export const oval = (P, r) => Array.from({ length: 121 }, (_, i) => { const t = i / 60 * Math.PI, c = Math.cos(t), s = Math.sin(t), q = r / Math.sqrt(P[0] * c * c + 2 * P[1] * c * s + P[2] * s * s); return [q * c, q * s] })
export { LOCK, HOLD, N }
