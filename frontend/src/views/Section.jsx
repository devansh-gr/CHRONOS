import { useEffect, useMemo, useState } from 'react'
import Plot from '../Plot.jsx'
import Tex from '../Tex.jsx'
import { post } from '../api.js'
import { C, ORBIT, layout } from '../theme.js'
import { useAsync } from '../util.js'
import { Status } from './common.jsx'

export default function Section({ system, ic, orbits, experiment, meta }) {
  const [phase, setPhase] = useState(0)
  const [applied, setApplied] = useState(0)
  const [count, setCount] = useState(6000)
  const [show, setShow] = useState({ orbits: true, control: true })
  useEffect(() => { const id = setTimeout(() => setApplied(phase), 180); return () => clearTimeout(id) }, [phase])
  const sec = useAsync(() => post('/api/section', { system, ...ic, phase_deg: applied, count, transient: 100 }), [system, ic.x0, ic.v0, applied, count])
  const n = meta.steps_per_period
  const j = Math.round((applied / 360) * n) % n

  const data = useMemo(() => {
    if (!sec.data) return []
    const tr = [{ type: 'scattergl', mode: 'markers', name: 'free system', showlegend: false, x: sec.data.x, y: sec.data.v, hoverinfo: 'x+y',
      marker: { color: C.cloud, size: 2.2, opacity: 0.75 } }]
    if (show.orbits) for (const o of orbits) {
      const pts = Array.from({ length: o.period }, (_, m) => o.path[(j + m * n) % o.path.length])
      tr.push({ type: 'scatter', mode: 'markers', name: `${o.id}, ${o.type}`, showlegend: true, x: pts.map(p => p[0]), y: pts.map(p => p[1]),
        hovertemplate: `${o.id}, ${o.type}<br>x = %{x:.5f}<br>ẋ = %{y:.5f}<extra></extra>`,
        marker: { symbol: o.period === 1 ? 'circle-open' : 'diamond-open', size: 13, color: ORBIT[o.period], line: { width: 2 } } })
    }
    if (show.control && experiment && applied === 0) {
      const s = experiment.controlled.section
      tr.push({ type: 'scattergl', mode: 'markers', name: 'controlled run', x: s.x, y: s.v,
        hovertemplate: 't = %{text:.1f}<br>x = %{x:.5f}<br>ẋ = %{y:.5f}<extra>controlled</extra>', text: s.t,
        marker: { color: s.t, colorscale: [[0, '#2b5f86'], [1, C.ctl]], size: 6, line: { width: 0 } } })
    }
    return tr
  }, [sec.data, orbits, show, experiment, j, applied, n])

  const lay = useMemo(() => layout({ xaxis: { title: 'position  x' }, yaxis: { title: 'velocity  dx/dt' }, margin: { l: 62, r: 16, t: 44, b: 50 }, uirevision: 'sec', showlegend: true,
    legend: { orientation: 'h', x: 0, y: 1.01, yanchor: 'bottom', font: { size: 11.5, color: C.ink } } }), [])

  return (
    <div className="view">
      <div className="toolbar">
        <label className="grow">Forcing phase <Tex>{'\\varphi'}</Tex>
          <input type="range" min="0" max="358.2" step="1.8" value={phase} onChange={e => setPhase(+e.target.value)} />
          <span className="mono">{phase.toFixed(1)}°</span></label>
        <label>Points<select value={count} onChange={e => setCount(+e.target.value)}>{[2000, 6000, 15000].map(v => <option key={v}>{v}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={show.orbits} onChange={e => setShow({ ...show, orbits: e.target.checked })} />Periodic points</label>
        <label className="check" title={applied ? 'Controlled samples exist only at phase 0' : ''}><input type="checkbox" disabled={!experiment || applied !== 0} checked={show.control} onChange={e => setShow({ ...show, control: e.target.checked })} />Controlled run {experiment ? '' : '(run an experiment first)'}</label>
      </div>
      <div className="two-col">
        <div className="card big">
          <div className="card-head"><h3>Stroboscopic section at <Tex>{`\\varphi = ${applied.toFixed(1)}^\\circ`}</Tex></h3><span className="note">{sec.data ? `${sec.data.x.length} points after 100 transient periods` : ''}</span></div>
          <Status loading={sec.loading && !sec.data} error={sec.error} />
          {sec.data && <Plot data={data} layout={lay} className="plot fill" />}
        </div>
        <div className="card prose">
          <h3>What is plotted</h3>
          <Tex block>{String.raw`\Sigma_\varphi = \{(x(t),\dot{x}(t)) : \omega t \equiv \varphi \pmod{2\pi}\}`}</Tex>
          <p>The forcing makes the flow nonautonomous with period <Tex>{'T'}</Tex>, so the state space is <Tex>{String.raw`\mathbb{R}^2 \times S^1`}</Tex>. Each point is the state of one long trajectory sampled once per forcing period, always at the same phase <Tex>{'\\varphi'}</Tex>. This turns the flow into the map <Tex>{String.raw`P_\varphi: \Sigma_\varphi \to \Sigma_\varphi`}</Tex>.</p>
          <p>A period-<Tex>{'p'}</Tex> orbit appears as <Tex>{'p'}</Tex> fixed points of <Tex>{'P^p'}</Tex>. Circles are period-1 orbits, diamonds period-2. A fractal set of points indicates a strange attractor; a finite set of points would indicate periodic motion.</p>
          <p>Moving <Tex>{'\\varphi'}</Tex> slides the section around the forcing cycle; the periodic points move with it because they are the same orbits seen at a different phase.</p>
          {experiment && <p>The controlled run (target {experiment.target.id}) is shown at <Tex>{'\\varphi = 0'}</Tex>, coloured by time: dark early, light late. A stabilized run collapses onto the target's periodic points.</p>}
        </div>
      </div>
    </div>
  )
}
