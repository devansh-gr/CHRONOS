import results from './results.json'

const REPO = 'https://github.com/devansh-gr/CHRONOS', BASE = import.meta.env.BASE_URL
const LINES = [['HYBRID', 'Hybrid'], ['SAC_CLEAN', 'SAC (clean)'], ['SAC_ROBUST', 'SAC (robust)'], ['LQR', 'Periodic LQR']]
const row = (sigma, id) => results.table.find(t => t.sigma === sigma).rows.find(r => r.id === id), cap = (sigma, id) => row(sigma, id).capture

function Panel({ data }) {
  const W = 340, H = 268, L = 40, R = 10, T = 30, B = 44, x = t => L + t / 40 * (W - L - R), y = c => H - B - c / 100 * (H - T - B)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Noise ${data.sigma}. States captured after 25 and 40 periods: ${LINES.map(([id, n]) => `${n} ${data[id][24]}% and ${data[id][39]}%`).join(', ')}.`}>
      <text x={(L + W - R) / 2} y="18" textAnchor="middle"><tspan className="var">σ</tspan> = {data.sigma}</text>
      {[0, 20, 40, 60, 80, 100].map(c => <g key={c}><line className="grid" x1={L} x2={W - R} y1={y(c)} y2={y(c)} /><text className="tick" x={L - 6} y={y(c) + 4} textAnchor="end">{c}</text></g>)}
      {[0, 10, 20, 30, 40].map(t => <g key={t}><line className="grid" x1={x(t)} x2={x(t)} y1={T} y2={H - B} /><text className="tick" x={x(t)} y={H - B + 17} textAnchor="middle">{t}</text></g>)}
      <line className="horizon" x1={x(25)} x2={x(25)} y1={T} y2={H - B} />
      <rect className="frame" x={L} y={T} width={W - L - R} height={H - T - B} />
      {[...LINES].reverse().map(([id]) => <polyline key={id} className={`curve ${id}`} points={data[id].map((c, i) => `${x(i + 1).toFixed(1)},${y(c).toFixed(1)}`).join(' ')} />)}
      <text className="tick" x={(L + W - R) / 2} y={H - 8} textAnchor="middle">Time (periods)</text>
    </svg>
  )
}

export default function App() {
  return (
    <main>
      <header>
        <h1>Combining a learned targeting policy with periodic LQR to stabilise an unstable orbit of a chaotic oscillator</h1>
        <p className="author">Devansh Gaur</p>
        <p className="date">December 2026</p>
        <nav aria-label="Paper, code and simulation">
          <a href={`${BASE}chronos_note.pdf`}>Read the Technical Note (PDF)</a>
          <a href={REPO}>Source Code on GitHub</a>
          <a href={`${BASE}lab/`}>Open the 65,536-State GPU Lab (/lab/)</a>
        </nav>
      </header>

      <section className="abstract">
        <h2>Abstract</h2>
        <p>Stabilisation of an unstable periodic orbit embedded in a chaotic attractor requires two capabilities: transport of the state to the neighbourhood of the orbit, and rejection of disturbances once it has arrived. This note compares delayed feedback, periodic linear-quadratic regulation (LQR), a Soft Actor-Critic (SAC) policy, and a hybrid of the last two on the forced double-well Duffing oscillator, with the control force limited to 6% of the forcing amplitude. The hybrid applies the learned policy outside an ellipsoid defined by the periodic Riccati solution and LQR inside it, without retraining. Over 1000 initial states and a horizon of 25 forcing periods, the hybrid captured {cap(0, 'HYBRID')}% of states without noise, compared with {cap(0, 'SAC_CLEAN')}% for SAC and {cap(0, 'LQR')}% for LQR. Under process noise of intensity 0.01 the hybrid captured {cap(0.01, 'HYBRID')}%, whereas SAC fell to {cap(0.01, 'SAC_CLEAN')}% and LQR captured {cap(0.01, 'LQR')}%. The advantage over SAC in the noise-free case lies within the statistical uncertainty; the advantage under noise does not. The study is restricted to one low-dimensional plant with a known model, full state measurement and one training seed per policy.</p>
      </section>

      <figure className="wide">
        <p className="ylabel">States captured (%)</p>
        <div className="panels">{results.curves.map(c => <Panel key={c.sigma} data={c} />)}</div>
        <ul className="legend">{LINES.map(([id, n]) => <li key={id}><svg viewBox="0 0 36 8" aria-hidden="true"><line className={`curve ${id}`} x1="0" x2="36" y1="4" y2="4" /></svg>{n}</li>)}</ul>
        <figcaption><b>Figure 2.</b> Fraction of the 1000 test states within tolerance for the preceding 5 periods, evaluated at the end of each period, at a force limit of 0.03. The dotted line marks the 25-period horizon used in Table 2. For <i>σ</i> &gt; 0 these runs use a different noise stream from Table 2, so their values at 25 periods differ slightly.</figcaption>
      </figure>

      <figure className="wide">
        <figcaption><b>Table 2.</b> Results at a force limit of 0.03 over 1000 test states and 25 periods. Capture and its 95% Wilson interval are in per cent, and settling time is in forcing periods. The highest capture at each noise level is in bold.</figcaption>
        <div className="scroll" tabIndex="0" role="region" aria-label="Table 2">
          <table>
            <thead><tr><th scope="col"><i>σ</i></th><th scope="col">Controller</th><th scope="col">Capture</th><th scope="col">95% interval</th><th scope="col">Settling</th><th scope="col">Effort</th><th scope="col">RMSE</th><th scope="col">Setting</th></tr></thead>
            {results.table.map(t => {
              const best = Math.max(...t.rows.map(r => +r.capture))
              return <tbody key={t.sigma}>{t.rows.map((r, i) => (
                <tr key={r.id}>
                  {i === 0 && <th scope="rowgroup" rowSpan={t.rows.length}>{t.sigma}</th>}
                  <th scope="row">{r.name}</th><td>{+r.capture === best ? <b>{r.capture}</b> : r.capture}</td><td>[{r.ci.join(', ')}]</td><td>{r.settling}</td><td>{r.effort}</td><td>{r.rmse}</td><td>{r.setting}</td>
                </tr>))}</tbody>
            })}
          </table>
        </div>
      </figure>

      <section>
        <h2>What this does and does not prove</h2>
        <ul className="claims">
          <li><b>It shows a large gain under noise.</b> At <i>σ</i> = 0.01 the hybrid captured {cap(0.01, 'HYBRID')}% of states, against {cap(0.01, 'LQR')}% for LQR, {cap(0.01, 'SAC_ROBUST')}% for SAC retrained with noise and {cap(0.01, 'SAC_CLEAN')}% for the original SAC policy. The policy inside the hybrid was not retrained.</li>
          <li><b>It does not show a gain over SAC without noise.</b> {cap(0, 'HYBRID')}% and {cap(0, 'SAC_CLEAN')}% have overlapping intervals.</li>
          <li><b>The two parts do different jobs.</b> SAC brings states to the orbit and LQR holds them there. SAC alone settles 0.018 to 0.034 away from the orbit, with a tolerance of 0.05, so it starts with about half its margin already used.</li>
          <li><b>It says nothing yet about other systems or hardware.</b> This is one simulated oscillator with a known model and exact measurements, one training run per policy and no stability proof. At <i>σ</i> = 0.02 the hybrid still fails for most states ({cap(0.02, 'HYBRID')}% captured).</li>
        </ul>
      </section>
    </main>
  )
}
