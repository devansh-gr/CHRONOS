import { useCallback, useEffect, useRef, useState } from 'react'

export function useAsync(fn, deps, auto = true) {
  const [state, set] = useState({ data: null, error: null, loading: auto })
  const seq = useRef(0)
  const run = useCallback((...args) => {
    const id = ++seq.current
    set(s => ({ ...s, loading: true, error: null }))
    return fn(...args).then(d => { if (id === seq.current) set({ data: d, error: null, loading: false }); return d },
      e => { if (id === seq.current) set(s => ({ ...s, error: e.message, loading: false })) })
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (auto) run() }, [run, auto])
  return { ...state, run }
}

// Playback over sample indices: returns [index, playing, setPlaying, setIndex].
export function usePlayback(length, samplesPerSecond) {
  const [i, setI] = useState(length - 1)
  const [playing, setPlaying] = useState(false)
  const pos = useRef(length - 1)
  useEffect(() => { pos.current = length - 1; setI(length - 1); setPlaying(false) }, [length])
  useEffect(() => {
    if (!playing) return
    let raf, last = performance.now()
    if (pos.current >= length - 1) pos.current = 0
    const tick = now => {
      pos.current = Math.min(length - 1, pos.current + ((now - last) / 1000) * samplesPerSecond)
      last = now
      setI(Math.floor(pos.current))
      if (pos.current >= length - 1) { setPlaying(false); return }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, length, samplesPerSecond])
  const seek = v => { pos.current = v; setI(v) }
  return [i, playing, setPlaying, seek]
}

export const fmt = (v, d = 3) => (v == null || Number.isNaN(v) ? '-' : Math.abs(v) !== 0 && (Math.abs(v) < 1e-3 || Math.abs(v) >= 1e5) ? v.toExponential(2) : v.toFixed(d))
