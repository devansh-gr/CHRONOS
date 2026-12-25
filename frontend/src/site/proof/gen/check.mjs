// Cross-check of ../survival.json with the CPU code in src/sim.js: 64-bit, its own random numbers, 8,000 strips a cell.
//   node src/site/proof/gen/check.mjs
import { readFileSync } from 'node:fs'
import { Lane, context, cluster, DEMO, N, HOLD } from '../../../sim.js'
const root = new URL('../../../../', import.meta.url), ctx = context(JSON.parse(readFileSync(new URL('public/preset_default.json', root))))
const S = JSON.parse(readFileSync(new URL('../survival.json', import.meta.url))), M = 8000, AFTER = S.settings.after_beats
const CELLS = { sac: [[.004, 4], [.006, 3], [.01, 1], [.01, 2], [.01, 7], [.014, 2], [.02, 1], [.006, 12], [.01, 12]], lqr: [[.01, 7], [.012, 5], [.014, 7], [.016, 3], [.02, 2], [.02, 7], [.024, 1], [.03, 1], [.01, 12]], hybrid: [[.01, 7], [.01, 12], [.014, 7], [.018, 7], [.02, 3], [.02, 12], [.024, 4], [.026, 2], [.03, 1]], lqr_stiff: [[.01, 12], [.014, 7], [.018, 7], [.02, 3], [.024, 4], [.03, 1]] }
const [x0, v0] = cluster({ ...DEMO, count: 60 })
let seed = 1000, worst = 0
const stiff = { ...ctx, lqrK: ctx.hyb.K }, lane = (c, ...a) => new Lane(c === 'lqr_stiff' ? stiff : ctx, c.split('_')[0], ...a)   // stiff: the gains AI + math uses
function shake(ctrl, s, noise, beats, phase = 0) {   // s: a settled strip at beat phase 0
  const L = lane(ctrl, Array(M).fill(s.x), Array(M).fill(s.v), 0, ++seed); L.streak.fill(HOLD); if (s.inside) L.inside.fill(1)
  for (let i = 0; i < phase; i++) L.step()
  L.sigma = noise; for (let i = 0; i < beats * N; i++) L.step()
  const end = L.locked; let low = end
  L.sigma = 0; for (let q = 0; q < 4 * AFTER; q++) { for (let i = 0; i < N / 4; i++) L.step(); low = Math.min(low, L.locked) }
  return { end, low }
}
for (const ctrl of Object.keys(CELLS)) {
  const L = lane(ctrl, x0, v0); for (let i = 0; i < 300 * N; i++) L.step()
  const j = [...L.streak].findIndex(v => v >= HOLD), s = { x: L.x[j], v: L.v[j], inside: L.inside[j] }
  console.log(ctrl, 'settled share', L.locked, 'error', L.err[j].toExponential(2))
  for (const [n, b] of CELLS[ctrl]) {
    const r = shake(ctrl, s, n, b), i = S.noise.indexOf(n), g = { end: S.maps[ctrl].end[i][b - 1], low: S.maps[ctrl].low[i][b - 1] }
    const z = m => { const p = Math.min(1 - 1 / M, Math.max(1 / M, g[m])); return ((r[m] - g[m]) / Math.sqrt(p * (1 - p) * (1 / M + 1 / S.settings.strips))).toFixed(1) }
    worst = Math.max(worst, Math.abs(r.low - g.low), Math.abs(r.end - g.end))
    console.log(`  ${n} x ${b}`, ...['end', 'low'].map(m => `${m}: GPU ${(100 * g[m]).toFixed(1)} CPU ${(100 * r[m]).toFixed(1)} (${z(m)} s.e.)`))
  }
  for (const [n, b] of ctrl === 'sac' ? [[.01, 12], [.01, 2]] : [[.014, 7], [.02, 2]]) console.log(`  start of the shake at 0, 1/4, 1/2, 3/4 beat, ${n} x ${b}, low:`, [0, 64, 128, 192].map(p => (100 * shake(ctrl, s, n, b, p).low).toFixed(1)).join(' '))
}
console.log('largest difference', (100 * worst).toFixed(2), 'points')
