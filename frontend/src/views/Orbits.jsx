import { useMemo, useState } from 'react'
import Plot from '../Plot.jsx'
import Tex from '../Tex.jsx'
import { post } from '../api.js'
import { C, ORBIT, layout } from '../theme.js'
import { useAsync } from '../util.js'
import { orbitTraces, Status } from './common.jsx'

const mu = ([re, im]) => (Math.abs(im) > 1e-9 ? `${re.toFixed(4)} ${im < 0 ? '−' : '+'} ${Math.abs(im).toFixed(4)}i` : re.toFixed(4))

export default function Orbits({ system, ic, orbits, orbitsLoading, setTarget }) {
  const [sel, setSel] = useState(null)
  const bg = useAsync(() => post('/api/simulate', { system, ...ic, count: 1, eps: 1e-6, periods: 300 }), [system, ic.x0, ic.v0])
  const data = useMemo(() => {
    const tr = []
    if (bg.data) tr.push({ type: 'scattergl', mode: 'lines', x: bg.data.x[0], y: bg.data.v[0], hoverinfo: 'skip', line: { color: '#3b4048', width: 0.6 } })
    tr.push(...orbitTraces(orbits, () => true, { line: undefined }).map((t, i) => {
      const o = orbits[i], on = !sel || sel === o.id
      return { ...t, type: 'scatter', line: { color: ORBIT[o.period], width: on ? 2.2 : 1, dash: o.period === 1 ? 'solid' : 'dash' }, opacity: on ? 1 : 0.25 }
    }))
    tr.push({ type: 'scatter', mode: 'markers+text', x: orbits.map(o => o.s[0]), y: orbits.map(o => o.s[1]), text: orbits.map(o => o.id),
      textposition: 'bottom right', textfont: { size: 11, color: orbits.map(o => ORBIT[o.period]) },
      hovertemplate: '%{text}: phase-0 point<extra></extra>', marker: { color: orbits.map(o => ORBIT[o.period]), size: 8, line: { color: C.plot, width: 1.5 } } })
    return tr
  }, [orbits, bg.data, sel])
  const lay = useMemo(() => layout({ xaxis: { title: 'position  x' }, yaxis: { title: 'velocity  dx/dt' }, margin: { l: 62, r: 16, t: 14, b: 50 }, uirevision: 'orb' }), [])

  return (
    <div className="view">
      <div className="two-col">
        <div className="card big">
          <div className="card-head"><h3>Periodic orbits embedded in the attractor</h3><span className="note">Grey: one trajectory over 300 T. Solid: period 1; dashed: period 2; dots: phase-0 points.</span></div>
          <Status loading={orbitsLoading} />
          <Plot data={data} layout={lay} className="plot fill" />
        </div>
        <div className="card prose">
          <h3>Identification</h3>
          <p>Fixed points of the stroboscopic map <Tex>{'P^p(\\mathbf{s}) = \\mathbf{s}'}</Tex> are found by Newton iteration, starting from a 13 × 11 grid of seeds, for <Tex>{'p = 1, 2'}</Tex>. Each orbit is then re-integrated with DOP853 together with the variational equation to obtain the monodromy matrix:</p>
          <Tex block>{String.raw`M = \frac{\partial P^p}{\partial \mathbf{s}},\qquad \det M = e^{-\delta p T}`}</Tex>
          <p>The Floquet multipliers <Tex>{'\\mu_i'}</Tex> are the eigenvalues of <Tex>{'M'}</Tex>. <Tex>{'|\\mu| > 1'}</Tex> means the orbit is unstable. The determinant identity (Liouville) is an independent check of the integration. A saddle with one real <Tex>{'\\mu > 1'}</Tex> cannot be stabilized by Pyragas feedback (the odd-number limitation). A flip saddle with <Tex>{'\\mu < -1'}</Tex> can.</p>
        </div>
      </div>
      <div className="card">
        <table className="tbl wide">
          <thead><tr><th>Orbit</th><th>Period</th><th>Phase-0 point (x, ẋ)</th><th>Floquet multipliers μ₁, μ₂</th><th>Type</th><th>‖P(s) − s‖ RK4</th><th>‖P(s) − s‖ DOP853</th><th>det M vs e<sup>−δpT</sup></th><th /></tr></thead>
          <tbody>{orbits.map(o => (
            <tr key={o.id} className={sel === o.id ? 'sel' : ''} onClick={() => setSel(sel === o.id ? null : o.id)}>
              <td><i className="sw" style={{ background: ORBIT[o.period] }} />{o.id}</td><td>{o.period}</td>
              <td className="mono">{o.s[0].toFixed(6)}, {o.s[1].toFixed(6)}</td>
              <td className="mono">{mu(o.mu[0])}, {mu(o.mu[1])}</td>
              <td>{o.type}{o.pyragas_note && <div className="note">Pyragas cannot stabilize this orbit</div>}</td>
              <td className="mono">{o.residual_rk4.toExponential(1)}</td><td className="mono">{o.residual_dop853.toExponential(1)}</td>
              <td className="mono">{o.det_M.toFixed(6)} / {o.det_expected.toFixed(6)}</td>
              <td><button onClick={e => { e.stopPropagation(); setTarget(o.id) }}>Use as control target</button></td>
            </tr>))}
          </tbody>
        </table>
        {!orbitsLoading && !orbits.length && <p className="status">No periodic orbits of period 1 or 2 found for these parameters.</p>}
      </div>
    </div>
  )
}
