import CurvesChart, { CTRL } from './CurvesChart.jsx'
import Wells from './Wells.jsx'
import HandOff from './HandOff.jsx'
import './story.css'

// RANDOM_DROPS: measured, not in the preset. Source: launch/gpu_parity.json, random_drops_24T
// (12 clouds of 65,536 states, 5 T lock rule). Whole percent, [min, max] over the clouds.
export const RANDOM_DROPS = {
  drops: 12, at: 24,
  clean: { hybrid: [79, 100], sac: [76, 100], lqr: [33, 60] },
  noisy: { hybrid: [68, 92], sac: [3, 3], lqr: [38, 61] },   // noise 0.01; sac is 2.6 to 3.3
}
// Same file, error_quantiles_20T_sigma_0_01.SAC_CLEAN: share inside the ring at one instant, share locked.
export const NOISY_AI = { inside: 65, locked: 3 }

const pc = v => `${(100 * v).toFixed(1)}%`
const rg = ([a, b]) => `${a} to ${b}%`
const COLS = ['HYBRID', 'SAC_CLEAN', 'SAC_ROBUST', 'LQR', 'PYRAGAS']   // chart order, and the first two fit on a phone

function Results({ rows, strong }) {
  const line = (r, name) => {
    const v = COLS.map(k => r.controllers[k]), best = v.reduce((a, b) => b && b.capture > a.capture ? b : a)
    return <tr key={name}><td>{name}</td>{v.map((x, i) => <td key={COLS[i]} className={x && x.ci95[1] >= best.ci95[0] ? 'best' : ''}>{x ? pc(x.capture) : 'not trained'}</td>)}</tr>
  }
  return <div className="scroll"><table className="results">
    <thead><tr><th>Share captured</th>{COLS.map(k => <th key={k}>{CTRL[k].label}</th>)}</tr></thead>
    <tbody>
      {rows.map(r => line(r, r.sigma ? `Noise ${r.sigma}` : 'No noise'))}
      {line(strong, `Force cap ${strong.u_max}, no noise`)}
    </tbody>
  </table></div>
}

function Energy({ row }) {
  const ks = ['HYBRID', 'SAC_CLEAN', 'LQR'], top = Math.max(...ks.map(k => row.controllers[k].mean_effort))
  return <figure className="energy">
    <figcaption>Energy spent per state over 25 shakes, no noise</figcaption>
    {ks.map(k => <div key={k} className="bar">
      <span>{CTRL[k].label}</span>
      <div><i style={{ width: `${100 * row.controllers[k].mean_effort / top}%`, background: CTRL[k].color }} /></div>
      <b>{row.controllers[k].mean_effort.toFixed(3)}</b>
    </div>)}
  </figure>
}

export default function Story({ preset }) {
  const bench = preset.benchmark, prm = preset.params, D = RANDOM_DROPS
  const rows = bench.results.filter(r => r.u_max === 0.03), strong = bench.results.find(r => r.u_max === 0.15 && r.sigma === 0)
  const [c0, c1, c2] = rows.map(r => r.controllers)
  const orb = Object.fromEntries(preset.orbits.map(o => [o.id, o])), C = orb['P1-C'], mu = C.mu
  const residual = Math.max(...preset.orbits.map(o => o.residual))
  const ly = preset.lyapunov['gamma_0.50'], hyb = bench.hybrid['0.03'], cap = Math.round(100 * preset.default_u_max / prm.g)

  return <div className="story-root" id="story">
    <section>
      <h2>A ball in a rocking landscape</h2>
      <Wells prm={prm} start={preset.attractor_section_phase0[0]} />
      <p>Two balls that start almost together soon part ways. One repeating rhythm hides in all that, the glowing track above, but a typical small miss grows about {Math.abs(mu[0]).toFixed(1)} times with every shake.</p>
      <p>The controllers may push with at most {cap}% of the force doing the shaking.</p>
    </section>

    <section>
      <h2>Noise is what separates them</h2>
      <div className="wide">
        <CurvesChart curves={bench.curves_40T} horizon={bench.horizon_T} />
      </div>
      <p>Without noise, pure AI and AI + math are about level. A little noise takes pure AI from {pc(c0.SAC_CLEAN.capture)} to {pc(c1.SAC_CLEAN.capture)}.</p>
      <p>Retraining the network on noise makes it about level with classical math at 0.01. At 0.02 it falls to {pc(c2.SAC_ROBUST.capture)}, against {pc(c2.LQR.capture)}.</p>
      <div className="wide">
        <Results rows={rows} strong={strong} />
        <p className="note">The benchmark: 1,000 starts, {bench.horizon_T} shakes, captured if on track for the last {bench.hold_T}. Green marks the best score and any whose 95% interval overlaps it. Force cap {preset.default_u_max} unless stated.</p>
      </div>
      <div className="wide">
        <Energy row={rows[0]} />
      </div>
    </section>

    <section>
      <h2>AI steers in, math holds on</h2>
      <div className="wide"><HandOff preset={preset} /></div>
      <p>The network brings each ball in from far away. Once it enters the small zone that travels along the track, classical math takes over.</p>
    </section>

    <section>
      <h2>What this does not show</h2>
      <ul>
        <li>It is one simulated oscillator with perfect measurements, not a robot or a medical device.</li>
        <li>Each network is a single training run. Another run could score differently.</li>
        <li>Heavy noise is still hard. The best result at 0.02 is {pc(c2.HYBRID.capture)}.</li>
        <li>With five times the force and no noise, classical math, pure AI and AI + math all reach {Math.round(100 * strong.controllers.HYBRID.capture)}%.</li>
      </ul>
    </section>

    <details className="methods">
      <summary>Methods and verification</summary>
      <dl>
        <dt>The live demo</dt>
        <dd>Both sides run the same {(65536).toLocaleString('en-US')} starts with the same random kicks. Left to right is position, depth is velocity and height is the oscillator's energy without the shaking. "On track" means within {bench.tolerance} of the rhythm, in position and velocity together, for {bench.hold_T} shakes in a row. The swarm fast-forwards until the AI + math side is fully locked, and 100% is only shown once at least 99.95% is. Holding the button sets the noise to 0.01.</dd>
        <dt>What is cosmetic</dt>
        <dd>Particles float slightly above the surface so you can see them. The glow around the swarm is a lighting effect. The star on the track marks where the rhythm is now, and its brightness follows the live percentage.</dd>
        <dt>Demo and table</dt>
        <dd>The demo locks one small cloud first and then shakes it. The table starts all over the attractor, has noise from the first step and stops at {bench.horizon_T} shakes, so its percentages are lower. "Math alone" uses the gains tuned for each noise level, as in the table.</dd>
        <dt>Other starts</dt>
        <dd>We also ran {D.drops} random clouds for {D.at} shakes each. With no noise AI + math locked {rg(D.clean.hybrid)}, pure AI {rg(D.clean.sac)} and classical math {rg(D.clean.lqr)}. At noise 0.01 it was {rg(D.noisy.hybrid)}, about {D.noisy.sac[0]}% and {rg(D.noisy.lqr)}. AI + math beat classical math on every cloud.</dd>
        <dt>How pure AI fails</dt>
        <dd>It gets close and keeps slipping out. At noise 0.01 about {NOISY_AI.inside}% of its states are within {bench.tolerance} at any one moment, but only about {NOISY_AI.locked}% have stayed there for {bench.hold_T} shakes.</dd>
        <dt>Curves</dt>
        <dd>Same 1,000 starts as the table. Each curve draws fresh noise, so with noise on, its value at {bench.horizon_T} shakes differs slightly from the table.</dd>
        <dt>Energy</dt>
        <dd>The control force squared, summed over {bench.horizon_T} shakes and averaged over all 1,000 states. The bars are for no noise only.</dd>
        <dt>Noise</dt>
        <dd>A random kick to the velocity at every step.</dd>
        <dt>System</dt>
        <dd><code>x'' + {prm.d}x' - x + x³ = {prm.g.toFixed(1)} cos({prm.w}t) + u</code>, with |u| at most {preset.default_u_max}. One shake is T = {preset.T.toFixed(4)}.</dd>
        <dt>Integrator</dt>
        <dd>RK4 with {preset.steps_per_period} steps per shake. The error after one shake is {preset.integrator.one_period_error.toExponential(1)} and the measured order is {preset.integrator.observed_order.toFixed(2)}.</dd>
        <dt>Is it chaotic?</dt>
        <dd>The largest Lyapunov exponent is {ly.mean.toFixed(4)} ± {ly.se.toFixed(4)}, from {ly.runs.length} runs of 2,000 shakes. Positive means chaotic.</dd>
        <dt>Target rhythm</dt>
        <dd>P1-C, an unstable period-1 orbit with Floquet multipliers {mu[0].toFixed(4)} and {mu[1].toFixed(4)}. It is one of {preset.orbits.length} orbits found by Newton shooting, all closing to within {residual.toExponential(1)}. The product of the two multipliers matches theory to 9 digits.</dd>
        <dt>Classical math</dt>
        <dd>Periodic LQR over {C.samples.length} phases. Its control weight was tuned for each noise level on the test states themselves, which can only help it.</dd>
        <dt>Pure AI</dt>
        <dd>Soft actor-critic in PyTorch, one training run per network. The deployed network has two hidden layers of 32 tanh units. It sees the state, the phase and the error, and it acts every {bench.sac_decision_interval}.</dd>
        <dt>Hybrid</dt>
        <dd>Hands over to LQR when e'P(φ)e falls to r² or below, with r = {hyb.r}, and hands back past {(hyb.r_exit / hyb.r).toFixed(2)}r, the dashed line in the diagram. P is the Riccati cost-to-go divided by its mean eigenvalue. R = {hyb.R} and r were picked on 1,000 validation states (seed 99). The network was not retrained.</dd>
        <dt>Delayed feedback</dt>
        <dd>Pyragas control needs no model, but it can't tell the target from its mirror image. At a cap of {strong.u_max} with no noise, {strong.controllers.PYRAGAS.captured_on_partner} of 1,000 states settle on the mirror orbit. It also can't stabilize P1-A, whose multiplier is +{orb['P1-A'].mu[0].toFixed(2)}, because of the odd-number limitation.</dd>
        <dt>Test states</dt>
        <dd>{bench.initial_states}. The table and curves use 64-bit arithmetic.</dd>
        <dt>Browser physics</dt>
        <dd>The demo runs the same equations on your GPU in 32-bit arithmetic. We ran it on the benchmark's test for four controllers at three noise levels, and all 12 results fell inside the Python benchmark's 95% intervals.</dd>
        <dt>Reproduce</dt>
        <dd><pre>{`cd backend
python verify_physics.py       # orbits, Lyapunov
python benchmark.py            # the table
python benchmark.py --curves   # the 40-shake curves
python server.py --export \\
  ../frontend/public/preset_default.json`}</pre></dd>
      </dl>
    </details>

    <footer>
      <a href="https://github.com/devansh-gr/CHRONOS">Source on GitHub</a>
        <a href="https://github.com/devansh-gr/CHRONOS/blob/main/paper/chronos_note.pdf">Technical note (PDF)</a>
      <a href="lab/">Open the GPU lab</a>
    </footer>
  </div>
}
