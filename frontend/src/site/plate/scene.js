import { Lane, N } from '../../sim.js'
import { Ink } from './ink.js'

export const XR = 1.57, VR = 1.1                    // half width and half height of the picture, in position and speed
export const GAP = 0.001, PARTED = 0.5              // how far apart the pair starts, and when it counts as parted
const BEATS = 6, SLOW = 7, PAIR = 1                 // beats of ink in the picture, and of the one strip's walk; seconds a beat takes for one strip, and for a pair
export const plot = (w, h) => { const small = w < 700, l = small ? 36 : 64, r = small ? 6 : 20, t = small ? 22 : 8, b = small ? 52 : 34, sx = (w - l - r) / 2 / XR, sv = (h - t - b) / 2 / VR; return { l, t, w, h, right: w - r, bottom: h - b, sx, sv, x: x => l + (x + XR) * sx, y: v => t + (VR - v) * sv, label: [l + ((small ? 0.22 : 0.23) + XR) * sx, t + (VR + 0.24) * sv] } }

// Uncontrolled strips on the exact solver, with a smooth clock and the last beat of their paths.
class Walk {
  constructor(ctx, x, v) { this.lane = new Lane(ctx, 'none', x, v); this.path = x.map((q, j) => [[q, v[j]]]); this.t = 0 }
  go(beats) {
    const L = this.lane; this.t += beats * N
    while (L.k < this.t) { L.step(); this.path.forEach((p, j) => { p.push([L.x[j], L.v[j]]); if (p.length > N + 2) p.shift() }) }
    const s = 1 - (L.k - this.t)
    this.now = this.path.map(p => { const b = p.at(-1), a = p.at(-2) || b; return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s] })
  }
  get beats() { return Math.floor(this.t / N + 1e-9) }
  get apart() { const { x, v } = this.lane; return Math.hypot(x[0] - x[1], v[0] - v[1]) }
}

export function makeScene({ canvas, over, preset, ctx, colours, machine, tell, noInk, still, dark }) {
  const g = over.getContext('2d')
  // Settle one strip into chaos, then note where it is at the start of 64 later beats: real places to release strips from.
  const settle = new Lane(ctx, 'none', [0.1], [0.1]), starts = []
  for (let i = 1; i <= 124 * N; i++) { settle.step(); if (i > 60 * N && i % N === 0) starts.push([settle.x[0], settle.v[0]]) }
  let ink = null, P, dpr, last = null, begun = false, specks = 2e6, strip = new Walk(ctx, [starts[0][0]], [starts[0][1]]), pair = null, end = 0, n = 0, raf = 0, prev = 0
  strip.go(still ? 1.3 : 1e-6)
  const lost = () => { cancelAnimationFrame(raf); raf = 0; ink = null; noInk() }     // the strips are worked out without the graphics card, so they carry on
  canvas.addEventListener('webglcontextlost', lost)
  try { ink = new Ink(canvas, preset, [colours.bg, colours.fg], dark) } catch (x) { console.warn(x); lost() }

  // The ink has its own clock: it fills in a few seconds, also while motion is paused, then stops for good.
  // Only whole beats are shown, so the picture is never seen in part. Each frame lays a small share, and less if frames run late.
  function fill(now) {
    raf = 0; if (!ink) return
    if (ink.prepare() && P) {
      const was = Math.floor(ink.beats + 1e-9); specks = Math.max(5e5, Math.min(2e6, specks * (now - prev > 22 ? 0.7 : 1.05)))
      ink.run(Math.min(specks / ink.perBeat, was + 1 - ink.beats))
      if (Math.floor(ink.beats + 1e-9) > was) { ink.beats = was + 1; ink.show() }
    }
    prev = now; if (ink.beats < BEATS - 1e-9 || !P) raf = requestAnimationFrame(fill)
  }

  function resize() {
    const w = over.clientWidth, h = over.clientHeight, d = Math.min(devicePixelRatio || 1, 2)
    if (P && w === P.w && h === P.h && d === dpr) return
    P = plot(w, h); dpr = d; const W = over.width = Math.round(w * d), H = over.height = Math.round(h * d)
    if (ink) { ink.size(W, H, [P.x(0) * d, H - P.y(0) * d, P.sx * d, P.sv * d]); raf ||= requestAnimationFrame(fill) }
    draw()
  }

  const dots = [[colours.paper, colours.ink], [colours.ink, colours.paper]]   // inside, edge
  function draw() {
    const w = pair || strip
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, P.w, P.h); g.lineJoin = 'round'
    const big = P.w < 700 ? 0.75 : 1, [lx, ly] = P.label
    g.save(); g.beginPath(); g.rect(0, 0, P.w, P.h); g.rect(lx - 4, ly - 17, big < 1 ? 53 : 61, 24); g.clip('evenodd')   // lines stop short of the word "target"
    w.path.map((p, j) => [p, j]).reverse().forEach(([p, j]) => {
      const pts = [...p.slice(0, -1), w.now[j]], m = 24
      for (const [c, extra] of [[1, 2.4], [0, 0]]) {   // edge first, then the line, thinning towards the past
        g.strokeStyle = dots[j][c]; g.lineCap = c ? 'butt' : 'round'
        for (let i = 0; i < m; i++) {
          const a = Math.floor(i * (pts.length - 1) / m), b = Math.floor((i + 1) * (pts.length - 1) / m); if (b <= a) continue
          g.lineWidth = big * (0.4 + 2.4 * (i + 1) / m + extra * Math.min(1, (i + 1) / 6)); g.beginPath()
          for (let q = a; q <= b; q++) g.lineTo(P.x(pts[q][0]), P.y(pts[q][1]))
          g.stroke()
        }
      }
    })
    if (!pair) {                                       // where the strip is on each scale
      const x = Math.round(P.x(w.now[0][0])) + 0.5, y = Math.round(P.y(w.now[0][1])) + 0.5
      for (const [c, lw] of [[colours.ink, 3], [colours.paper, 1]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(x, y); g.lineTo(x, P.bottom); g.moveTo(x, y); g.lineTo(P.l, y); g.stroke() }
      g.fillStyle = colours.fg; g.beginPath(); g.moveTo(x, P.bottom); g.lineTo(x - 6, P.bottom - 10); g.lineTo(x + 6, P.bottom - 10); g.moveTo(P.l, y); g.lineTo(P.l + 10, y - 6); g.lineTo(P.l + 10, y + 6); g.fill()
    }
    g.restore()
    for (let j = w.now.length - 1; j >= 0; j--) { g.beginPath(); g.arc(P.x(w.now[j][0]), P.y(w.now[j][1]), 7.5 * big + 0.5, 0, 7); g.fillStyle = dots[j][0]; g.fill(); g.lineWidth = 2.5; g.strokeStyle = dots[j][1]; g.stroke() }
    machine(w.now)
  }

  return {
    resize,
    release(x, v) {                                    // from a press on the picture, or from one of the real strips
      if (x === undefined) [x, v] = starts[++n % starts.length]
      begun = true; pair = new Walk(ctx, [x, x + GAP], [v, v]); pair.go(1e-6); end = 0; tell({ beats: 0 }); draw()
    },
    where(px, py) { return [(px - P.l) / P.sx - XR, VR - (py - P.t) / P.sv] },
    frame(now) {
      const dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000); last = now
      if (!P) resize()
      begun ||= over.getBoundingClientRect().top < innerHeight * 0.6; if (!begun) return
      if (pair) {
        if (end && pair.t >= end) return
        const b = pair.beats; pair.go(dt / PAIR)
        if (!end && pair.apart >= PARTED) { end = pair.t + 1.5 * N; tell({ beats: pair.beats, parted: true }) } else if (!end && pair.beats > b) tell({ beats: pair.beats })
        draw()
      } else if (!still && strip.t < BEATS * N) { strip.go(dt / SLOW); draw() }
    },
    destroy() { cancelAnimationFrame(raf); canvas.removeEventListener('webglcontextlost', lost); ink?.destroy() },
  }
}
