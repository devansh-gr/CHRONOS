// The live figure. Both views ride along with the target: a point is a strip's error (position, speed), the disc is the limit.
import { relax, LOCK, HOLD, N } from './facts.js'

const M = 300, RATE = 1, NOISE = 0.01, EVERY = 4, TAIL = 16, SHAKE = 6, REST = 10   // seconds of each when nobody has touched it
export const colours = () => Object.fromEntries(['on', 'off', 'ink', 'soft', 'paper', 'label', 'face'].map(k => [k, getComputedStyle(document.documentElement).getPropertyValue(`--${k}`).trim()]))
export const fit = c => { const d = Math.min(2, window.devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; c.width = Math.round(w * d); c.height = Math.round(h * d); const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); return { g, w, h, d } }
// 0 outside the circle now, 1 inside but it slipped out within the last 5 beats, 2 inside for all of the last 5 beats
export const stateOf = streak => streak >= HOLD ? 2 : streak > 0 ? 1 : 0
export function dot(g, C, x, y, r, s) {
  g.beginPath(); g.arc(x, y, s === 1 ? r - 0.75 : r, 0, 7)
  g.fillStyle = s === 2 ? C.on : s ? C.paper : C.off; g.fill()
  if (s === 1) { g.strokeStyle = C.on; g.lineWidth = 1.5; g.stroke() }
}

export function makeScene({ ctx, path, disc, still, onRead }) {
  const C = colours()
  const sides = [relax(ctx, 'sac', M, 11, path.state[0]), relax(ctx, 'hybrid', M, 11, ctx.orbit[0])].map((L, i) => ({ L, tail: [], work: path.push.map(u => i ? 0 : Math.abs(u)) }))
  const low = path.off.reduce((a, e) => e[1] < a[1] ? e : a)   // lowest point of the AI's path, where its label points
  let V = [], acc = 0, last = null, shaking = false, touched = false, idle = 0, sinceShake = 1e9, nextRead = 0, dirty = true, ran = 0, ending = false

  const step = s => {
    const { L } = s
    L.sigma = shaking ? NOISE : 0; L.step()
    let w = 0; for (let j = 0; j < M; j++) w += Math.abs(L.u[j]); s.work.push(w / M); s.work.shift()
    if (L.k % EVERY) return
    const [xs, vs] = ctx.orbit[L.k % N], p = new Float32Array(2 * M)
    for (let j = 0; j < M; j++) { p[2 * j] = L.x[j] - xs; p[2 * j + 1] = L.v[j] - vs }
    s.tail.push(p); if (s.tail.length > TAIL) s.tail.shift()
  }
  for (let i = 0; i < N; i++) sides.forEach(step)
  if (still) { shaking = true; for (let i = 0; i < 7 * N; i++) sides.forEach(step); shaking = false }   // reduced motion rests on the result of a shake

  function resize() { V = disc.map(c => { const a = fit(c), R = Math.min(a.w, a.h) * (a.w > 240 ? 0.4 : 0.41); return { ...a, R, cx: a.w / 2, cy: a.h / 2, r: R / LOCK } }); dirty = true }

  function drawDisc(i) {
    const { g, w, h, R, cx, cy, r } = V[i], { L, tail } = sides[i], X = e => cx + e * r, Y = e => cy - e * r, big = w > 240
    const ring = big ? 9 : 5, size = big ? 4.5 : 2.75
    g.clearRect(0, 0, w, h)
    g.fillStyle = C.paper; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill()
    g.strokeStyle = C.ink; g.lineWidth = 1.5; g.stroke()
    if (!i) {
      g.strokeStyle = C.soft; g.lineWidth = 1; g.beginPath(); path.off.forEach(([x, v], k) => g[k ? 'lineTo' : 'moveTo'](X(x), Y(v))); g.closePath(); g.stroke()
      if (R > 140) { g.fillStyle = C.ink; g.font = `${C.label} ${C.face}`; g.textAlign = 'right'; g.fillText('target', cx - ring - 4, cy + 5) }
    }
    g.strokeStyle = C.ink; g.lineWidth = 1; g.beginPath(); g.moveTo(i ? cx : X(low[0]), h); g.lineTo(i ? cx : X(low[0]), i ? cy + ring : Y(low[1])); g.stroke()   // from the words below to where this side settles
    g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, ring, 0, 7); g.stroke()
    const s = Array.from(L.streak, stateOf), now = tail.length - 1
    g.lineWidth = 1; g.globalAlpha = 0.35
    for (const [k, col] of [[0, C.off], [2, C.on]]) {   // recent path of the strips that are out, and of those that never left
      g.strokeStyle = col; g.beginPath()
      for (let j = 0; j < M; j++) if (s[j] === k) for (let q = 0; q <= now; q++) g[q ? 'lineTo' : 'moveTo'](X(tail[q][2 * j]), Y(tail[q][2 * j + 1]))
      g.stroke()
    }
    g.globalAlpha = 1
    const [xs, vs] = ctx.orbit[L.k % N]
    for (const k of [1, 0, 2]) for (let j = 0; j < M; j++) if (s[j] === k) dot(g, C, X(L.x[j] - xs), Y(L.v[j] - vs), size, k)
  }
  const read = () => onRead({ shaking, byUser: touched, sides: sides.map(({ L, work }, i) => {
    const n = [0, 0, 0]; for (const q of L.streak) n[stateOf(q)]++
    const { cx, cy, r } = V[i], [xs, vs] = ctx.orbit[L.k % N]; let gone = 0
    for (let j = 0; j < M; j++) if (Math.abs(L.x[j] - xs) * r > cx || Math.abs(L.v[j] - vs) * r > cy) gone++
    return { n, gone, held: Math.round(100 * L.locked), work: Math.round(100 * work.reduce((s, q) => s + q, 0) / N / ctx.umax) }
  }) })

  resize()
  return {
    resize,
    shake(on, byUser = true) {
      if (byUser) touched = true
      if (on) ending = false; else if (byUser && shaking && ran < 3) { ending = true; return }   // a tap still gives a 3 s shake
      if (on === shaking) return
      shaking = on; ran = 0; if (!on) sinceShake = 0; nextRead = 0 },
    frame(now) {
      const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000); last = now
      const at = disc[0].getBoundingClientRect(), mid = (at.top + at.bottom) / 2
      if (!touched && !still && (shaking || mid > 0 && mid < innerHeight)) {   // shakes, rests and shakes again until someone presses
        this.shake(idle < SHAKE, false); idle = (idle + dt) % (SHAKE + REST)
      }
      if (shaking) { ran += dt; if (ending && ran >= 3) { ending = false; this.shake(false) } }
      const moving = !still || shaking || sinceShake < 25
      if (moving) { acc += dt * RATE * N; const n = Math.floor(acc); acc -= n; sinceShake += n / N; for (let k = 0; k < n; k++) sides.forEach(step) }
      if (moving || dirty) { drawDisc(0); drawDisc(1); dirty = false }
      if (now >= nextRead) { nextRead = now + 200; read() }
    },
  }
}
