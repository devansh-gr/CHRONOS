import { useMemo, useState } from 'react'
import Plot from '../Plot.jsx'
import Tex from '../Tex.jsx'
import { post } from '../api.js'
import { C, layout } from '../theme.js'
import { useAsync } from '../util.js'
import { Status } from './common.jsx'

export default function Bifurcation({ system, ic }) {
  const [draft, setDraft] = useState({ gmin: 0.2, gmax: 0.65, count: 800, transient: 300, record: 150 })
  const [cfg, setCfg] = useState(draft)
  const bif = useAsync(() => post('/api/bifurcation', { system, ...ic, ...cfg }), [system, ic.x0, ic.v0, cfg])
  const d = bif.data

  const data = useMemo(() => {
    if (!d) return []
    const xs = [], ys = []
    d.gamma.forEach((g, i) => { for (const v of d.x[i]) { xs.push(g); ys.push(v) } })
    return [
      { type: 'scattergl', mode: 'markers', x: xs, y: ys, xaxis: 'x', yaxis: 'y', hoverinfo: 'x+y',
        marker: { size: 1.6, color: C.cloud, opacity: 0.55 } },
      { type: 'scattergl', mode: 'lines', x: d.gamma, y: d.lam, xaxis: 'x', yaxis: 'y2', line: { color: C.ctl, width: 1.2 },
        hovertemplate: 'γ = %{x:.4f}<br>λ = %{y:.4f}<extra></extra>' },
    ]
  }, [d])
  const lay = useMemo(() => layout({
    margin: { l: 62, r: 16, t: 14, b: 48 }, uirevision: 'bif',
    xaxis: { title: 'forcing amplitude  γ', anchor: 'y2' },
    yaxis: { title: 'x on section φ = 0', domain: [0.34, 1] },
    yaxis2: { title: 'λ<sub>max</sub>', domain: [0, 0.27], zeroline: true, zerolinecolor: '#565d66' },
    shapes: [{ type: 'line', xref: 'x', yref: 'paper', x0: system.g, x1: system.g, y0: 0, y1: 1, line: { color: C.accent, width: 1, dash: 'dot' } }],
    annotations: [{ xref: 'x', yref: 'paper', x: system.g, y: 1, yanchor: 'bottom', text: `current γ = ${system.g}`, showarrow: false, font: { size: 11, color: C.accent } }],
  }), [system.g])

  const field = (k, label, step) => (
    <label>{label}<input type="number" step={step} value={draft[k]} onChange={e => setDraft({ ...draft, [k]: +e.target.value })} /></label>
  )
  return (
    <div className="view">
      <div className="toolbar">
        {field('gmin', 'γ from', 0.01)}{field('gmax', 'to', 0.01)}{field('count', 'Values', 50)}{field('transient', 'Transient (T)', 50)}{field('record', 'Recorded (T)', 10)}
        <button className="primary" onClick={() => setCfg(draft)} disabled={bif.loading}>{bif.loading ? 'Computing…' : 'Compute'}</button>
        {d && <span className="note">{(d.gamma.length * d.record).toLocaleString()} section points</span>}
      </div>
      <div className="two-col wide">
        <div className="card big">
          <div className="card-head"><h3>Bifurcation diagram and largest Lyapunov exponent</h3></div>
          <Status loading={bif.loading && !d} error={bif.error} />
          {d && <Plot data={data} layout={lay} className="plot fill" />}
        </div>
        <div className="card prose">
          <h3>Method</h3>
          <p>For each of {cfg.count} values of <Tex>{'\\gamma'}</Tex> in [{cfg.gmin}, {cfg.gmax}], the system starts from the sidebar's initial state and runs for {cfg.transient} forcing periods, which are discarded. Then <Tex>{'x'}</Tex> is recorded on the section <Tex>{'\\varphi = 0'}</Tex> for {cfg.record} periods.</p>
          <p>The lower panel is the Benettin estimate of <Tex>{'\\lambda_{\\max}'}</Tex> over those same {cfg.record} periods. It is a short estimate, so it is noisy, but its sign agrees with the upper panel: a finite set of points means periodic motion with <Tex>{'\\lambda < 0'}</Tex>, and a filled band means chaotic motion with <Tex>{'\\lambda > 0'}</Tex>.</p>
          <p>Every <Tex>{'\\gamma'}</Tex> starts from the same state rather than continuing the previous attractor. Where two attractors coexist, the diagram shows the one reached from that state.</p>
        </div>
      </div>
    </div>
  )
}
