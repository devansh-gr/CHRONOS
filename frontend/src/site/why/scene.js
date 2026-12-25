// The live figure. Both views ride along with the target: a point is a strip's error (position, speed), the disc is the limit.
import { relax, LOCK, HOLD, N } from './facts.js'

const M = 300, RATE = 1, NOISE = 0.01, EVERY = 4, TAIL = 16, BEATS = 2
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim()
const fit = c => { const d = Math.min(2, window.devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; c.width = Math.round(w * d); c.height = Math.round(h * d); const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); return { g, w, h } }

export function makeScene({ ctx, path, disc, push, notes, lens, still, onRead, onScale }) {
  const C = Object.fromEntries(['on', 'off', 'ink', 'soft', 'hair', 'paper', 'label', 'face'].map(k => [k, css(`--${k}`)]))
  const sides = [relax(ctx, 'sac', M, 11, path.state[0]), relax(ctx, 'hybrid', M, 11, ctx.orbit[0])].map((L, i) => {
    L.rest = i ? path.push.map(() => 0) : path.push
    return { L, tail: [], u: Array.from({ length: BEATS * N }, (_, k) => L.rest[k % N]), work: Array.from({ length: N }, (_, k) => Math.abs(L.rest[k])) }
  })
  const leftAt = v => path.off.reduce((a, e) => e[0] < 0 && Math.abs(e[1] - v) < Math.abs(a[1] - v) ? e : a, [0, 9])[0]   // the AI's path at height v, left side
  let V = [], acc = 0, last = null, shaking = false, touched = false, idle = 0, sinceShake = 1e9, nextRead = 0, dirty = true

  const record = s => {
    const { L } = s, [xs, vs] = ctx.orbit[L.k % N], p = new Float32Array(2 * M)
    for (let j = 0; j < M; j++) { p[2 * j] = L.x[j] - xs; p[2 * j + 1] = L.v[j] - vs }
    s.tail.push(p); if (s.tail.length > TAIL) s.tail.shift()
  }
  const step = s => {
    const { L } = s
    L.sigma = shaking ? NOISE : 0; L.step()
    s.u.push(L.u[0]); s.u.shift()
    let w = 0; for (let j = 0; j < M; j++) w += Math.abs(L.u[j]); s.work.push(w / M); s.work.shift()
    if (L.k % EVERY === 0) record(s)
  }
  for (let i = 0; i < N; i++) sides.forEach(step)

  function resize() {
    V = [0, 1].map(i => {
      const a = fit(disc[i]), R = Math.min(a.h * 0.42, a.w * 0.31), r = R / LOCK
      return { a, b: fit(push[i]), R, cx: a.w - R - (a.w > 480 ? a.w * 0.1 : a.w * 0.04), cy: a.h / 2, r, note: [notes[i].offsetWidth + 8, notes[i].offsetTop] }
    })
    onScale(V[0].r / lens.getScreenCTM().a); dirty = true
  }

  function drawDisc(i) {
    const { a: { g, w, h }, R, cx, cy, r } = V[i], { L, tail } = sides[i], X = e => cx + e * r, Y = e => cy - e * r, big = w > 480
    g.clearRect(0, 0, w, h)
    g.fillStyle = C.paper; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill()
    g.strokeStyle = C.ink; g.lineWidth = 1.5; g.stroke()
    if (!i) { g.strokeStyle = C.soft; g.lineWidth = 1; g.beginPath(); path.off.forEach(([x, v], k) => g[k ? 'lineTo' : 'moveTo'](X(x), Y(v))); g.closePath(); g.stroke() }
    // leader: from the note at the left to the AI's path, or across one radius (0.05) to the target. Then the target itself.
    const ring = big ? 10 : 7, [x0, y] = V[i].note, dy = y - cy, edge = cx - Math.sqrt(R * R - dy * dy), below = cy + (big ? 78 : 44)
    g.strokeStyle = C.ink; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, y)
    if (i) { g.lineTo(edge, y); g.lineTo(cx + (edge - cx) * ring / R, cy + dy * ring / R) } else g.lineTo(X(leftAt(-dy / r)), y)
    g.moveTo(cx, cy + ring); g.lineTo(cx, below - 17); g.stroke()
    g.fillStyle = C.ink; g.font = `${C.label} ${C.face}`; g.textAlign = 'center'; g.fillText('target', big ? cx : cx - 7, below)
    g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, ring, 0, 7); g.stroke()
    const now = tail.length - 1
    g.save(); g.beginPath(); g.rect(x0, 0, w - x0, h); g.clip()   // strips stop short of the words at the left
    for (const held of [false, true]) {   // blue last: when strips pile up, the held ones stay visible
      const col = held ? C.on : C.off, dot = big ? 5 : 3.5
      g.strokeStyle = g.fillStyle = col; g.lineWidth = 1; g.globalAlpha = 0.35; g.beginPath()
      for (let j = 0; j < M; j++) if (L.streak[j] >= HOLD === held) for (let k = 0; k <= now; k++) g[k ? 'lineTo' : 'moveTo'](X(tail[k][2 * j]), Y(tail[k][2 * j + 1]))
      g.stroke(); g.globalAlpha = 1; g.beginPath()
      const [xs, vs] = ctx.orbit[L.k % N]
      for (let j = 0; j < M; j++) if (L.streak[j] >= HOLD === held) { const x = X(L.x[j] - xs), y = Y(L.v[j] - vs); g.moveTo(x + dot, y); g.arc(x, y, dot, 0, 7) }
      g.fill()
    }
    g.restore()
  }
  function drawPush(i) {
    const { g, w, h } = V[i].b, { u } = sides[i], y = f => h / 2 - f / ctx.umax * (h / 2 - 2)
    g.clearRect(0, 0, w, h); g.lineWidth = 1; g.strokeStyle = C.hair; g.beginPath()
    for (const f of [ctx.umax, 0, -ctx.umax]) { g.moveTo(0, y(f)); g.lineTo(w, y(f)) }
    g.stroke(); g.strokeStyle = C.ink; g.lineWidth = w > 480 ? 2.5 : 2; g.lineJoin = 'round'; g.beginPath()
    u.forEach((f, k) => g[k ? 'lineTo' : 'moveTo'](k / (u.length - 1) * w, y(f))); g.stroke()
  }
  const read = () => onRead({ shaking, sides: sides.map(({ L, work }, i) => {
    const { a, cx, cy, r, note } = V[i], [xs, vs] = ctx.orbit[L.k % N]; let gone = 0, far = 0
    for (let j = 0; j < M; j++) { const x = cx + (L.x[j] - xs) * r, y = cy - (L.v[j] - vs) * r; if (x < note[0] || y < 0 || x > a.w || y > a.h) gone++; far = Math.max(far, Math.hypot(L.x[j] - L.x[0], L.v[j] - L.v[0]) * r) }
    return { held: Math.round(100 * L.locked), work: Math.round(100 * work.reduce((s, q) => s + q, 0) / N / ctx.umax), gone, one: far < 2 }
  }) })

  resize()
  return {
    resize,
    shake(on, byUser = true) { if (byUser) touched = true; if (on === shaking) return; shaking = on; if (!on) sinceShake = 0; nextRead = 0 },
    frame(now) {
      const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000); last = now
      const at = disc[0].getBoundingClientRect()
      if (!touched && !still && (shaking || at.top < innerHeight * 0.55 && at.bottom > innerHeight * 0.2)) {   // presses its own button until someone does
        idle += dt
        if (!shaking && idle > 5 && idle < 6) this.shake(true, false)
        if (shaking && idle > 12) this.shake(false, false)
        if (idle > 34) idle = 0
      }
      const moving = !still || shaking || sinceShake < 25
      if (moving) {
        acc += dt * RATE * N; const n = Math.floor(acc); acc -= n; sinceShake += n / N
        for (let k = 0; k < n; k++) sides.forEach(step)
        const [x, v] = ctx.orbit[sides[0].L.k % N]; lens.setAttribute('cx', x); lens.setAttribute('cy', -v)
      }
      if (moving || dirty) { for (const i of [0, 1]) { drawDisc(i); drawPush(i) } dirty = false }
      if (now >= nextRead) { nextRead = now + 200; read() }
    },
  }
}
