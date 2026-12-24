import { useRef, useState } from 'react'

// A number that scrubs with horizontal drag (1 step per 3 px, shift for x10) and edits on click.
export default function Scrub({ label, value, min, max, step, digits = 2, onChange }) {
  const [edit, setEdit] = useState(null)
  const drag = useRef(null)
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
  const commit = () => { const v = parseFloat(edit); if (Number.isFinite(v)) onChange(+clamp(v).toFixed(6)); setEdit(null) }
  return (
    <label className="scrub">
      <span className="sym">{label}</span>
      {edit === null
        ? <span className="num" onPointerDown={down}>{value.toFixed(digits)}</span>
        : <input autoFocus className="num" value={edit} onChange={e => setEdit(e.target.value)} onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEdit(null) }} />}
    </label>
  )
}
