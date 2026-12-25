import { useEffect, useRef, useState } from 'react'

// Colour follows the controller everywhere in the story.
export const CTRL = {
  HYBRID: { label: 'AI + math', color: '#1EE898' },
  SAC_CLEAN: { label: 'Pure AI', color: '#FF6A2A' },
  SAC_ROBUST: { label: 'AI trained on noise', color: '#F5C044' },
  LQR: { label: 'Classical math', color: '#ECE8DF' },
  PYRAGAS: { label: 'Delayed feedback', color: '#8A867E' },
}
const KEYS = ['HYBRID', 'SAC_CLEAN', 'SAC_ROBUST', 'LQR']
const NOISE = [['0.0', 'No noise'], ['0.01', 'Noise 0.01'], ['0.02', 'Noise 0.02']]
const pct = v => `${(100 * v).toFixed(1)}%`

export default function CurvesChart({ curves, horizon }) {
  const box = useRef(null)
  const [w, setW] = useState(820)
  const [sigma, setSigma] = useState('0.01')
  const [hover, setHover] = useState(null)   // period, 1..40
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])

  const narrow = w < 560, n = curves.periods, data = curves.by_sigma[sigma]
  const M = { l: 40, r: narrow ? 50 : 176, t: 26, b: 40 }, H = narrow ? 300 : 400
  const X = p => M.l + (w - M.l - M.r) * p / n, Y = v => H - M.b - (H - M.t - M.b) * v
  const path = k => data[k].locked.map((v, i) => `${i ? 'L' : 'M'}${X(i + 1).toFixed(1)},${Y(v).toFixed(1)}`).join('')

  // End labels: sort by value, then push apart so they never overlap.
  const ends = KEYS.map(k => ({ k, v: data[k].locked[n - 1] })).map(e => ({ ...e, y: Y(e.v), ly: Y(e.v) })).sort((a, b) => a.y - b.y)
  const gap = 18, last = ends.length - 1
  for (let i = 1; i <= last; i++) ends[i].ly = Math.max(ends[i].ly, ends[i - 1].ly + gap)
  ends[last].ly = Math.min(ends[last].ly, H - M.b)
  for (let i = last - 1; i >= 0; i--) ends[i].ly = Math.min(ends[i].ly, ends[i + 1].ly - gap)

  const pick = e => {
    const r = e.currentTarget.getBoundingClientRect()
    setHover(Math.max(1, Math.min(n, Math.round((e.clientX - r.left - M.l) / (w - M.l - M.r) * n))))
  }
  const key = e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (d) { e.preventDefault(); setHover(h => Math.max(1, Math.min(n, (h ?? horizon) + d))) }
    if (e.key === 'Escape') setHover(null)
  }

  return <figure className="chart" ref={box}>
    <div className="chart-head">
      <figcaption>Share of 1,000 states on track, by time</figcaption>
      <div className="switch" role="group" aria-label="Noise level">
        {NOISE.map(([k, l]) => <button key={k} aria-pressed={sigma === k} onClick={() => setSigma(k)}>{l}</button>)}
      </div>
    </div>
    <div className="keys">{KEYS.map(k => <span key={k}><i style={{ background: CTRL[k].color }} />{CTRL[k].label}</span>)}</div>
    <div className="plot">
      <svg width={w} height={H} tabIndex={0} role="img" aria-label={`Share of states on track after 1 to ${n} shakes for four controllers. Arrow keys read values.`}
        onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHover(null)} onKeyDown={key} onBlur={() => setHover(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map(v => <g key={v}>
          <line className="grid" x1={M.l} x2={w - M.r} y1={Y(v)} y2={Y(v)} />
          <text className="tick" x={M.l - 8} y={Y(v) + 4} textAnchor="end">{100 * v}%</text>
        </g>)}
        {[0, 10, 20, 30, 40].map(p => <text key={p} className="tick" x={X(p)} y={H - M.b + 18} textAnchor="middle">{p}</text>)}
        <text className="tick" x={X(n / 2)} y={H - 4} textAnchor="middle">Shakes (forcing periods)</text>
        <line className="ref" x1={X(horizon)} x2={X(horizon)} y1={M.t - 6} y2={H - M.b} />
        <text className="tick" x={X(horizon)} y={M.t - 12} textAnchor="middle">Benchmark ends at {horizon}</text>
        {[...KEYS].reverse().map(k => <path key={k} d={path(k)} fill="none" stroke={CTRL[k].color} strokeWidth={k === 'HYBRID' ? 2.75 : 2} strokeLinejoin="round" strokeLinecap="round" />)}
        {ends.map(e => <g key={e.k}>
          {Math.abs(e.ly - e.y) > 3 && <line className="lead" x1={X(n) + 6} y1={e.y} x2={X(n) + 13} y2={e.ly} />}
          <circle cx={X(n)} cy={e.y} r="4" fill={CTRL[e.k].color} stroke="#050608" strokeWidth="2" />
          <text className="end" x={X(n) + 16} y={e.ly + 4}><tspan className="num">{Math.round(100 * e.v)}%</tspan>{!narrow && <tspan dx="7">{CTRL[e.k].label}</tspan>}</text>
        </g>)}
        {hover && <g>
          <line className="cross" x1={X(hover)} x2={X(hover)} y1={M.t} y2={H - M.b} />
          {KEYS.map(k => <circle key={k} cx={X(hover)} cy={Y(data[k].locked[hover - 1])} r="4" fill={CTRL[k].color} stroke="#050608" strokeWidth="2" />)}
        </g>}
      </svg>
      {hover && <div className="tip" style={hover > n * 0.5 ? { right: w - X(hover) + 12 } : { left: X(hover) + 12 }}>
        <b>After {hover} shake{hover > 1 ? 's' : ''}</b>
        {[...KEYS].sort((a, b) => data[b].locked[hover - 1] - data[a].locked[hover - 1]).map(k =>
          <div key={k}><i style={{ background: CTRL[k].color }} /><span>{CTRL[k].label}</span><em>{pct(data[k].locked[hover - 1])}</em></div>)}
      </div>}
    </div>
    <details className="numbers">
      <summary>Show these numbers as a table</summary>
      <div className="scroll"><table>
        <thead><tr><th>Shakes</th>{KEYS.map(k => <th key={k}>{CTRL[k].label}</th>)}</tr></thead>
        <tbody>{[5, 10, 15, 20, 25, 30, 35, 40].map(p => <tr key={p}><td>{p}</td>{KEYS.map(k => <td key={k}>{pct(data[k].locked[p - 1])}</td>)}</tr>)}</tbody>
      </table></div>
    </details>
  </figure>
}
