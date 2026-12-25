import { useEffect, useId, useRef, useState } from 'react'

// A number that scrubs with horizontal drag (1 step per 3 px, shift for x10) and edits on click.
export default function Scrub({ label, value, min, max, step, digits = 2, onChange }) {
  const [edit, setEdit] = useState(null)
  const drag = useRef(null), num = useRef(null), back = useRef(false), id = useId()
  useEffect(() => { if (edit === null && back.current) { back.current = false; num.current.focus() } }, [edit])   // after typing, the keyboard stays on the number
  const clamp = v => Math.min(max, Math.max(min, Math.round(v / step) * step))
  const down = ev => {
    ev.preventDefault()
    drag.current = { x: ev.clientX, v: value, moved: false }
    const mv = e => {
      const dx = e.clientX - drag.current.x
      if (Math.abs(dx) > 2) drag.current.moved = true
      onChange(+clamp(drag.current.v + Math.round(dx / 3) * step * (e.shiftKey ? 10 : 1)).toFixed(6))
    }
    const up = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up)
      if (!drag.current.moved) setEdit(String(value))
    }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }
  const keys = e => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]
    if (d) { e.preventDefault(); onChange(+clamp(value + d * step * (e.shiftKey ? 10 : 1)).toFixed(6)) }
    if (e.key === 'Enter') { e.preventDefault(); setEdit(String(value)) }
  }
  const commit = () => { const v = parseFloat(edit); if (Number.isFinite(v)) onChange(+clamp(v).toFixed(6)); setEdit(null) }
  return (
    <label className="scrub">
      <span className="sym" id={id}>{label}</span>
      {edit === null
        ? <span className="num" ref={num} role="spinbutton" aria-labelledby={id} tabIndex={0} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} onPointerDown={down} onKeyDown={keys}>{value.toFixed(digits).replace('-', '−')}</span>
        : <input autoFocus className="num" aria-labelledby={id} value={edit} onChange={e => setEdit(e.target.value)} onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') back.current = true; if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEdit(null) }} />}
    </label>
  )
}
