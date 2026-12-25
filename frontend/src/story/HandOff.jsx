import { useEffect, useRef } from 'react'
import { Lane, context, N } from '../sim.js'

// The hybrid at work, seen from above: position across, velocity up, same units on both axes.
// Six balls run the benchmark's hybrid (sim.js: real network, LQR gains and P table), no noise.
// The zone is e'P(phi)e = r^2 at the current phase, the dashed line is the exit at r_exit.
const BALLS = 6, RATE = 0.8, KEEP = 3 * N, TRAIL = 70, EVERY = 3   // shakes per second; steps a ball stays after locking
const EMBER = [255, 106, 42], IVORY = [236, 232, 223]

export default function HandOff({ preset }) {
  const cv = useRef(null)
  useEffect(() => {
    const c = cv.current, g = c.getContext('2d'), ctx = context(preset), S = preset.attractor_section_phase0
    const lane = new Lane(ctx, 'hybrid', Array(BALLS).fill(0), Array(BALLS).fill(0))
    const rnd = () => S[Math.floor(Math.random() * S.length)]
    const trail = Array.from({ length: BALLS }, () => []), flash = new Float32Array(BALLS), age = new Int32Array(BALLS)
    const put = (j, [x, v]) => { lane.x[j] = x; lane.v[j] = v; lane.streak[j] = 0; lane.inside[j] = 0; lane.usac[j] = 0; trail[j].length = 0; age[j] = 0 }
    for (let j = 0; j < BALLS; j++) put(j, rnd())
    let W = 0, H = 0, d = 1, U = 1, raf = 0, last = 0, acc = 0
    const px = x => W / 2 + x * U, py = v => H / 2 - v * U

    const zone = (i, r) => {   // points of e'Pe = r^2 around the target at phase i
      const [a, b, q] = ctx.hyb.P[i], [ox, ov] = ctx.orbit[i], l1 = Math.sqrt(a), l2 = b / l1, l3 = Math.sqrt(q - l2 * l2)   // P = L L'
      g.beginPath()
      for (let n = 0; n <= 64; n++) {
        const t = 2 * Math.PI * n / 64, y = r * Math.sin(t) / l3, x = (r * Math.cos(t) - l2 * y) / l1
        n ? g.lineTo(px(ox + x), py(ov + y)) : g.moveTo(px(ox + x), py(ov + y))
      }
    }
    const draw = () => {
      if (!W) return
      const i = lane.k % N, O = ctx.orbit
      g.clearRect(0, 0, W, H); g.lineJoin = 'round'; g.lineCap = 'butt'
      g.beginPath(); O.forEach(([x, v], n) => n ? g.lineTo(px(x), py(v)) : g.moveTo(px(x), py(v))); g.closePath()
      g.strokeStyle = 'rgba(30,232,152,0.55)'; g.lineWidth = 2 * d; g.stroke()
      const hit = Math.max(...flash)
      zone(i, ctx.hyb.r); g.fillStyle = `rgba(236,232,223,${0.10 + 0.22 * hit})`; g.fill()
      g.strokeStyle = `rgba(236,232,223,${0.75 + 0.25 * hit})`; g.lineWidth = 1.5 * d; g.stroke()
      zone(i, ctx.hyb.r_exit); g.setLineDash([3 * d, 4 * d]); g.strokeStyle = 'rgba(236,232,223,0.35)'; g.lineWidth = d; g.stroke(); g.setLineDash([])
      for (let j = 0; j < BALLS; j++) {
        const T = trail[j]
        for (let n = 1; n < T.length; n++) {
          g.beginPath(); g.moveTo(px(T[n - 1][0]), py(T[n - 1][1])); g.lineTo(px(T[n][0]), py(T[n][1]))
          g.strokeStyle = `rgba(${T[n][2] ? IVORY : EMBER},${0.75 * (n / T.length) ** 2})`; g.lineWidth = 2.5 * d; g.stroke()
        }
        g.beginPath(); g.arc(px(lane.x[j]), py(lane.v[j]), 6 * d, 0, 2 * Math.PI)
        g.fillStyle = `rgb(${lane.inside[j] ? IVORY : EMBER})`; g.fill(); g.strokeStyle = '#050608'; g.lineWidth = 2 * d; g.stroke()
      }
    }
    const step = () => {
      const was = Uint8Array.from(lane.inside)
      lane.step()
      for (let j = 0; j < BALLS; j++) {
        age[j]++
        if (lane.inside[j] && !was[j]) flash[j] = 1
        if (lane.k % EVERY === 0) { trail[j].push([lane.x[j], lane.v[j], lane.inside[j]]); if (trail[j].length > TRAIL) trail[j].shift() }
        if (lane.k % N === 0 && lane.streak[j] > KEEP) put(j, rnd())   // the section points belong to phase 0
      }
    }
    const loop = now => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; acc += dt * RATE * N
      while (acc >= 1) { step(); acc-- }
      for (let j = 0; j < BALLS; j++) flash[j] *= Math.exp(-dt * 5)
      draw(); raf = requestAnimationFrame(loop)
    }
    const size = () => {
      const r = c.getBoundingClientRect(); d = Math.min(2, window.devicePixelRatio || 1)
      W = c.width = Math.round(r.width * d); H = c.height = Math.round(r.height * d); U = Math.min(W / 3.3, H / 2.25); draw()
    }
    const drop = e => {   // the ball that has been running longest moves to the pointer
      const r = c.getBoundingClientRect(), x = ((e.clientX - r.left) * d - W / 2) / U, v = (H / 2 - (e.clientY - r.top) * d) / U
      put(age.indexOf(Math.max(...age)), [x, v])
      if (still) for (let n = 0; n < 3 * N; n++) step()   // reduced motion: jump to where it ends up
      draw()
    }
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    for (let n = 0; n < 4 * N; n++) step()   // arrive mid-story, with trails
    size(); c.addEventListener('click', drop)
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf); raf = 0
      if (e.isIntersecting && !still) { last = performance.now(); raf = requestAnimationFrame(loop) }
    }); io.observe(c)
    const ro = new ResizeObserver(size); ro.observe(c)
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); c.removeEventListener('click', drop) }
  }, [preset])
  return <figure className="handoff">
    <canvas ref={cv} role="img" aria-label="Seen from above, six balls move around the track. Orange means the network is steering. When a ball enters the moving oval zone it turns white and classical math holds it on the track." />
    <div className="keys"><span><i style={{ background: '#FF6A2A' }} />AI steering</span><span><i style={{ background: '#ECE8DF' }} />Math holding</span><span><i style={{ background: '#1EE898' }} />Track</span><em>Tap to drop a ball</em></div>
  </figure>
}
