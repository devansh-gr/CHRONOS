import useWidth from './useWidth.js'

// Told apart by line, weight, position and name. Never by hue: blue and red mean on and off target.
const WHO = [
  { id: 'SAC_ROBUST', name: 'AI retrained on noise', short: 'AI retrained', dx: -5, line: { stroke: 'var(--soft)', strokeWidth: 3, strokeDasharray: '0.1 7' }, hollow: true },
  { id: 'SAC_CLEAN', name: 'AI alone', short: 'AI alone', dx: -8, line: { stroke: 'var(--ink)', strokeWidth: 2.5, strokeDasharray: '9 7' } },
  { id: 'LQR', name: 'Math alone', short: 'Math alone', dx: 5, line: { stroke: 'var(--ink)', strokeWidth: 2.5 }, hollow: true },
  { id: 'HYBRID', name: 'AI + math', short: 'AI + math', dx: 0, line: { stroke: 'var(--ink)', strokeWidth: 5 } },
]
// "Level" means the 95% intervals overlap.
const NOTES = [
  ['No noise', 'AI alone and AI + math are level.'],
  ['Noise 0.01', 'AI alone falls to 2.6%. Retrained on noise it reaches 50.5%, level with math alone. AI + math reaches 80.2%.'],
  ['Noise 0.02', 'All four drop. The best is 37.3%.'],
]
const p1 = v => `${(100 * v).toFixed(1)}%`

export default function Test({ bench }) {
  const [box, w] = useWidth(888), small = w < 600
  const at = [0, 0.01, 0.02].map(s => bench.results.find(r => r.u_max === 0.03 && r.sigma === s).controllers)
  const T = small ? 34 : 44, H = small ? 330 : 400, B = T + H, L = small ? 50 : 118, R = small ? 128 : 236
  const X = i => L + (w - L - R) * i / 2, Y = v => B - H * v
  const val = small ? v => `${Math.round(100 * v)}%` : p1
  // Value labels at one noise level, pushed apart so no two touch.
  const spread = i => {
    const g = small ? 19 : 22, a = WHO.map(c => ({ ...c, v: at[i][c.id].capture })).sort((p, q) => q.v - p.v).map(c => ({ ...c, y: Y(c.v) - (i === 1 ? 14 : 0) }))
    if (i === 1) a.find(c => c.id === 'SAC_ROBUST').y = Y(at[1].SAC_ROBUST.capture) + 20
    else for (let k = a.length - 2; k >= 0; k--) a[k].y = Math.min(a[k].y, a[k + 1].y - g)
    return a
  }
  return <div className="proof-test">
    <div className="proof-say">
      <h2>The test</h2>
      <p>1,000 strips start anywhere in the chaos. Random kicks, called noise here, begin on the first beat. After 25 beats, a strip counts if it stayed on target for the last 5.</p>
    </div>
    <figure ref={box}>
      <svg width={w} height={B + 34} aria-hidden="true">
        {[0, 0.5, 1].map(v => <g key={v}><line x1={small ? 0 : 52} x2={X(2)} y1={Y(v)} y2={Y(v)} stroke={v ? 'var(--hair)' : 'var(--ink)'} strokeWidth={v ? 1 : 1.5} />
          {!small && <text x="0" y={Y(v) + 5} className="proof-t proof-soft">{100 * v}%</text>}</g>)}
        {!small && NOTES.map((n, i) => <g key={i}><line x1={X(i)} x2={X(i)} y1={T - 16} y2={B} stroke="var(--hair)" />
          <text x={X(i)} y="16" textAnchor="middle" className="proof-t proof-b">{n[0]}</text></g>)}
        {small && NOTES.map((n, i) => <g key={i}><line x1={X(i)} x2={X(i)} y1={T} y2={B} stroke="var(--hair)" /><text x={X(i)} y={B + 22} textAnchor="middle" className="proof-t">{i ? n[0].slice(6) : 'No noise'}</text></g>)}
        {small && <text x="0" y="16" className="proof-t proof-soft">Share of 1,000 on target. Bars: 95% intervals</text>}
        {!small && <text x={X(0) - 66} y={B + 26} className="proof-t proof-soft">Share of 1,000 strips on target. Upright bars: 95% intervals.</text>}
        {WHO.map(c => <g key={c.id}>
          {at.map((a, i) => { const [lo, hi] = a[c.id].ci95, x = X(i) + c.dx; return <path key={i} d={`M${x},${Y(lo)}V${Y(hi)}M${x - 4},${Y(lo)}h8M${x - 4},${Y(hi)}h8`} stroke="var(--ink)" strokeWidth="1.5" fill="none" /> })}
          <path d={at.map((a, i) => `${i ? 'L' : 'M'}${X(i) + c.dx},${Y(a[c.id].capture)}`).join('')} fill="none" strokeLinecap="round" strokeLinejoin="round" {...c.line} />
          {at.map((a, i) => <circle key={i} cx={X(i) + c.dx} cy={Y(a[c.id].capture)} r={c.id === 'HYBRID' ? 6 : 4.5} fill={c.hollow ? 'var(--ground)' : 'var(--ink)'} stroke={c.line.stroke} strokeWidth="2" />)}
        </g>)}
        {spread(0).map(c => <text key={c.id} x={X(0) - 16} y={c.y + 5} textAnchor="end" className="proof-t">{val(c.v)}</text>)}
        {spread(1).map(c => { const under = c.id === 'SAC_ROBUST'
          return <text key={c.id} x={X(1) + (under ? -14 : 12)} y={c.y + 5} textAnchor={under ? 'end' : 'start'} className="proof-t">{val(c.v)}{c.id === 'SAC_CLEAN' && !small && <tspan dx="10">AI alone</tspan>}</text> })}
        {spread(2).map(c => <text key={c.id} x={X(2) + 16} y={c.y + 5} className="proof-t"><tspan>{val(c.v)}</tspan><tspan x={X(2) + (small ? 50 : 70)} className={c.id === 'HYBRID' ? 'proof-b' : ''}>{small ? c.short : c.name}</tspan></text>)}
      </svg>
      <table className="sr"><caption>Share of 1,000 strips on target after 25 beats, with 95% intervals</caption>
        <thead><tr><th>Controller</th>{NOTES.map(n => <th key={n[0]}>{n[0]}</th>)}</tr></thead>
        <tbody>{[...WHO].reverse().map(c => <tr key={c.id}><th>{c.name}</th>{at.map((a, i) => <td key={i}>{p1(a[c.id].capture)}, {p1(a[c.id].ci95[0])} to {p1(a[c.id].ci95[1])}</td>)}</tr>)}</tbody></table>
    </figure>
    <ul className="proof-notes">{NOTES.map(n => <li key={n[0]}><b>{n[0]}</b>{n[1]}</li>)}</ul>
  </div>
}
