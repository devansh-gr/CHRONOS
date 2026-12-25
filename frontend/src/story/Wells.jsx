import { useEffect, useRef } from 'react'

// Two balls in the driven double well, integrated with the benchmark's RK4 (h = T/256), no control.
// The curve is the instantaneous potential V(x) - g cos(wt) x, so its rocking is the real forcing.
const GAP = 0.001, RUN = 14   // starting separation in x, shakes before a restart

export default function Wells({ prm, start }) {
  const cv = useRef(null), gapEl = useRef(null), timeEl = useRef(null)
  useEffect(() => {
    const c = cv.current, g = c.getContext('2d')
    const { d, a, b, g: G, w: om } = prm, N = 256, h = 2 * Math.PI / om / N
    let A, B, k, raf = 0, last = 0, acc = 0, W = 0, H = 0, dpr = 1
    const reset = () => { A = [...start]; B = [start[0] + GAP, start[1]]; k = 0 }
    const f = (t, x, v) => -d * v - a * x - b * x * x * x + G * Math.cos(om * t)
    const step = s => {
      const t = k * h, [x, v] = s
      const k1 = f(t, x, v), v2 = v + h / 2 * k1, k2 = f(t + h / 2, x + h / 2 * v, v2), v3 = v + h / 2 * k2
      const k3 = f(t + h / 2, x + h / 2 * v2, v3), v4 = v + h * k3, k4 = f(t + h, x + h * v3, v4)
      s[0] = x + h / 6 * (v + 2 * v2 + 2 * v3 + v4); s[1] = v + h / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
    }
    const draw = () => {
      if (!W) return
      const tilt = G * Math.cos(om * k * h), V = x => a * x * x / 2 + b * x * x * x * x / 4 - tilt * x
      const L = 1.95, px = x => W * (0.5 + x / (2 * L)), py = v => H * (0.62 - v * 0.36)
      g.clearRect(0, 0, W, H)
      g.beginPath()
      for (let i = 0; i <= 160; i++) { const x = -L + 2 * L * i / 160; i ? g.lineTo(px(x), py(V(x))) : g.moveTo(px(x), py(V(x))) }
      g.strokeStyle = 'rgba(236,232,223,0.75)'; g.lineWidth = 1.75 * dpr; g.stroke()
      g.lineTo(W, H); g.lineTo(0, H); g.closePath()
      const fill = g.createLinearGradient(0, H * 0.3, 0, H); fill.addColorStop(0, 'rgba(236,232,223,0.10)'); fill.addColorStop(1, 'rgba(236,232,223,0)')
      g.fillStyle = fill; g.fill()
      const R = 7 * dpr
      for (const [s, col] of [[B, '#F5C044'], [A, '#FF6A2A']]) {
        const x = s[0], e = 1e-3, sl = (py(V(x + e)) - py(V(x - e))) / (px(x + e) - px(x - e)), q = Math.hypot(1, sl)
        g.beginPath(); g.arc(px(x) + sl / q * R, py(V(x)) - R / q, R, 0, 2 * Math.PI)
        g.fillStyle = col; g.fill(); g.strokeStyle = '#050608'; g.lineWidth = 1.5 * dpr; g.stroke()
      }
      gapEl.current.textContent = Math.abs(A[0] - B[0]).toFixed(3)
      timeEl.current.textContent = (k / N).toFixed(1)
    }
    const size = () => {
      const r = c.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1)
      W = c.width = Math.round(r.width * dpr); H = c.height = Math.round(r.height * dpr); draw()
    }
    const loop = now => {
      acc += Math.min(0.05, (now - last) / 1000) * 0.55 * N; last = now   // 0.55 shakes per second
      while (acc >= 1) { step(A); step(B); k++; acc-- }
      if (k >= RUN * N) reset()
      draw(); raf = requestAnimationFrame(loop)
    }
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    reset(); size()
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf); raf = 0
      if (e.isIntersecting && !still) { last = performance.now(); raf = requestAnimationFrame(loop) }
    })
    io.observe(c)
    const ro = new ResizeObserver(size); ro.observe(c)
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect() }
  }, [prm, start])
  return <figure className="wells">
    <canvas ref={cv} role="img" aria-label="Two balls rolling in a two-valley landscape that rocks back and forth. They start almost together and separate." />
    <figcaption>Two balls, started {GAP} apart, no control. After <b ref={timeEl}>0.0</b> shakes the gap is <b ref={gapEl}>0.001</b>.</figcaption>
  </figure>
}
