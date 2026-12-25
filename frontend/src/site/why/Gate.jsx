import { useEffect, useRef, useState } from 'react'
import { arrivals, kept, oval, LOCK, N } from './facts.js'
import { colours, dot, fit, stateOf } from './scene.js'

const X0 = -0.72, X1 = 0.36, Y0 = -0.4, Y1 = 0.5, RATE = 1   // error window in the units of the figure above; beats a second

// Real strips arriving under AI + math, seen riding along with the target. Grey: the AI steers. Ink: the math does.
// Every strip is timed from its own last crossing of the oval, so they all cross together.
function player(canvas, ctx, D) {
  const C = colours(), { g, w, h, d } = fit(canvas), r = w / (X1 - X0), X = x => (x - X0) * r, Y = y => (Y1 - y) * r, thin = w < 480
  const O = oval(ctx.hyb.P[D.phase], ctx.hyb.r), line = (q, a) => { q.beginPath(); a.forEach(([x, y], i) => q[i ? 'lineTo' : 'moveTo'](X(x), Y(y))) }
  const ink = document.createElement('canvas'); ink.width = canvas.width; ink.height = canvas.height
  const q = ink.getContext('2d'); q.setTransform(d, 0, 0, d, 0, 0); q.lineJoin = 'round'
  line(q, O); q.closePath(); q.fillStyle = C.paper; q.fill(); q.strokeStyle = C.ink; q.lineWidth = 1.5; q.stroke()
  const left = Math.min(...O.filter(p => Math.abs(p[1] + 0.2) < 0.02).map(p => p[0]))
  let k = -N
  return {
    end: 6 * N,
    draw(to) {   // adds the stretch from k to `to`, in steps from the crossing
      for (const math of [false, true]) {
        const a = math ? Math.max(0, k) : k, b = math ? to : Math.min(0, to); if (b <= a) continue
        q.strokeStyle = math ? C.ink : '#8F999F'; q.lineWidth = thin ? 0.7 : math ? 1.2 : 1; q.beginPath()
        for (const p of D.paths) { let on = false; for (let i = a; ; i = Math.min(b, i + 3)) { const e = p.at(i); if (e) { q[on ? 'lineTo' : 'moveTo'](X(e[0]), Y(e[1])); on = true } if (i === b) break } }
        q.stroke()
      }
      k = Math.max(k, to)
      g.clearRect(0, 0, w, h); g.drawImage(ink, 0, 0, w, h)
      g.beginPath(); g.arc(X(0), Y(0), LOCK * r, 0, 7); g.strokeStyle = C.paper; g.lineWidth = thin ? 6 : 8; g.stroke(); g.strokeStyle = C.ink; g.lineWidth = thin ? 2 : 3; g.stroke()
      g.lineWidth = 1; g.beginPath(); g.moveTo(X(0), Y(-LOCK)); g.lineTo(X(0), Y(-0.17)); g.moveTo(X(-0.16), Y(-0.2)); g.lineTo(X(left), Y(-0.2)); g.stroke()
      for (const p of D.paths) { const e = p.at(k); if (e) dot(g, C, X(e[0]), Y(e[1]), thin ? 2.75 : 4, stateOf(p.streak(k))) }
    },
  }
}

export default function Gate({ ctx, path, starts, onKept, onOval }) {
  const box = useRef(null), canvas = useRef(null), play = useRef(() => {}), [D, setD] = useState(null)
  useEffect(() => {   // the sums, a slice per frame, before the figure is on screen
    let raf = 0, go = null
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      io.disconnect(); go = work()
      const run = () => { if (!go.next().done) raf = requestAnimationFrame(run) }; run()
    }, { rootMargin: '900px' })
    function* work() {
      onKept([yield* kept(ctx, { state: ctx.orbit, push: path.push.map(() => 0) }, 7, 0.01), yield* kept(ctx, path, 7, 0.01)])
      const d = yield* arrivals(ctx, starts), a = oval(ctx.hyb.P[d.phase], ctx.hyb.r).map(p => Math.hypot(...p) / LOCK)
      setD(d); onOval([Math.min(...a), Math.max(...a)])
    }
    io.observe(box.current)
    return () => { io.disconnect(); cancelAnimationFrame(raf) }
  }, [])
  useEffect(() => {
    if (!D) return
    let raf = 0, P = null, seen = false, done = false
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const full = () => { P = player(canvas.current, ctx, D); P.draw(P.end); done = true }
    play.current = () => {
      cancelAnimationFrame(raf); P = player(canvas.current, ctx, D); done = false; seen = true
      let t = -N, last = null
      const run = now => { t = Math.min(P.end, t + (last === null ? 0 : Math.min(0.1, (now - last) / 1000)) * RATE * N); last = now; P.draw(Math.floor(t)); if (t < P.end) raf = requestAnimationFrame(run); else if (canvas.current.width !== fitWidth(canvas.current)) full(); else done = true }
      raf = requestAnimationFrame(run)
    }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !seen) play.current() }, { threshold: 0.45 })
    still ? full() : io.observe(box.current)
    const ro = new ResizeObserver(() => { if (canvas.current.width !== fitWidth(canvas.current) && (done || still)) full() }); ro.observe(canvas.current)
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect() }
  }, [D])
  const at = (x, y) => ({ left: `${100 * (x - X0) / (X1 - X0)}%`, top: `${100 * (Y1 - y) / (Y1 - Y0)}%` })
  return <figure>
    <div className="why-gate" ref={box}>
      <canvas ref={canvas} role="img" aria-label="Strips under AI plus math, arriving from far away. The AI steers them in along one stream. When they cross an oval several times wider than the circle, the math takes over and pulls them all to the target in the middle." />
      <span style={{ ...at(-0.21, 0.1), transform: 'translateX(-100%)' }}>Out here,<br />the AI steers</span>
      <span style={{ ...at(-0.17, -0.17), transform: 'translateX(-100%)' }}>In the oval,<br />the math steers</span>
      <span style={at(0, -0.18)}>the circle<br />above</span>
    </div>
    <figcaption className="why-small">{D ? `The final approach of the ${D.paths.length} of ${starts.length} random starts that were on target after 25 beats, timed so that all cross the oval together. The oval shifts a little through the beat. It is drawn at the median crossing time.` : '\u00a0'}</figcaption>
    <button className="text-btn" onClick={() => play.current()}>Watch again</button>
  </figure>
}
const fitWidth = c => Math.round(c.clientWidth * Math.min(2, window.devicePixelRatio || 1))
