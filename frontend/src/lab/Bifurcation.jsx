import { useEffect, useRef } from 'react'

// Precomputed x(nT) against gamma (verify_physics.py), with a draggable line bound to gamma.
export default function Bifurcation({ data, gamma, onGamma }) {
  const cv = useRef(null), wrap = useRef(null)
  const g0 = data.gamma[0], g1 = data.gamma[data.gamma.length - 1]
  useEffect(() => {
    const c = cv.current, dpr = Math.min(window.devicePixelRatio || 1, 2)
    const draw = () => {
      const W = wrap.current.clientWidth, H = wrap.current.clientHeight
      c.width = W * dpr; c.height = H * dpr; c.style.width = W + 'px'; c.style.height = H + 'px'
      const ctx = c.getContext('2d')
      ctx.scale(dpr, dpr)
      ctx.fillStyle = '#E6EAEB'; ctx.fillRect(0, 0, W, H)
      const X = g => ((g - g0) / (g1 - g0)) * (W - 40) + 30, Y = x => H / 2 - (x / 1.8) * (H / 2 - 12)
      ctx.strokeStyle = '#CBD3D6'; ctx.lineWidth = 1
      for (let g = 0.2; g < g1; g += 0.1) { ctx.beginPath(); ctx.moveTo(Math.round(X(g)) + 0.5, 0); ctx.lineTo(Math.round(X(g)) + 0.5, H); ctx.stroke() }
      ctx.beginPath(); ctx.moveTo(0, Math.round(Y(0)) + 0.5); ctx.lineTo(W, Math.round(Y(0)) + 0.5); ctx.stroke()
      ctx.fillStyle = 'rgba(20,34,45,0.34)'
      data.gamma.forEach((g, i) => { const px = X(g); for (const x of data.x[i]) ctx.fillRect(px, Y(x), 1, 1) })
      ctx.fillStyle = '#55636C'; ctx.font = '15px "Familjen Grotesk"'
      for (let g = 0.2; g < g1; g += 0.1) ctx.fillText(g.toFixed(1), X(g) + 5, H - 5)
      ctx.fillText('position once per beat, for each table force', 30, 16)
    }
    draw()
    const ro = new ResizeObserver(draw); ro.observe(wrap.current)
    return () => ro.disconnect()
  }, [data, g0, g1])
  const W = () => wrap.current.clientWidth
  const pick = ev => {
    const r = wrap.current.getBoundingClientRect()
    const g = g0 + ((ev.clientX - r.left - 30) / (W() - 40)) * (g1 - g0)
    onGamma(+Math.min(g1, Math.max(g0, g)).toFixed(4))
  }
  const down = ev => {
    pick(ev)
    const up = () => { window.removeEventListener('pointermove', pick); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', pick); window.addEventListener('pointerup', up)
  }
  const left = wrap.current ? ((gamma - g0) / (g1 - g0)) * (W() - 40) + 30 : 0
  return (
    <section className="bif" ref={wrap} onPointerDown={down}>
      <canvas ref={cv} role="img" aria-label="Bifurcation diagram: where strips end up for each table force. Set the table force with its number." />
      {gamma >= g0 && gamma <= g1 && <div className="hairline" style={{ left }}><span>{gamma.toFixed(3)}</span></div>}
    </section>
  )
}
