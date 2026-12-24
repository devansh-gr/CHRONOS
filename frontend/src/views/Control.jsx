import { useEffect, useMemo, useRef, useState } from 'react'
import Plotly from 'plotly.js-dist-min'
import Plot from '../Plot.jsx'
import Tex from '../Tex.jsx'
import { post } from '../api.js'
import { C, ORBIT, layout } from '../theme.js'
import { fmt, usePlayback } from '../util.js'
import { Scrubber, Status } from './common.jsx'

const DEF = { controller: 'pyragas', kp: 1.3, q_pos: 1, q_vel: 1, r: 0.1, umax: 0.3, sigma: 0, mismatch: 0, periods: 200, on_period: 5, eps: 0.02, hold: 20 }

const METRICS = [
  ['success', 'Stabilized', String.raw`\exists\, t_s:\ e(t) < \varepsilon\ \ \forall t \in [t_s, t_{\mathrm{end}}],\ \ t_{\mathrm{end}} - t_s \ge H\,T`, m => (m.success ? 'yes' : 'no')],
  ['settling_time', 'Settling time', String.raw`t_s - t_{\mathrm{on}}`, m => (m.settling_time == null ? '-' : fmt(m.settling_time, 1))],
  ['rms_error', 'RMS tracking error', String.raw`\Big(\tfrac{1}{t_{\mathrm{end}}-t_{\mathrm{on}}}\textstyle\int_{t_{\mathrm{on}}}^{t_{\mathrm{end}}} e^2\,dt\Big)^{1/2}`, m => fmt(m.rms_error, 4)],
  ['effort', 'Control effort', String.raw`\int_0^{t_{\mathrm{end}}} u^2\,dt`, m => fmt(m.effort, 4)],
  ['peak_u', 'Peak control', String.raw`\max_t |u(t)|`, m => fmt(m.peak_u, 4)],
]

function PhasePanel({ title, run, target, color, i, onReady, tOn, t }) {
  const data = useMemo(() => [
    { type: 'scattergl', mode: 'lines', x: run.x, y: run.v, line: { color, width: 1.1 }, hoverinfo: 'skip' },
    { type: 'scattergl', mode: 'lines', x: [...target.path.map(p => p[0]), target.path[0][0]], y: [...target.path.map(p => p[1]), target.path[0][1]],
      line: { color: ORBIT[target.period], width: 2, dash: 'dash' }, hoverinfo: 'skip' },
    { type: 'scattergl', mode: 'markers', x: [run.x.at(-1)], y: [run.v.at(-1)], marker: { color, size: 9, line: { color: C.plot, width: 1.5 } }, hoverinfo: 'skip' },
  ], [run, target, color])
  const lay = useMemo(() => layout({ xaxis: { title: 'position  x', range: [-1.8, 1.8] }, yaxis: { title: 'velocity  dx/dt', range: [-1.25, 1.35] }, margin: { l: 56, r: 12, t: 30, b: 46 },
    title: { text: title, font: { size: 13, color: C.ink }, x: 0.02, xanchor: 'left', y: 0.985 }, uirevision: title }), [title])
  return <Plot data={data} layout={lay} onReady={onReady} className="plot square" />
}

export default function Control({ system, ic, orbits, target, setExperiment, experiment, meta }) {
  const [cfg, setCfg] = useState(DEF)
  const [orbit, setOrbit] = useState(target)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [rob, setRob] = useState(null)
  const [robCfg, setRobCfg] = useState({ sweep: 'sigma', trials: 40 })
  const [robBusy, setRobBusy] = useState(false)
  useEffect(() => setOrbit(target), [target])
  const o = orbits.find(q => q.id === orbit)
  const body = { system, ...ic, ...cfg, orbit, mismatch: cfg.mismatch / 100 }

  const go = () => {
    setBusy(true); setErr(null)
    post('/api/experiment', body).then(r => setExperiment({ ...r, cfg: { ...cfg, orbit } }), e => setErr(e.message)).finally(() => setBusy(false))
  }
  useEffect(() => { if (!experiment && orbits.length) go() }, [orbits.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const runRob = () => {
    setRobBusy(true)
    const levels = robCfg.sweep === 'sigma' ? [0, 0.001, 0.003, 0.01, 0.03, 0.1] : [-0.1, -0.05, -0.02, 0, 0.02, 0.05, 0.1]
    post('/api/robustness', { ...body, sweep: robCfg.sweep, levels, trials: robCfg.trials, periods: Math.min(cfg.periods, 200) })
      .then(r => setRob({ ...r, controller: cfg.controller, orbit }), e => setErr(e.message)).finally(() => setRobBusy(false))
  }

  const ex = experiment
  const n = ex ? ex.t.length : 1
  const T = (2 * Math.PI) / system.w
  const [i, playing, setPlaying, seek] = usePlayback(n, ex ? (n / ex.t[n - 1]) * T * 2 : 1)
  const left = useRef(null), right = useRef(null), ts = useRef(null)
  useEffect(() => {
    if (!ex) return
    for (const [el, r] of [[left.current, ex.uncontrolled], [right.current, ex.controlled]]) {
      if (!el?.data) continue
      Plotly.restyle(el, { x: [r.x.slice(0, i + 1)], y: [r.v.slice(0, i + 1)] }, [0])
      Plotly.restyle(el, { x: [[r.x[i]]], y: [[r.v[i]]] }, [2])
    }
    if (ts.current?.data) Plotly.relayout(ts.current, { 'shapes[2]': { type: 'line', xref: 'x', yref: 'paper', x0: ex.t[i], x1: ex.t[i], y0: 0, y1: 1, line: { color: C.accent, width: 1 } } })
  }, [i, ex])

  const tsData = useMemo(() => ex ? [
    { type: 'scattergl', mode: 'lines', x: ex.t, y: ex.uncontrolled.e, name: 'uncontrolled', line: { color: C.unc, width: 1 }, xaxis: 'x2', yaxis: 'y' },
    { type: 'scattergl', mode: 'lines', x: ex.t, y: ex.controlled.e, name: 'controlled', line: { color: C.ctl, width: 1.3 }, xaxis: 'x2', yaxis: 'y' },
    { type: 'scattergl', mode: 'lines', x: ex.t, y: ex.controlled.u, name: 'u(t)', line: { color: C.u, width: 1 }, xaxis: 'x', yaxis: 'y2' },
  ] : [], [ex])
  const tsLay = useMemo(() => ex ? layout({
    margin: { l: 62, r: 14, t: 10, b: 44 }, showlegend: true, legend: { orientation: 'h', x: 0, y: 1.08, font: { size: 11, color: C.muted } }, uirevision: 'cts',
    xaxis: { title: 't', anchor: 'y2' }, xaxis2: { matches: 'x', showticklabels: false, anchor: 'y' },
    yaxis: { title: 'e(t) = ‖x − x*(t)‖', type: 'log', domain: [0.42, 1], exponentformat: 'power', dtick: 1 },
    yaxis2: { title: 'u(t)', domain: [0, 0.34], zeroline: true },
    shapes: [
      { type: 'line', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: ex.cfg.eps, y1: ex.cfg.eps, line: { color: C.good, width: 1, dash: 'dot' } },
      { type: 'line', xref: 'x', yref: 'paper', x0: ex.t_on, x1: ex.t_on, y0: 0, y1: 1, line: { color: C.muted, width: 1, dash: 'dash' } },
      { type: 'line', xref: 'x', yref: 'paper', x0: ex.t.at(-1), x1: ex.t.at(-1), y0: 0, y1: 1, line: { color: C.accent, width: 1 } },
    ],
    annotations: [{ xref: 'paper', yref: 'y', x: 1, y: Math.log10(ex.cfg.eps), xanchor: 'right', yanchor: 'bottom', text: `tolerance ε = ${ex.cfg.eps}`, showarrow: false, font: { size: 10, color: C.good } },
      { xref: 'x', yref: 'paper', x: ex.t_on, y: 0.36, xanchor: 'left', text: ' control on', showarrow: false, font: { size: 10, color: C.muted } }],
  }) : {}, [ex])

  const robData = useMemo(() => rob ? [{
    type: 'scatter', mode: 'lines+markers', x: rob.rows.map(r => (rob.sweep === 'sigma' ? String(r.level) : (r.level * 100).toFixed(0) + '%')),
    y: rob.rows.map(r => r.success / r.trials), line: { color: C.ctl, width: 1.5 }, marker: { size: 7, color: C.ctl },
    error_y: { type: 'data', symmetric: false, array: rob.rows.map(r => r.ci95[1] - r.success / r.trials), arrayminus: rob.rows.map(r => r.success / r.trials - r.ci95[0]), color: C.muted, thickness: 1, width: 4 },
    hovertemplate: 'P = %{y:.2f}<extra></extra>',
  }] : [], [rob])
  const robLay = useMemo(() => layout({ margin: { l: 56, r: 12, t: 10, b: 48 }, yaxis: { title: 'P(stabilized)', range: [-0.04, 1.04] },
    xaxis: { title: rob?.sweep === 'sigma' ? 'measurement noise σ' : 'forcing-amplitude mismatch  Δγ/γ', type: 'category' } }), [rob])

  const ctrls = meta.controllers
  const set = (k, v) => setCfg(c => ({ ...c, [k]: v }))
  const num = (k, label, step, help) => (
    <label className="param"><span>{label}</span><input type="number" step={step} value={cfg[k]} onChange={e => set(k, +e.target.value)} />{help && <em>{help}</em>}</label>)
  const mc = ex?.controlled.metrics, mu = ex?.uncontrolled.metrics
  const label = ex ? `${ctrls[ex.cfg.controller].label}${ex.cfg.controller === 'pyragas' ? `, K = ${ex.cfg.kp}` : `, Q = diag(${ex.cfg.q_pos}, ${ex.cfg.q_vel}), R = ${ex.cfg.r}`}` : ''

  return (
    <div className="view control">
      <div className="ctl-grid">
        <div className="card config">
          <h3>Experiment</h3>
          <div className="radio">{Object.entries(ctrls).map(([k, c]) => (
            <label key={k} className={c.available ? '' : 'off'}><input type="radio" name="ctl" disabled={!c.available} checked={cfg.controller === k} onChange={() => set('controller', k)} />{c.label}{!c.available && <em>not implemented</em>}</label>))}
          </div>
          <label className="param stack"><span>Target orbit</span>
            <select value={orbit} onChange={e => setOrbit(e.target.value)}>{orbits.map(q => <option key={q.id} value={q.id}>{q.id}, {q.type}, μ = {q.mu_max.toFixed(2)}</option>)}</select></label>
          {o?.pyragas_note && cfg.controller === 'pyragas' && <p className="warn">{o.id} is a saddle with a single real multiplier above 1. Delayed feedback cannot stabilize it (odd-number limitation). Running it shows the failure.</p>}
          {cfg.controller === 'pyragas' ? <>
            {num('kp', 'Gain K', 0.1)}
            <Tex block>{String.raw`u = K\,[\dot{x}(t - pT) - \dot{x}(t)]`}</Tex>
          </> : <>
            {num('q_pos', 'Q position weight', 0.1)}{num('q_vel', 'Q velocity weight', 0.1)}{num('r', 'R control weight', 0.01)}
            <Tex block>{String.raw`u_k = -K_k(\mathbf{x}_k - \mathbf{x}^*_k)`}</Tex>
            <p className="note">K<sub>k</sub> from the periodic discrete Riccati equation along the target, using the one-step linearisation of the integrator.</p>
          </>}
          {num('umax', 'Actuator limit |u| ≤', 0.05)}
          {num('on_period', 'Control on at (T)', 1)}
          {num('periods', 'Duration (T)', 10)}
          {num('sigma', 'Measurement noise σ', 0.001)}
          {num('mismatch', 'Plant γ mismatch (%)', 1, 'controller uses nominal γ')}
          {num('eps', 'Success tolerance ε', 0.005)}
          {num('hold', 'Hold window H (T)', 1)}
          <button className="primary block" onClick={go} disabled={busy || !o}>{busy ? 'Simulating…' : 'Run experiment'}</button>
          <p className="note">Both runs start from (x₀, ẋ₀) = ({ic.x0}, {ic.v0}) in the sidebar and use the same noise realisation.</p>
          {err && <p className="status bad">{err}</p>}
        </div>

        <div className="ctl-main">
          {!ex && <Status loading={busy} />}
          {ex && <>
            <div className={`verdict-bar ${mc.success ? 'ok' : ex.converged_to ? 'other' : 'fail'}`}>
              <b>{mc.success ? `Stabilized onto ${ex.target.id}` : ex.converged_to ? `Stabilized onto ${ex.converged_to}, not the target ${ex.target.id}` : `Not stabilized onto ${ex.target.id}`}</b>
              <span>{mc.success ? `e(t) stayed below ε = ${ex.cfg.eps} from t = ${(ex.t_on + mc.settling_time).toFixed(1)} to the end (${((ex.t.at(-1) - ex.t_on - mc.settling_time) / T).toFixed(0)} T).`
                : ex.converged_to ? `The run settled on ${ex.converged_to} instead, with u(t) decaying to ${fmt(Math.max(...ex.controlled.u.slice(-50).map(Math.abs)), 1)}. Delayed feedback is model-free: it stabilizes whichever period-${ex.target.period} orbit the trajectory is captured near, not a chosen one.`
                : `e(t) did not remain below ε = ${ex.cfg.eps} for the last ${ex.cfg.hold} T. Final error ${fmt(ex.controlled.e.at(-1), 4)}.`}</span>
            </div>
            <div className="pair">
              <div className="card"><PhasePanel title="Uncontrolled, u = 0" run={ex.uncontrolled} target={ex.target} color={C.unc} i={i} onReady={el => (left.current = el)} /></div>
              <div className="card"><PhasePanel title={`Controlled: ${label}`} run={ex.controlled} target={ex.target} color={C.ctl} i={i} onReady={el => (right.current = el)} /></div>
            </div>
            <div className="card"><Scrubber i={i} n={n} playing={playing} setPlaying={setPlaying} seek={seek} t={ex.t[i]} T={T} /><Plot data={tsData} layout={tsLay} onReady={el => (ts.current = el)} className="plot ts" /></div>
            <div className="card">
              <div className="card-head"><h3>Results</h3><span className="note">e(t) = ‖x(t) − x*(t)‖₂ against the nominal target orbit. t<sub>on</sub> = {ex.t_on.toFixed(2)}, H = {ex.cfg.hold}.</span></div>
              <table className="tbl metrics">
                <thead><tr><th>Metric</th><th>Definition</th><th>Uncontrolled</th><th>Controlled</th></tr></thead>
                <tbody>{METRICS.map(([k, name, tex, f]) => (
                  <tr key={k}><td>{name}</td><td><Tex>{tex}</Tex></td><td className="mono">{f(mu)}</td><td className={`mono ${k === 'success' ? (mc.success ? 'good' : 'bad') : ''}`}>{f(mc)}</td></tr>))}
                </tbody>
              </table>
              {ex.lqr && <p className="note">Closed-loop linearised monodromy multipliers |μ| = {ex.lqr.closed_loop_mu_abs.map(v => v.toExponential(2)).join(', ')} (stable if below 1), Riccati converged in {ex.lqr.sweeps} sweeps, peak gain {fmt(ex.lqr.gain_peak, 2)}.</p>}
            </div>
            <div className="card">
              <div className="card-head"><h3>Robustness</h3>
                <div className="row">
                  <select value={robCfg.sweep} onChange={e => setRobCfg({ ...robCfg, sweep: e.target.value })}><option value="sigma">Measurement noise σ</option><option value="mismatch">Parameter mismatch Δγ/γ</option></select>
                  <select value={robCfg.trials} onChange={e => setRobCfg({ ...robCfg, trials: +e.target.value })}>{[20, 40, 100].map(v => <option key={v} value={v}>{v} initial states</option>)}</select>
                  <button onClick={runRob} disabled={robBusy}>{robBusy ? 'Running…' : 'Run sweep'}</button>
                </div></div>
              {!rob && <p className="note">Runs the current controller and settings from {robCfg.trials} initial states sampled from the free system's attractor, at each level. Reports the success fraction with a 95% Wilson interval.</p>}
              {rob && <div className="two-col even">
                <Plot data={robData} layout={robLay} className="plot short" />
                <table className="tbl"><thead><tr><th>{rob.sweep === 'sigma' ? 'σ' : 'Δγ/γ'}</th><th>stabilized</th><th>95% CI</th><th>median t<sub>s</sub></th><th>mean RMS e</th></tr></thead>
                  <tbody>{rob.rows.map(r => <tr key={r.level}><td className="mono">{rob.sweep === 'sigma' ? r.level : (r.level * 100).toFixed(0) + '%'}</td><td className="mono">{r.success}/{r.trials}</td><td className="mono">[{r.ci95[0].toFixed(2)}, {r.ci95[1].toFixed(2)}]</td><td className="mono">{r.median_settling == null ? '-' : r.median_settling.toFixed(1)}</td><td className="mono">{fmt(r.mean_rms, 4)}</td></tr>)}</tbody></table>
              </div>}
              {rob && <p className="note">{ctrls[rob.controller].label} on {rob.orbit}. With mismatch, the error is still measured against the nominal orbit, which is no longer an exact orbit of the plant.</p>}
            </div>
          </>}
        </div>
      </div>
    </div>
  )
}
