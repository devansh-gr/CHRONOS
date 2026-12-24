import { ORBIT } from '../theme.js'

export function Scrubber({ i, n, playing, setPlaying, seek, t, T }) {
  return (
    <div className="scrub">
      <button onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play'}>{playing ? 'Pause' : i >= n - 1 ? 'Replay' : 'Play'}</button>
      <input type="range" min="0" max={n - 1} value={i} onChange={e => { setPlaying(false); seek(+e.target.value) }} aria-label="Time" />
      <span className="mono">t = {t.toFixed(2)} <em>({(t / T).toFixed(2)} T)</em></span>
    </div>
  )
}

// One closed dashed trace per periodic orbit (path covers p periods, so it closes on itself).
export function orbitTraces(orbits, filter = () => true, extra = {}) {
  return orbits.filter(filter).map(o => ({
    type: 'scattergl', mode: 'lines', name: `${o.id} (${o.type})`, hoverinfo: 'name',
    x: [...o.path.map(p => p[0]), o.path[0][0]], y: [...o.path.map(p => p[1]), o.path[0][1]],
    line: { color: ORBIT[o.period] || '#999', width: 1.6, dash: 'dash' }, ...extra,
  }))
}

export function Status({ loading, error, children }) {
  if (error) return <p className="status bad">{error}</p>
  if (loading) return <p className="status">Computing…</p>
  return children || null
}
