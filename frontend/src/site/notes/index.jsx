import './notes.css'

// Measured, not in the preset. Source: launch/gpu_parity.json, random_drops_24T: 12 random groups of 65,536 strips, share on target after 24 beats, [min, max] in whole percent.
const GROUPS = { n: 12, beats: 24, calm: { hybrid: [79, 100], sac: [76, 100], lqr: [33, 60] }, noisy: { hybrid: [68, 92], sac: 3, lqr: [38, 61] } }
const REPO = 'https://github.com/devansh-gr/CHRONOS'
const rg = ([a, b]) => `${a} to ${b}%`
const sci = v => { const [m, e] = v.toExponential(1).split('e'); return <>{m} × 10<sup>{e.replace('-', '−')}</sup></> }

const Term = ({ children, label }) => <span className="notes-term"><span className="notes-math">{children}</span><small>{label}</small></span>

export default function Notes({ preset }) {
  const { params: p, benchmark: b, integrator } = preset, C = preset.orbits.find(o => o.id === 'P1-C'), hyb = b.hybrid['0.03']
  const ly = preset.lyapunov['gamma_0.50'], cap = Math.round(100 * preset.default_u_max / p.g)
  const at = (u, s) => b.results.find(r => r.u_max === u && r.sigma === s).controllers, worst = at(0.03, 0.02), strong = at(0.15, 0.02)
  const x = <var>x</var>

  return <section className="sec" id="notes">
    <h2>How it works</h2>

    <p className="sr">{`x'' + ${p.d} x' - x + x cubed = ${p.g} cos(${p.w} t) + u, with u at most ${preset.default_u_max} either way.`}</p>
    <div className="notes-eq" aria-hidden="true">
      <span className="notes-side">
        <Term label="acceleration">{x}″</Term>
        <Term label="friction">+ {p.d}{x}′</Term>
        <Term label="stiffness and magnets">− {x} + {x}<sup>3</sup></Term>
      </span>
      <span className="notes-side">
        <Term label="the moving table">= {p.g} cos({p.w}<var>t</var>)</Term>
        <Term label="the push">+ <var>u</var></Term>
      </span>
      <span className="notes-side notes-limit">
        <Term label={`at most ${cap}% of the table's force`}>|<var>u</var>| <span className="notes-sym">≤</span> {preset.default_u_max}</Term>
      </span>
    </div>
    <p className="notes-lead">Every strip on this page follows this equation. A shake adds small random kicks to its speed. <var>x</var> is how far the tip is from the middle, in units where it would rest near each magnet at −1 and +1. One beat of the table lasts 2π/{p.w} = {preset.T.toFixed(2)} time units.</p>

    <div className="notes-main">
      <div>
        <h3>Who does what</h3>
        <p>The AI's part is getting strips there. The holding is all math, with stiffer settings than math alone has in the demo. Given those settings, math alone holds a shake just as well, but it gets fewer strips there.</p>
      </div>
      <div>
        <h3>Is it a fair race?</h3>
        <p>The AI on the first screen never trained with shaking. "The test" also shows one that did. The math corrects its push 256 times a beat and the AI 32 times. With both at 32, on 1,000 starts, AI + math scored 79% instead of 78% at noise 0.01, and 30% instead of 35% at 0.02.</p>
      </div>
      <div>
        <h3>Limits</h3>
        <p>One simulated system, measured perfectly, with a known equation. One trained network per setting, so another training run could score differently. No hardware. With pushes this small, heavy noise is still too much: at 0.02 the best score is {(100 * worst.HYBRID.capture).toFixed(1)}%. With five times the push, and an AI trained for it, all three reach at least {(100 * Math.min(strong.LQR.capture, strong.SAC_CLEAN.capture, strong.HYBRID.capture)).toFixed(1)}% at the same noise.</p>
      </div>
    </div>

    <details className="notes-more" open={matchMedia('(min-width: 760px)').matches}>
    <summary>The details</summary>
    <div className="notes-cols">
      <div>
        <h3>The target</h3>
        <p>A swing that repeats every beat but never lasts by itself: an unstable periodic orbit. Near it, a miss grows about {Math.abs(C.mu[0]).toFixed(1)} times per beat and changes side (Floquet multiplier −{Math.abs(C.mu[0]).toFixed(2)}). It is one of {preset.orbits.length} we found by Newton shooting.</p>
      </div>
      <div>
        <h3>AI alone</h3>
        <p>A small neural network with two layers of 32 units, trained in simulation with soft actor-critic (SAC). It sees position, speed, the table's phase and the miss, and picks a new push 32 times per beat. It was trained without noise. "Retrained on noise" is the same network trained further with noise.</p>
      </div>
      <div>
        <h3>Math alone</h3>
        <p>LQR, classical control. The push is the miss times a gain that changes through the beat, worked out from the equation with a periodic Riccati recursion. In the test, its control weight was tuned on the test starts themselves, for each noise level, which can only help it.</p>
      </div>
      <div>
        <h3>AI + math</h3>
        <p>The first network, unchanged, until the strip enters a small oval around the target. Then LQR takes over. It hands back only if the strip gets {(hyb.r_exit / hyb.r).toFixed(2)} times as far out as the edge of the oval. The size of the oval was chosen on 1,000 separate starts.</p>
      </div>
      <div>
        <h3>On target</h3>
        <p>Within {b.tolerance} of the target, position and speed together, at every solver step for {b.hold_T} beats in a row. Live percentages are rounded to the nearest whole percent, so 100% means at least 99.5%.</p>
      </div>
      <div>
        <h3>The live demo and the test</h3>
        <p>The demo lets {(65536).toLocaleString('en-US')} strips a side settle with no noise, then shakes them for 12 beats. It opens with the settling already done; Start over shows it from the chaos. Each strip gets its own random kicks, the same ones on both sides. While they settle, some whole beats are skipped (a small tick on the paper marks each one), but the swing always plays at one speed.</p>
        <p>The test is harder: 1,000 starts spread over the chaos, noise from the first beat, {b.horizon_T} beats. So its scores are lower.</p>
        <p>We chose the demo's starting point from 375 candidates because it scored close to the test, and it matters. From {GROUPS.n} random ones, after {GROUPS.beats} beats with no noise, AI + math had {rg(GROUPS.calm.hybrid)} on target, AI alone {rg(GROUPS.calm.sac)} and math alone {rg(GROUPS.calm.lqr)}. At noise 0.01: {rg(GROUPS.noisy.hybrid)}, about {GROUPS.noisy.sac}% and {rg(GROUPS.noisy.lqr)}.</p>
      </div>
      <div>
        <h3>What is drawn, not computed</h3>
        <p>The solver gives the position and speed of each tip. The metal frame, and the curve of the strip between the clamp and the tip, are drawn to match. The table's travel is drawn at 40% of its true size, and the jitter during a shake is one strip's real kicks, enlarged.</p>
      </div>
      <div>
        <h3>Accuracy</h3>
        <p>Fourth-order Runge-Kutta, {preset.steps_per_period} steps per beat, with an error of {sci(integrator.one_period_error)} after one beat. The motion is chaotic: its largest Lyapunov exponent is {ly.mean.toFixed(3)} ± {ly.se.toFixed(3)}. Your browser solves it in <span className="notes-nb">32-bit</span> on the GPU. Run on the test, it matched the <span className="notes-nb">64-bit</span> Python version within its 95% intervals in all 12 cases we compared.</p>
      </div>
      <div>
        <h3>The experiment behind it</h3>
        <p>Moon and Holmes hung a steel strip between two magnets on a shaken frame. Our picture follows a 2014 rebuild with a <span className="notes-nb">96 mm</span> strip: J. I. Tam and P. Holmes, <a href="https://doi.org/10.1016/j.jsv.2013.11.022">Revisiting a magneto-elastic strange attractor</a>, <i>Journal of Sound and Vibration</i> 333, <span className="notes-nb">1767-1780</span>. The pushes are our addition, in simulation only.</p>
      </div>
    </div>
    </details>

    <footer className="notes-foot">
      <div>
        <h3>Run it yourself</h3>
        <pre><code>{`git clone ${REPO}\ncd CHRONOS\n./dev.sh`}</code></pre>
        <p>Needs Node and uv. The page itself runs without the Python server.</p>
      </div>
      <div>
        <nav aria-label="Links">
          <a href={REPO}>Source code</a>
          <a href={`${REPO}/blob/main/paper/chronos_note.pdf`}>Technical note (PDF)</a>
          <a href={`${import.meta.env.BASE_URL}lab/`}>The lab, with every control</a>
        </nav>
      </div>
      <div>
        <h3>Type</h3>
        <p>Set in <a href="https://github.com/Familjen-Sthlm/Familjen-Grotesk">Familjen Grotesk</a>, with equations in <a href="https://github.com/CatharsisFonts/Ysabeau">Ysabeau Office</a>. Both are under the <a href="https://openfontlicense.org">SIL Open Font License 1.1</a>.</p>
      </div>
    </footer>
  </section>
}
