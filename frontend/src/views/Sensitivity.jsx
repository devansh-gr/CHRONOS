import { useMemo, useState } from 'react'
import Plot from '../Plot.jsx'
import Tex from '../Tex.jsx'
import { post } from '../api.js'
import { C, TRAJ, layout } from '../theme.js'
import { useAsync, fmt } from '../util.js'
import { Status } from './common.jsx'

// Least-squares slope of mean ln||dx|| over the exponential window: after the separation has grown one decade
// above eps and before it reaches 10^-1.5 (where the attractor's finite size bends the curve over).
function fitSlope(t, logs, eps) {
  const lo = Math.log10(eps) + 1, hi = -1.5
  const mean = t.map((_, j) => logs.reduce((s, r) => s + r[j], 0) / logs.length)
  let j0 = mean.findIndex(v => v > lo), j1 = mean.findIndex(v => v > hi)
  if (j0 < 0 || j1 < 0 || j1 - j0 < 10) return null
  let sx = 0, sy = 0, sxx = 0, sxy = 0, n = j1 - j0
  for (let j = j0; j < j1; j++) { const y = mean[j] * Math.LN10; sx += t[j]; sy += y; sxx += t[j] * t[j]; sxy += t[j] * y }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx), icpt = (sy - slope * sx) / n
  return { slope, icpt, t0: t[j0], t1: t[j1], mean }
}

export default function Sensitivity({ system, ic }) {
  const [eps, setEps] = useState(1e-8)
  const [periods, setPeriods] = useState(10000)
  const sim = useAsync(() => post('/api/simulate', { system, ...ic, count: 9, eps, periods: 80 }), [system, ic.x0, ic.v0, eps])
  const lya = useAsync(() => post('/api/lyapunov', { system, periods, runs: 4 }), [system, periods])
  const d = sim.data, L = lya.data
  const fit = useMemo(() => (d ? fitSlope(d.t, d.log10_sep, eps) : null), [d, eps])

  const sepData = useMemo(() => {
    if (!d) return []
    const tr = d.log10_sep.map((r, k) => ({ type: 'scattergl', mode: 'lines', x: d.t, y: r.map(v => 10 ** v), name: `perturbed ${k + 1}`,
      line: { color: TRAJ[k + 1], width: 1 }, opacity: 0.8, hoverinfo: 'name+y' }))
    if (fit) tr.push({ type: 'scatter', mode: 'lines', name: 'least-squares fit', x: [fit.t0, fit.t1],
      y: [Math.exp(fit.icpt + fit.slope * fit.t0), Math.exp(fit.icpt + fit.slope * fit.t1)], line: { color: C.accent, width: 3 } })
    return tr
  }, [d, fit])
  const sepLay = useMemo(() => layout({ xaxis: { title: 't' }, yaxis: { title: '‖δx(t)‖', type: 'log', exponentformat: 'power', dtick: 1 }, uirevision: 'sep', margin: { l: 66, r: 14, t: 14, b: 46 } }), [])

  const lamData = useMemo(() => {
    if (!L) return []
    const T = (2 * Math.PI) / system.w
    const tr = L.curves.map((c, k) => ({ type: 'scattergl', mode: 'lines', name: `run ${k + 1}`, x: c.period.map(p => p * T), y: c.lam,
      line: { color: TRAJ[k + 1], width: 1.2 }, hovertemplate: 't = %{x:.0f}<br>λ = %{y:.4f}<extra>run ' + (k + 1) + '</extra>' }))
    const x = [L.curves[0].period[0] * T, L.time_per_run]
    tr.push({ type: 'scatter', mode: 'lines', x, y: [L.mean, L.mean], line: { color: C.accent, width: 1.5 }, name: 'mean of final estimates', hoverinfo: 'name+y' })
    return tr
  }, [L, system.w])
  const lamLay = useMemo(() => {
    if (!L) return layout({})
    const band = 2 * Math.max(L.se_runs, L.se_blocks)
    return layout({ xaxis: { title: 't (log scale)', type: 'log', exponentformat: 'power', dtick: 1 }, yaxis: { title: 'running estimate λ(t)', range: [L.mean - 0.15, L.mean + 0.15] },
      margin: { l: 62, r: 14, t: 14, b: 46 },
      shapes: [{ type: 'rect', xref: 'paper', x0: 0, x1: 1, y0: L.mean - band, y1: L.mean + band, fillcolor: 'rgba(224,162,58,0.12)', line: { width: 0 } },
        { type: 'line', xref: 'paper', x0: 0, x1: 1, y0: 0, y1: 0, line: { color: C.axis, width: 1, dash: 'dot' } }] })
  }, [L])

  return (
    <div className="view">
      <div className="toolbar">
        <label>Perturbation radius<select value={eps} onChange={e => setEps(+e.target.value)}>{[1e-10, 1e-8, 1e-6, 1e-4].map(v => <option key={v} value={v}>{v.toExponential(0)}</option>)}</select></label>
        <label>Benettin duration per run<select value={periods} onChange={e => setPeriods(+e.target.value)}>{[2000, 10000, 30000].map(v => <option key={v} value={v}>{v.toLocaleString()} T</option>)}</select></label>
      </div>
      <div className="two-col even">
        <div className="card">
          <div className="card-head"><h3>Separation of nearby trajectories</h3><span className="note">8 states on a circle of radius {eps.toExponential(0)} around the reference</span></div>
          <Status loading={sim.loading && !d} error={sim.error} />
          {d && <Plot data={sepData} layout={sepLay} className="plot mid" />}
          <div className="facts">
            {fit ? <>
              <div><b>{fmt(fit.slope, 4)}</b><span>fitted growth rate of mean ln‖δx‖, t ∈ [{fit.t0.toFixed(0)}, {fit.t1.toFixed(0)}]</span></div>
              <div><b>{fmt(Math.log(10) / fit.slope, 1)}</b><span>time for one decade of growth</span></div>
              {L && <div><b>{fmt(fit.slope / L.mean, 2)}×</b><span>ratio to the Benettin λ<sub>max</sub>; one short window, so it can differ widely</span></div>}
            </> : <div><span>No exponential growth window found: the separation did not grow from ε·10 to 10⁻¹·⁵ within 80 T. This is what a stable regime looks like.</span></div>}
          </div>
          <p className="note">The fit is a finite-time, single-region estimate and is shown for comparison only. The Benettin estimate on the right is the defensible value.</p>
        </div>
        <div className="card">
          <div className="card-head"><h3>Largest Lyapunov exponent: convergence</h3><span className="note">{L ? `${L.runs} independent runs` : ''}</span></div>
          <Status loading={lya.loading && !L} error={lya.error} />
          {L && <Plot data={lamData} layout={lamLay} className="plot mid" />}
          {L && <div className="facts">
            <div><b>{fmt(L.mean, 4)} ± {fmt(L.se_runs, 4)}</b><span>λ<sub>max</sub>, mean ± standard error over runs</span></div>
            <div><b>{fmt(L.se_blocks, 4)}</b><span>standard error from 10 time blocks per run</span></div>
            <div><b>{fmt(L.h_half_check, 4)}</b><span>run 1 repeated with h/2</span></div>
            <div><b>{L.time_per_run.toFixed(0)}</b><span>time units per run ({L.periods.toLocaleString()} T)</span></div>
          </div>}
          {L && <p className="verdict">{L.mean - 2 * L.se_runs > 0 ? 'Positive at the 2σ level: these parameters produce chaos.' : L.mean + 2 * L.se_runs < 0 ? 'Negative at the 2σ level: trajectories converge to a stable attractor.' : 'Not distinguishable from zero at the 2σ level.'}</p>}
        </div>
      </div>
      <div className="card prose method">
        <h3>Method</h3>
        <Tex block>{String.raw`\dot{\boldsymbol\xi} = \begin{pmatrix}0 & 1\\ -\alpha - 3\beta x^2 & -\delta\end{pmatrix}\boldsymbol\xi,\qquad \lambda_{\max} = \lim_{t\to\infty}\frac{1}{t}\sum_{k}\ln\|\boldsymbol\xi(kT)\|,\ \ \|\boldsymbol\xi((k-1)T)\| = 1`}</Tex>
        <p>Benettin method. The tangent vector <Tex>{'\\boldsymbol\\xi'}</Tex> obeys the linearised equation along the trajectory and is integrated with the same RK4 scheme. It is renormalised every forcing period <Tex>{'T'}</Tex>, and the logarithms of the growth factors are averaged. A transient of 200 T is discarded first. Each run starts from a different random state. The shaded band is ±2 standard errors (the larger of the run-to-run and block estimates).</p>
      </div>
    </div>
  )
}
