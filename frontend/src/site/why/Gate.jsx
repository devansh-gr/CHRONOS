import { useEffect, useRef, useState } from 'react'
import { arrivals, displaced, oval, LOCK } from './facts.js'

const X0 = -0.72, X1 = 0.36, Y0 = -0.4, Y1 = 0.5   // error window, in the units of the figure above

// Real strips arriving under AI + math, seen riding along with the target. Grey: the AI steers. Ink: the math does.
export default function Gate({ ctx, path, starts, onMoved }) {
  const box = useRef(null), [D, setD] = useState(null)
  useEffect(() => {
    let raf = 0, go = null, test = null
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || go) return
      go = arrivals(ctx, starts); io.disconnect()
      const run = () => {
        const r = (test || go).next()
        if (r.done && test) return onMoved(r.value)
        if (r.done) { setD(r.value); test = displaced(ctx, path, 7, 0.01) }
        raf = requestAnimationFrame(run)
      }
      run()
    }, { rootMargin: '600px' })
    io.observe(box.current)
    return () => { io.disconnect(); cancelAnimationFrame(raf) }
  }, [])
  const d = a => line(a.filter((_, i) => i % 3 === 0 || i === a.length - 1)), edge = D && Math.min(...oval(ctx.hyb.P[D.phase], ctx.hyb.r).filter(p => Math.abs(p[1] + 0.2) < 0.02).map(p => p[0]))
  const line = a => 'M' + a.map(([x, y]) => `${x.toFixed(4)} ${(-y).toFixed(4)}`).join('L')
  const at = (x, y) => ({ left: `${100 * (x - X0) / (X1 - X0)}%`, top: `${100 * (Y1 - y) / (Y1 - Y0)}%` })
  return <figure><div className="why-gate" ref={box} role="img" aria-label="Strips under AI plus math, arriving from far away. The AI steers them in along one stream. When they cross an oval several times wider than the limit circle, the math takes over and pulls them to the target in the middle.">
    <svg viewBox={`${X0} ${-Y1} ${X1 - X0} ${Y1 - Y0}`} aria-hidden="true">
      {D && <>
        <path className="why-oval" d={line(oval(ctx.hyb.P[D.phase], ctx.hyb.r))} />
        <path className="why-ai" d={D.paths.map(p => d(p.out)).join('')} />
        <path className="why-math" d={D.paths.map(p => d(p.in)).join('')} />
        <circle className="why-halo" r={LOCK} /><circle className="why-limit" r={LOCK} />
        <path className="why-lead" d={`M0 ${LOCK}V0.17M-0.16 0.2L${edge} 0.2`} />
      </>}
    </svg>
    <span style={{ ...at(-0.21, 0.1), transform: 'translateX(-100%)' }}>Out here,<br />the AI steers</span>
    <span style={{ ...at(-0.17, -0.17), transform: 'translateX(-100%)' }}>In the oval,<br />the math steers</span>
    <span style={at(0, -0.18)}>the circle<br />above</span>
  </div>
  <figcaption className="why-small">{D ? `The final approach of the ${D.paths.length} of ${starts.length} random starts that were on target after 25 beats. The oval shifts a little through the beat. It is drawn at the median crossing time.` : ' '}</figcaption></figure>
}
