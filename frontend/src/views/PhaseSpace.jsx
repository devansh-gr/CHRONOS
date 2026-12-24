import { useMemo, useRef, useState, useEffect } from 'react'
import Plotly from 'plotly.js-dist-min'
import Plot from '../Plot.jsx'
import Tex from '../Tex.jsx'
import { post } from '../api.js'
import { C, TRAJ, ORBIT, layout } from '../theme.js'
import { useAsync, usePlayback } from '../util.js'
import { Scrubber, orbitTraces, Status } from './common.jsx'

const EPS = [1e-8, 1e-6, 1e-4, 1e-2]

export default function PhaseSpace({ system, ic, orbits }) {
  const [cfg, setCfg] = useState({ count: 6, eps: 1e-6, periods: 40 })
  const [shown, setShown] = useState({ orbits1: true, orbits2: false, section: true })
  const [hidden, setHidden] = useState({})
  const [sel, setSel] = useState(-1)
  const sim = useAsync(() => post('/api/simulate', { system, ...ic, ...cfg }), [system, ic.x0, ic.v0, cfg])
  const d = sim.data
  const n = d ? d.t.length : 1
  const T = (2 * Math.PI) / system.w
  const perSec = d ? (n / d.t[n - 1]) * T * 1.2 : 1  // 1.2 forcing periods per second
  const [i, playing, setPlaying, seek] = usePlayback(n, perSec)
  const main = useRef(null), ts = useRef(null)

  const count = d ? d.x.length : 0
  const alpha = k => (sel < 0 || sel === k ? 1 : 0.16)

  // static traces: orbits and section; dynamic traces (trajectories + heads) are restyled during playback
  const base = useMemo(() => {
    if (!d) return null
    const tr = []
    for (let k = 0; k < count; k++) tr.push({
      type: 'scattergl', mode: 'lines', name: k ? `perturbed ${k}` : 'reference', hoverinfo: 'name',
      x: d.x[k], y: d.v[k], visible: !hidden[k], opacity: alpha(k) * (k ? 0.62 : 0.9),
      line: { color: TRAJ[k], width: k ? 0.9 : 1.3 },
    })
    tr.push({ type: 'scattergl', mode: 'markers', hoverinfo: 'skip', x: d.x.map(r => r[n - 1]), y: d.v.map(r => r[n - 1]),
      marker: { color: TRAJ.slice(0, count), size: 8, line: { color: C.plot, width: 1.5 } } })
    const per = d.section_index_step
    if (shown.section && per) for (let k = 0; k < count; k++) {
      if (hidden[k]) continue
      const xs = [], vs = []
      for (let j = per; j < n; j += per) { xs.push(d.x[k][j]); vs.push(d.v[k][j]) }
      tr.push({ type: 'scattergl', mode: 'markers', name: `section, ${k ? 'perturbed ' + k : 'reference'}`, hoverinfo: 'x+y+name',
        x: xs, y: vs, opacity: alpha(k), marker: { color: TRAJ[k], size: 6, line: { color: '#0c0e11', width: 1 } } })
    }
    const pick = o => (o.period === 1 && shown.orbits1) || (o.period === 2 && shown.orbits2)
    tr.push(...orbitTraces(orbits, pick, { line: { color: '#0c0e11', width: 5.5 }, hoverinfo: 'skip' }))
    tr.push(...orbitTraces(orbits, pick).map(t => ({ ...t, line: { ...t.line, width: 2.4, dash: 'solid' } })))
    return tr
  }, [d, orbits, shown, hidden, sel]) // eslint-disable-line react-hooks/exhaustive-deps

  const lay = useMemo(() => layout({
    xaxis: { title: 'position  x', zeroline: true }, yaxis: { title: 'velocity  dx/dt', zeroline: true, scaleanchor: undefined },
    margin: { l: 62, r: 16, t: 16, b: 50 }, uirevision: 'phase',
  }), [])

  const tsLay = useMemo(() => layout({
    grid: { rows: 2, columns: 1, roworder: 'top to bottom' }, margin: { l: 56, r: 12, t: 12, b: 44 },
    xaxis: { title: 't', anchor: 'y2' }, yaxis: { title: 'x', domain: [0.54, 1] },
    xaxis2: { matches: 'x', showticklabels: false, anchor: 'y' }, yaxis2: { title: 'dx/dt', domain: [0, 0.46] },
    uirevision: 'ts',
  }), [])
  const tsData = useMemo(() => {
    if (!d) return []
    const out = []
    for (let k = 0; k < count; k++) {
      if (hidden[k]) continue
      const line = { color: TRAJ[k], width: k ? 0.9 : 1.3 }
      out.push({ type: 'scattergl', mode: 'lines', x: d.t, y: d.x[k], xaxis: 'x2', yaxis: 'y', line, opacity: alpha(k), hoverinfo: 'skip' })
      out.push({ type: 'scattergl', mode: 'lines', x: d.t, y: d.v[k], xaxis: 'x', yaxis: 'y2', line, opacity: alpha(k), hoverinfo: 'skip' })
    }
    return out
  }, [d, hidden, sel]) // eslint-disable-line react-hooks/exhaustive-deps

  // playback: slice trajectories to the cursor and move the heads; move the time cursor
  useEffect(() => {
    if (!d || !main.current?.data) return
    const end = i + 1
    Plotly.restyle(main.current, { x: d.x.map(r => r.slice(0, end)), y: d.v.map(r => r.slice(0, end)) }, [...Array(count).keys()])
    Plotly.restyle(main.current, { x: [d.x.map(r => r[i])], y: [d.v.map(r => r[i])] }, [count])
    if (ts.current?.data) Plotly.relayout(ts.current, { shapes: [{ type: 'line', xref: 'x', yref: 'paper', x0: d.t[i], x1: d.t[i], y0: 0, y1: 1, line: { color: C.accent, width: 1 } }] })
  }, [i, d, base]) // eslint-disable-line react-hooks/exhaustive-deps

  const seps = d ? d.log10_sep.map(r => r[i]) : []

  return (
    <div className="view phase">
      <div className="toolbar">
        <label>Trajectories<select value={cfg.count} onChange={e => setCfg({ ...cfg, count: +e.target.value })}>{[2, 4, 6, 8, 12].map(v => <option key={v}>{v}</option>)}</select></label>
        <label>Perturbation radius <Tex>{'\\varepsilon'}</Tex><select value={cfg.eps} onChange={e => setCfg({ ...cfg, eps: +e.target.value })}>{EPS.map(v => <option key={v} value={v}>{v.toExponential(0)}</option>)}</select></label>
        <label>Duration<select value={cfg.periods} onChange={e => setCfg({ ...cfg, periods: +e.target.value })}>{[20, 40, 80, 160].map(v => <option key={v} value={v}>{v} T</option>)}</select></label>
        <span className="sep" />
        <label className="check"><input type="checkbox" checked={shown.section} onChange={e => setShown({ ...shown, section: e.target.checked })} />Section points (phase 0)</label>
        <label className="check"><input type="checkbox" checked={shown.orbits1} onChange={e => setShown({ ...shown, orbits1: e.target.checked })} /><i style={{ background: ORBIT[1] }} />Period-1 orbits</label>
        <label className="check"><input type="checkbox" checked={shown.orbits2} onChange={e => setShown({ ...shown, orbits2: e.target.checked })} /><i style={{ background: ORBIT[2] }} />Period-2 orbits</label>
      </div>
      <div className="phase-grid">
        <div className="card big">
          <div className="card-head"><h3>Phase portrait</h3><span className="note">RK4 trajectories from {count} initial states; scroll to zoom, drag to box-zoom, double-click to reset.</span></div>
          <Status loading={sim.loading && !d} error={sim.error} />
          {base && <Plot data={base} layout={lay} onReady={el => (main.current = el)} className="plot fill" />}
          {d && <Scrubber i={i} n={n} playing={playing} setPlaying={setPlaying} seek={seek} t={d.t[i]} T={T} />}
        </div>
        <div className="side-col">
          <div className="card">
            <div className="card-head"><h3>Time series</h3></div>
            {d && <Plot data={tsData} layout={tsLay} onReady={el => (ts.current = el)} className="plot ts" />}
          </div>
          <div className="card">
            <div className="card-head"><h3>Initial states</h3><span className="note">Click a row to isolate it.</span></div>
            {d && (
              <table className="tbl">
                <thead><tr><th /><th>x₀</th><th>ẋ₀</th><th>‖δx(t)‖ now</th><th>show</th></tr></thead>
                <tbody>{d.x0.map((x0, k) => (
                  <tr key={k} className={sel === k ? 'sel' : ''} onClick={() => setSel(sel === k ? -1 : k)}>
                    <td><i className="sw" style={{ background: TRAJ[k] }} /></td>
                    <td className="mono">{x0.toFixed(7)}</td><td className="mono">{d.v0[k].toFixed(7)}</td>
                    <td className="mono">{k ? (10 ** seps[k - 1]).toExponential(1) : 'reference'}</td>
                    <td onClick={e => e.stopPropagation()}><input type="checkbox" checked={!hidden[k]} onChange={e => setHidden({ ...hidden, [k]: !e.target.checked })} /></td>
                  </tr>))}
                </tbody>
              </table>)}
          </div>
        </div>
      </div>
    </div>
  )
}
