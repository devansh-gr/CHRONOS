import { useEffect, useRef, useState } from 'react'

// A whole percentage in fixed-width digits, so a live number does not jitter.
export const Pct = ({ v }) => <span className="pct"><span className="sr">{v}%</span>{[...String(v), '%'].map((c, i) => <i key={i} aria-hidden="true">{c}</i>)}</span>

// Runs a canvas scene only while it is on screen. make({ still }) returns { frame(now), resize?(), destroy?() }; `still` means reduced motion.
// Give root and canvas refs. Returns an error flag: show a plain sentence instead of the canvas when it is true.
// One switch for all motion on the page. Using any control in a scene starts it again.
let paused = false
const setPaused = p => { paused = p; window.dispatchEvent(new Event('motion')) }
export function PauseMotion() {
  const [p, set] = useState(paused)
  useEffect(() => { const on = () => set(paused); window.addEventListener('motion', on); return () => window.removeEventListener('motion', on) }, [])
  return <button className="text-btn pause" onClick={() => setPaused(!p)} aria-label={p ? 'Play all motion' : 'Pause all motion'}>{p ? 'Play' : 'Pause'}</button>
}

export function useScene(root, canvas, make, deps = []) {
  const [error, setError] = useState(false)
  useEffect(() => {
    let raf = 0, S = null, seen = false, on = false
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const loop = now => { if (!paused) raf = requestAnimationFrame(loop); S.frame(now) }
    const lost = e => { e.preventDefault(); on = false; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); setError(true) }
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf)
      on = e.isIntersecting; if (!on) return
      if (!S) try { S = make({ still }) } catch (x) { console.warn(x); setError(true); io.disconnect(); return }
      if (!seen) { seen = true; ro.observe(canvas.current) }
      raf = requestAnimationFrame(loop)
    }, { rootMargin: '120px' })
    const again = () => { cancelAnimationFrame(raf); if (S && on) raf = requestAnimationFrame(loop) }
    const wake = e => { if (paused && (e.type !== 'keydown' || /^( |Enter|Arrow)/.test(e.key)) && e.target.closest('button, [role=slider], canvas')) setPaused(false) }
    const ro = new ResizeObserver(() => { S?.resize?.(); if (paused) again() })
    let mq; const dpr = () => { mq?.removeEventListener('change', dpr); mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`); mq.addEventListener('change', dpr); S?.resize?.() }; dpr()   // moved to another screen
    const c = canvas.current; c.addEventListener('webglcontextlost', lost); io.observe(root.current)
    const el = root.current; window.addEventListener('motion', again); for (const t of ['pointerdown', 'keydown', 'click']) el.addEventListener(t, wake, true)
    return () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); mq.removeEventListener('change', dpr); window.removeEventListener('motion', again); for (const t of ['pointerdown', 'keydown', 'click']) el.removeEventListener(t, wake, true); c.removeEventListener('webglcontextlost', lost); S?.destroy?.() }
  }, deps)
  return error
}
