// Does the math win only because it corrects 256 times a beat and the AI 32? Reruns the test and the shake with equal rates.
// node launch/update_rate.mjs test     node launch/update_rate.mjs hold     (each under two minutes)
import { Lane, N, context } from '../frontend/src/sim.js'
import fs from 'fs'
const P = JSON.parse(fs.readFileSync(new URL('../frontend/public/preset_default.json', import.meta.url))), C = context(P), S0 = C.orbit[0]
const [part] = process.argv.slice(2)
class Slow extends Lane {   // every controller may only change its push every R steps; R=1 lets the AI act every step
  force() { const { orbit, lqrK, hyb, umax } = this.ctx, i = this.k % N
    if (this.R === 8) { if (this.k % 8 === 0) super.force(); return }
    if (this.R === 1 && this.ctrl === 'sac') { const [xs, vs] = orbit[i], ph = 2 * Math.PI * i / N, sp = Math.sin(ph), cp = Math.cos(ph); for (let j = 0; j < this.m; j++) this.u[j] = umax * this.policy([this.x[j], this.v[j], sp, cp, this.x[j] - xs, this.v[j] - vs]); return }
    super.force() } }
const mk = (c, x, v, s, seed, R) => { const L = new Slow(C, c, x, v, s, seed); L.R = R; return L }
const cases = [['lqr', 0, 'math, 256 a beat'], ['lqr', 8, 'math, 32 a beat'], ['hybrid', 0, 'AI + math, 256'], ['hybrid', 8, 'AI + math, 32'], ['sac', 0, 'AI, 32 a beat'], ['sac', 1, 'AI, 256 a beat']]
if (part === 'hold') { const M = 2000; console.log('HOLD % after 12-beat shake at 0.01 / 0.014 / 0.02')
  for (const [c, R, n] of cases) { const r = []; for (const s of [.01, .014, .02]) { const L = mk(c, Array(M).fill(S0[0]), Array(M).fill(S0[1]), 0, 7, R); while (L.k < 12 * N) L.step(); L.sigma = s; while (L.k < 24 * N) L.step(); r.push((100 * L.locked).toFixed(1)) } console.log(' ', n.padEnd(18), r.join('  ')) } }
else { const A = P.attractor_section_phase0.slice(0, 1000); console.log('TEST % of 1000 starts, 25 beats, noise 0 / 0.01 / 0.02 (this rng, not the published run)')
  for (const [c, R, n] of cases) { const r = []; for (const s of [0, .01, .02]) { const L = mk(c, A.map(a => a[0]), A.map(a => a[1]), s, 9, R); while (L.k < 25 * N) L.step(); r.push((100 * L.locked).toFixed(1)) } console.log(' ', n.padEnd(18), r.join('  ')) } }
