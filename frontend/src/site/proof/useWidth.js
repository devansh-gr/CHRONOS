import { useEffect, useRef, useState } from 'react'
// Width of a box in px, so chart text keeps its real size at every width.
export default function useWidth(start) {
  const ref = useRef(null), [w, setW] = useState(start)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}
