import { useEffect, useRef, useState } from 'react'

// A whole percentage in fixed-width digits, so a live number does not jitter.
export const Pct = ({ v }) => <span className="pct" role="text" aria-label={`${v}%`}>{[...String(v), '%'].map((c, i) => <i key={i} aria-hidden="true">{c}</i>)}</span>

// Runs a canvas scene only while it is on screen. make({ still }) returns { frame(now), resize?(), destroy?() }; `still` means reduced motion.
// Give root and canvas refs. Returns an error flag: show a plain sentence instead of the canvas when it is true.
export function useScene(root, canvas, make, deps = []) {
  const [error, setError] = useState(false)
  useEffect(() => {
    let raf = 0, S = null, seen = false
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const loop = now => { raf = requestAnimationFrame(loop); S.frame(now) }
    const lost = e => { e.preventDefault(); cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); setError(true) }
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf)
      if (!e.isIntersecting) return
      if (!S) try { S = make({ still }) } catch (x) { console.warn(x); setError(true); io.disconnect(); return }
      if (!seen) { seen = true; ro.observe(canvas.current) }
      raf = requestAnimationFrame(loop)
    }, { rootMargin: '120px' })
    const ro = new ResizeObserver(() => S?.resize?.())
    let mq; const dpr = () => { mq?.removeEventListener('change', dpr); mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`); mq.addEventListener('change', dpr); S?.resize?.() }; dpr()   // moved to another screen
    const c = canvas.current; c.addEventListener('webglcontextlost', lost); io.observe(root.current)
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); mq.removeEventListener('change', dpr); c.removeEventListener('webglcontextlost', lost); S?.destroy?.() }
  }, deps)
  return error
}
