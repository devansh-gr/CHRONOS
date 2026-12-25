// A small live run under each map: a few hundred settled strips, one shake, three controllers. CPU only, same code as the cross-check.
import { Lane, context, cluster, DEMO, N, HOLD } from '../../sim.js'

export const COUNT = 300, BEFORE = 1, TOTAL = 22   // strips a controller, beats before the shake, beats in all
const EVERY = 8, LAST = TOTAL * N / EVERY, RATE = 3.6, TOP = 0.25   // solver steps per drawn point, points, beats a second, distance at the top edge
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim()

// For useScene. pick() gives the shake to begin with, start(noise, beats) runs another one.
export function makeRuns(preset, { ids, canvases, pick, still, onState }) {
  const ctx = context(preset), ink = { on: css('--on'), off: css('--off') }, settled = {}
  let seed = 0, runs = null, spec = null, told = 0, last = null, due = 0, whole = still, timer = 0, framed = false
  // One strip that has settled under this controller, at the start of a beat.
  const settle = id => {
    const L = new Lane(ctx, id, ...cluster({ ...DEMO, count: 4 }))
    let j = -1; while (j < 0 || L.k < 100 * N) { for (let i = 0; i < N; i++) L.step(); j = L.streak.findIndex(s => s >= HOLD) }
    return { x: L.x[j], v: L.v[j], inside: L.inside[j] }
  }

  function draw(r, from, to) {
    const c = r.canvas, g = c.getContext('2d'), s = c.width / c.clientWidth, w = c.width, h = c.height
    if (!from) { g.clearRect(0, 0, w, h); r.at = 0 }
    const X = n => n / LAST * w, Y = d => h - s - (h - s) * d / TOP
    g.lineWidth = 0.8 * s
    for (let n = Math.max(1, from); n <= to; n++) for (let q = 0; q < 12; q++) {   // red and blue in turn, 50 strips at a time, so neither hides the other and the colours never mix
      const on = q & 1, first = (q >> 1) * COUNT / 6
      g.strokeStyle = on ? ink.on : ink.off; g.beginPath()
      for (let j = first; j < first + COUNT / 6; j++) if (r.held[n * COUNT + j] === on) { g.moveTo(X(n - 1), Y(r.dist[(n - 1) * COUNT + j])); g.lineTo(X(n), Y(r.dist[n * COUNT + j])) }
      g.stroke()
    }
    r.at = to
  }
  function advance(r) {   // one more point
    const L = r.lane, n = ++r.n
    L.sigma = n > r.a && n <= r.b ? spec.noise : 0
    for (let i = 0; i < EVERY; i++) L.step()
    for (let j = 0; j < COUNT; j++) { r.dist[n * COUNT + j] = L.err[j]; r.held[n * COUNT + j] = L.streak[j] >= HOLD ? 1 : 0 }
    r.low = Math.min(r.low, L.locked)
  }
  const tell = () => onState(runs.map(r => ({ now: r.lane.locked, low: r.low, done: r.n === LAST })))

  const done = () => runs[0].n === LAST
  const work = upTo => { const t = performance.now(); while (runs[0].n < upTo && performance.now() - t < 9) runs.forEach(advance) }
  const finish = () => { work(LAST); if (!done()) { timer = setTimeout(finish); return } runs.forEach(r => draw(r, 0, r.n)); tell() }   // no motion: only the complete picture

  function start(noise, beats) {
    clearTimeout(timer); spec = { noise, beats }; seed++; due = 0; whole = still; framed = false
    runs = ids.map((id, i) => {
      const s = settled[id] ??= settle(id), L = new Lane(ctx, id, Array(COUNT).fill(s.x), Array(COUNT).fill(s.v), 0, 7000 + seed)   // same seed, so all three get the same kicks
      L.streak.fill(HOLD); L.inside.fill(s.inside)
      const a = BEFORE * N / EVERY, r = { lane: L, canvas: canvases[i], n: 0, low: 1, a, b: a + beats * N / EVERY, dist: new Float32Array((LAST + 1) * COUNT), held: new Uint8Array((LAST + 1) * COUNT) }
      const d0 = Math.hypot(s.x - ctx.orbit[0][0], s.v - ctx.orbit[0][1]); r.dist.fill(d0, 0, COUNT); r.held.fill(1, 0, COUNT)
      return r
    })
    // Reduced motion, or the page is paused so no frames come: a press still gets its answer, as one still picture.
    timer = setTimeout(() => { if (whole || !framed) { whole = true; finish() } }, still ? 0 : 400)
  }
  function frame(now) {
    const dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000); last = now; framed = true
    if (!runs) {   // settle one controller a frame, then wait until the first plot is in view
      const id = ids.find(q => !settled[q]); if (id) { settled[id] = settle(id); return }
      if (canvases[0].getBoundingClientRect().top < innerHeight) start(...pick())
      return
    }
    if (whole || runs[0].at === LAST) return
    due = Math.min(LAST, due + dt * RATE * N / EVERY)
    work(Math.floor(due)); due = Math.min(due, runs[0].n + 8)   // a slow device plays slower, it never jumps
    runs.forEach(r => (r.at === undefined || r.n > r.at) && draw(r, r.at ?? 0, r.n))
    if (done() || now - told > 160) { told = now; tell() }
  }
  function resize() {
    canvases.forEach((c, i) => {
      const s = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * s), h = Math.round(c.clientHeight * s)
      if (c.width === w && c.height === h) return
      c.width = w; c.height = h; if (runs && (!whole || done())) draw(runs[i], 0, runs[i].n)
    })
  }
  resize()
  return { start, frame, resize, destroy: () => clearTimeout(timer) }
}
