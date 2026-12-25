// One strip, one hand on it. All physics is Lane.step() from sim.js; for a person only the choice of push is replaced. No drawing in here.
import { Lane, N, LOCK, HOLD, rng } from '../../sim.js'
export { N, LOCK }
export const FULL = 1.7, SLOW = FULL / 6                // beats a second
export const FREE = 8 * N, GOAL = 5, RUN = 8            // control changes hands at this step; beats that count on the rest of the page; length of a run
export const SHAKE = FREE + 3 * N, NOISE = 0.01         // from here to the end everyone gets the same random kicks, as strong as the hero's
const SEED = 8, TAIL = 0.6                              // the one start everybody gets; beats shown after the strip is lost

// The example's pushes: sees only the gap on the paper, 0.35 s late, misjudges it by up to 2 px, and its arm needs 0.1 s to follow.
function simulatedPlayer(ctx) {
  const late = Math.round(0.35 * SLOW * N), lag = 1 / (0.1 * SLOW * N), blink = Math.round(0.15 * SLOW * N), seen = []
  let u = 0, slip = 0, s = 11
  return l => {
    seen.push(l.x[0] - ctx.orbit[l.k % N][0])
    if (l.k % blink === 0) { s = (s * 1103515245 + 12345) & 0x7fffffff; slip = (s / 0x7fffffff - 0.5) * 0.025 }
    u += (Math.max(-1, Math.min(1, -(seen[Math.max(0, seen.length - 1 - late)] + slip) / LOCK)) - u) * lag
    return u
  }
}

export class Try {
  // kicks: seed of the shake; the same number gives everybody the same kicks.
  // who: 'you' | 'example' | 'none' | 'sac' | 'hybrid'. lead: beats still to run before control changes hands.
  constructor(ctx, who, kicks, lead = 0) {
    this.who = who; this.ctx = ctx; this.push = 0; this.lost = null; this.speed = false; this.sum = 0; this.hist = []; this.free = false
    // AI + math holds the strip under tiny kicks first, so every try starts from the same state, slightly off target.
    this.lane = new Lane(ctx, 'hybrid', [ctx.orbit[0][0]], [ctx.orbit[0][1]], 0.006, SEED); this.kick = 0; this.kicks = kicks
    while (this.lane.k < FREE - Math.round(lead * N)) this.step()
  }
  step() {
    const l = this.lane
    if (l.k === FREE) {
      this.free = true; l.sigma = 0; const { n } = rng(this.kicks); l.rand = { n: () => { const z = n(); this.kick = l.sigma * Math.sqrt(2 * Math.PI / this.ctx.prm.w / N) * z; return z } }   // kick: the real one, for the frame
      if (this.who === 'sac' || this.who === 'hybrid') l.ctrl = this.who
      else { const hand = this.who === 'example' ? simulatedPlayer(this.ctx) : () => this.push; l.force = () => { l.u[0] = this.ctx.umax * Math.max(-1, Math.min(1, hand(l))) } }
    }
    if (l.k === SHAKE) l.sigma = NOISE
    l.step()
    if (this.free && this.lost === null) { this.sum += l.err[0]; if (l.err[0] >= LOCK) { this.lost = l.k; const [x, v] = this.ctx.orbit[l.k % N]; this.speed = Math.abs(l.v[0] - v) > Math.abs(l.x[0] - x) } }
    this.hist.push({ k: l.k, x: l.x[0], u: this.free ? l.u[0] / this.ctx.umax : 0, kick: this.kick, on: l.streak[0] >= HOLD })
  }
  get beats() { return Math.max(0, (this.lost ?? this.lane.k) - FREE) / N }
  get gap() { return this.sum / Math.max(1, (this.lost ?? this.lane.k) - FREE) }   // average distance from the target while on it
  get done() { return this.lost !== null ? this.lane.k - this.lost > TAIL * N : this.beats >= RUN }
}
// Beats held by the others, from the same start under the same kicks.
export const others = (ctx, kicks) => Object.fromEntries(['none', 'sac', 'hybrid'].map(who => { const t = new Try(ctx, who, kicks); while (!t.done) t.step(); return [who, t.beats] }))

// How typical one result is: the same start under many other shakes, a few steps at a time so the page stays smooth.
export class Odds {
  constructor(ctx, count) {
    const { lane } = new Try(ctx, 'none', 0), all = v => Array(count).fill(v)
    this.count = count; this.sides = ['sac', 'hybrid'].map(c => { const l = new Lane(ctx, c, all(lane.x[0]), all(lane.v[0]), 0, 20261224); l.k = lane.k; l.inside.fill(lane.inside[0]); l.off = new Uint8Array(count); return l })
  }
  step(n) {
    for (const l of this.sides) for (let i = 0; i < n && l.k < FREE + RUN * N; i++) { if (l.k === SHAKE) l.sigma = NOISE; l.step(); for (let j = 0; j < this.count; j++) if (l.err[j] >= LOCK) l.off[j] = 1 }
    return this.sides[1].k >= FREE + RUN * N
  }
  get slipped() { return this.sides.map(l => l.off.reduce((a, b) => a + b, 0)) }
}
