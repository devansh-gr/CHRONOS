import { useEffect, useMemo, useRef, useState } from 'react'
import { Lane, context, cluster, DEMO, N, HOLD } from './sim.js'

const W = 16 * N                 // the first sweep fills the strip with 16 forcing periods
const RATE = W / 8               // RK4 steps per second: the first sweep takes 8 s, then the strip scrolls
const NOISE = 0.01
const YR = 1.7, PAD = 14         // plotted position range, room right of the head (css px)
// plain alpha for both inks, so brightness tracks how many lines are in each state
const ORANGE = 'rgba(255,107,43,0.11)', CYAN = 'rgba(34,211,238,0.026)'
const ROW3 = {
  sac: { title: '3. AI ONLY (PYTORCH RL)', sub: 'Gets close, can\'t hold on under noise' },
  hybrid: { title: '3. AI + MATH (HYBRID)', sub: 'AI steers, classical math locks it down' },
}

// One strip: sweeps left to right for 16 periods, then scrolls left like an oscilloscope with the head pinned at the right.
class Strip {
  constructor(canvas, lane, orbit) {
    this.c = canvas; this.lane = lane; this.orbit = orbit
    this.trace = document.createElement('canvas'); this.bg = document.createElement('canvas')
    this.resize()
  }
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), r = this.c.getBoundingClientRect()
    this.dpr = dpr; this.w = Math.round(r.width * dpr); this.h = Math.round(r.height * dpr)
    for (const c of [this.c, this.trace, this.bg]) { c.width = this.w; c.height = this.h }
    this.headX = this.w - PAD * dpr; this.pxs = this.headX / W; this.per = N * this.pxs
    this.last = null; this.applied = this.need(this.lane.k)
    const g = this.bg.getContext('2d')
    g.fillStyle = '#0B0F17'; g.fillRect(0, 0, this.w, this.h)
    g.strokeStyle = 'rgba(255,255,255,0.13)'; g.lineWidth = dpr; g.setLineDash([2 * dpr, 4 * dpr])
    g.beginPath(); g.moveTo(0, this.y(0)); g.lineTo(this.w, this.y(0)); g.stroke()
    // grid (one line per period) and the T-periodic target, built one period wider than the strip so they can scroll
    this.grid = new Path2D(); this.target = new Path2D()
    for (let x = this.per; x < this.w + this.per; x += this.per) { this.grid.moveTo(Math.round(x) + 0.5, 0); this.grid.lineTo(Math.round(x) + 0.5, this.h) }
    for (let px = 0; px <= this.w + this.per; px += dpr) {
      const y = this.y(this.orbit[Math.floor(px / this.pxs) % N][0])
      px ? this.target.lineTo(px, y) : this.target.moveTo(px, y)
    }
  }
  need(k) { return Math.max(0, Math.floor(k * this.pxs - this.headX)) }
  y(x) { return this.h / 2 - Math.max(-YR, Math.min(YR, x)) / YR * (this.h / 2 - 6 * this.dpr) }
  col(k) { return k * this.pxs - this.applied }
  clear() { this.trace.getContext('2d').clearRect(0, 0, this.w, this.h); this.last = null; this.applied = 0 }
  // samples: one Float32Array of positions per new step; k0 = step index of the first sample
  draw(samples, k0) {
    const L = this.lane, m = L.m, g = this.trace.getContext('2d'), n = samples.length
    if (!n) return
    const s = this.need(k0 + n - 1) - this.applied
    if (s > 0) {   // scroll the drawn history left by whole device pixels
      g.globalCompositeOperation = 'copy'; g.drawImage(this.trace, -s, 0); g.globalCompositeOperation = 'source-over'
      this.applied += s
      if (this.last) for (const p of this.last) if (p) p[0] -= s
    }
    const po = new Path2D(), cyanPaths = []
    this.last ||= []
    for (let j = 0; j < m; j++) {
      const p = L.streak[j] >= HOLD ? new Path2D() : po
      if (p !== po) cyanPaths.push(p)
      let prev = this.last[j]
      for (let i = 0; i < n; i++) {
        const cx = this.col(k0 + i), cy = this.y(samples[i][j])
        if (prev) { p.moveTo(prev[0], prev[1]); p.lineTo(cx, cy) }
        prev = [cx, cy]
      }
      this.last[j] = prev
    }
    g.lineWidth = 1.1 * this.dpr; g.lineCap = 'round'
    g.strokeStyle = ORANGE; g.stroke(po)
    g.strokeStyle = CYAN; g.lineWidth = 1.6 * this.dpr
    for (const p of cyanPaths) g.stroke(p)
  }
  compose() {
    const g = this.c.getContext('2d'), L = this.lane, d = this.dpr, cx = this.col(L.k)
    g.drawImage(this.bg, 0, 0)
    g.save(); g.translate(-(this.applied % this.per), 0)
    g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = d; g.stroke(this.grid)
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1.2 * d; g.setLineDash([5 * d, 4 * d]); g.stroke(this.target)
    g.restore()
    g.drawImage(this.trace, 0, 0)
    for (let j = 0; j < L.m; j++) {
      g.fillStyle = L.streak[j] >= HOLD ? '#22D3EE' : '#FF6B2B'
      g.beginPath(); g.arc(cx, this.y(L.x[j]), 2.5 * d, 0, 2 * Math.PI); g.fill()
    }
    g.strokeStyle = '#fff'; g.lineWidth = 1.6 * d
    g.beginPath(); g.arc(cx, this.y(this.orbit[L.k % N][0]), 7 * d, 0, 2 * Math.PI); g.stroke()
  }
}

function Row({ title, sub, cref, bref, fref, force }) {
  return <div className="row">
    <div className="row-head">
      <div className="row-name"><span className="row-title">{title}</span><span className="row-sub">{sub}</span></div>
      <div className="row-right">
        {force && <span ref={fref} className="force">Avg force used: 0.0% (cap: 6.0%)</span>}
        <div className="badge"><b ref={bref}>0%</b> LOCKED</div>
      </div>
    </div>
    <canvas ref={cref} className="strip" aria-label={`${title}: positions of 100 trajectories over time`} />
  </div>
}

function Table({ bench }) {
  const rows = bench.results.filter(r => r.u_max === 0.03)
  const cols = [['PYRAGAS', 'Delayed feedback'], ['LQR', 'Classical math'], ['SAC_CLEAN', 'Pure AI'], ['SAC_ROBUST', 'AI trained on noise'], ['HYBRID', 'AI + math']]
  const name = { 0: 'No noise', 0.01: 'Noise 0.01', 0.02: 'Noise 0.02' }
  return <div className="table-wrap"><table>
    <thead><tr><th />{cols.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
    <tbody>
      {rows.map(r => {
        const best = Math.max(...cols.map(([k]) => r.controllers[k].capture))
        return <tr key={r.sigma}><td>{name[r.sigma]}</td>{cols.map(([k]) => <td key={k} className={r.controllers[k].capture === best ? 'best' : ''}>{(100 * r.controllers[k].capture).toFixed(1)}%</td>)}</tr>
      })}
      <tr className="effort"><td>Energy, no noise</td>{cols.map(([k]) => <td key={k} className={k === 'HYBRID' ? 'best' : ''}>{rows[0].controllers[k].mean_effort.toFixed(3)}</td>)}</tr>
    </tbody>
  </table></div>
}

export default function App() {
  const [preset, setPreset] = useState(null)
  const [noise, setNoise] = useState(false)
  const [ai, setAi] = useState('hybrid')
  const [paused, setPaused] = useState(false)
  const [start, setStart] = useState(null)   // null = the canonical cluster
  const randomize = () => {
    const S = preset.attractor_section_phase0, c = S[Math.floor(Math.random() * S.length)]
    eng.current?.replay({ ...DEMO, center: c, seed: Math.floor(Math.random() * 1e9) }); setStart(c); setPaused(false)
  }
  const cv = [useRef(), useRef(), useRef()], badge = [useRef(), useRef(), useRef()], fr = [useRef(), useRef(), useRef()]
  const eng = useRef(null)

  useEffect(() => { fetch(`${import.meta.env.BASE_URL}preset_default.json`).then(r => r.json()).then(setPreset) }, [])
  const ctx = useMemo(() => preset && context(preset), [preset])

  useEffect(() => {
    if (!ctx) return
    const [x0, v0] = cluster()
    const lanes = ['none', 'lqr', 'hybrid'].map(c => new Lane(ctx, c, x0, v0, 0, DEMO.noiseSeed))
    const strips = lanes.map((l, i) => new Strip(cv[i].current, l, ctx.orbit))
    const E = eng.current = { lanes, strips, acc: 0, paused: false, abs: [0, 0, 0], cnt: [0, 0, 0], frame: 0 }
    E.replay = (opts = DEMO) => {
      const [a, b] = cluster(opts)
      lanes.forEach(l => l.reset(a, b, DEMO.noiseSeed)); strips.forEach(s => s.clear())
      E.abs = [0, 0, 0]; E.cnt = [0, 0, 0]; E.acc = 0
    }
    let raf, t0 = performance.now()
    const loop = now => {
      const dt = Math.min(0.05, (now - t0) / 1000); t0 = now
      if (!E.paused) {
        E.acc += dt * RATE
        const n = Math.floor(E.acc); E.acc -= n
        lanes.forEach((l, i) => {
          const k0 = l.k, samples = []
          for (let s = 0; s < n; s++) {
            l.step(); samples.push(Float32Array.from(l.x))
            let a = 0; for (let j = 0; j < l.m; j++) a += Math.abs(l.u[j])
            E.abs[i] += a / l.m; E.cnt[i]++
          }
          strips[i].draw(samples, k0 + 1)
        })
      }
      strips.forEach(s => s.compose())
      if (E.frame++ % 6 === 0) lanes.forEach((l, i) => {
        badge[i].current.textContent = `${Math.round(100 * l.locked)}%`
        if (fr[i].current) fr[i].current.textContent = `Avg force used: ${(100 * E.abs[i] / Math.max(1, E.cnt[i]) / ctx.prm.g).toFixed(1)}% (cap: ${(100 * ctx.umax / ctx.prm.g).toFixed(1)}%)`
      })
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    const ro = new ResizeObserver(() => strips.forEach(s => s.resize()))
    strips.forEach(s => ro.observe(s.c))
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [ctx]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { eng.current?.lanes.forEach(l => { l.sigma = noise ? NOISE : 0 }) }, [noise, ctx])
  useEffect(() => { const E = eng.current; if (E) { E.lanes[2].ctrl = ai; E.abs[2] = 0; E.cnt[2] = 0 } }, [ai, ctx])
  useEffect(() => { if (eng.current) eng.current.paused = paused }, [paused, ctx])
  useEffect(() => {
    const k = e => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); setPaused(p => !p) } }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  const bench = preset?.benchmark
  const r = bench && Object.fromEntries(bench.results.filter(x => x.u_max === 0.03).map(x => [x.sigma, x.controllers]))
  const pc = v => `${(100 * v).toFixed(1)}%`
  const mu = preset && preset.orbits.find(o => o.id === 'P1-C').mu

  return <main className="page">
    <header className="hero">
      <div className="eyebrow">CHRONOS · OPEN-SOURCE CONTROL BENCHMARK</div>
      <h1>Can AI tame chaos using only 6% of the force shaking it?</h1>
      <p className="lede">We launch 100 nearly identical futures into a chaotic system and compare classical math, pure AI, and a hybrid of the two. It all runs live in your browser on the real trained PyTorch weights.</p>
    </header>

    <section className="demo">
      <div className="legend"><span><i className="dash" />Target rhythm</span><span><i className="sw o" />Not locked</span><span><i className="sw c" />Locked on target</span><span className="axis">Up and down: position · Left to right: time</span></div>
      <Row title="1. NO CONTROL" sub="Chaos left alone" cref={cv[0]} bref={badge[0]} fref={fr[0]} />
      <Row title="2. CLASSICAL MATH (LQR)" sub="Optimal textbook control" cref={cv[1]} bref={badge[1]} fref={fr[1]} force />
      <Row title={ROW3[ai].title} sub={ROW3[ai].sub} cref={cv[2]} bref={badge[2]} fref={fr[2]} force />
    </section>

    <div className="controls">
      <button onClick={() => { eng.current?.replay(); setStart(null); setPaused(false) }}>↻ Replay</button>
      <button className="quiet" onClick={randomize}>Randomize start</button>
      <button className={noise ? 'on' : ''} onClick={() => setNoise(v => !v)}>Noise: {noise ? 'ON' : 'OFF'}</button>
      <div className="seg" role="group" aria-label="Row 3 controller">
        <span>Row 3</span>
        <button className={ai === 'sac' ? 'on' : ''} onClick={() => setAi('sac')}>AI Only</button>
        <button className={ai === 'hybrid' ? 'on' : ''} onClick={() => setAi('hybrid')}>AI + Math (Hybrid)</button>
      </div>
    </div>
    <p className="hint">Try this: set Row 3 to <b>AI Only</b>, click <b>Noise: ON</b>, and watch the neural network lose its grip. Then switch to <b>AI + Math</b>.{paused && <span className="paused"> Paused. Press Space to resume.</span>}</p>
    <p className="start">{start ? `Random start: 100 states around (${start[0].toFixed(2)}, ${start[1].toFixed(2)}) on the attractor.` : 'Default start. Randomize to drop the 100 states somewhere else on the attractor.'}</p>

    {bench && <article className="story">
      <h2>What you're watching</h2>
      <p>Picture a ball rolling in a landscape with two valleys while the whole landscape is shaken back and forth. That's a forced double-well oscillator, about the simplest physical system that is truly chaotic. Two starting points a hair apart drift apart exponentially, and within a few shakes the 100 futures above have scattered across both valleys.</p>
      <p>Hidden inside that chaos is a repeating rhythm: the dashed white line. Left alone, the system never stays on it, because the rhythm is unstable. Any small miss grows about sixfold with every shake. Each controller gets to push the ball, but never harder than 6% of the force doing the shaking. A line turns cyan once it has stayed within 0.05 of the rhythm for five full shakes, the same rule the benchmark below uses.</p>

      <h2>What we found</h2>
      <p>We started 1,000 states the controllers had never seen, spread across the chaos, and ran each one for 25 shakes. A state counts as captured if it stays within 0.05 of the rhythm for the last five.</p>
      <Table bench={bench} />
      <p className="caption">Share of the 1,000 states captured. Energy is the force squared, summed over time. Noise is a random kick to the velocity at every step, of size 0.01 or 0.02.</p>
      <p>With nothing disturbing it, the trained network is very good. It captures {pc(r[0].SAC_CLEAN.capture)}, against {pc(r[0].LQR.capture)} for classical control, and it gets there faster. Add a little noise and it falls to {pc(r[0.01].SAC_CLEAN.capture)}. Retraining it on noisy data brings it back up to {pc(r[0.01].SAC_ROBUST.capture)}, but the retrained network loses much of what it was good at and scores {pc(r[0].SAC_ROBUST.capture)} with no noise.</p>

      <h2>Why the hybrid wins</h2>
      <p>The two methods are good at opposite things. Classical control (a periodic linear-quadratic regulator) is provably optimal close to the rhythm, where the physics is nearly linear, but it can't see far. The neural network (soft actor-critic, trained in PyTorch) has learned to ride the chaos in from far away with tiny nudges. What it can't do is hold a tight grip on an unstable rhythm while noise keeps knocking the ball off.</p>
      <p>So the hybrid splits the job. The network steers until the state enters a small catch zone around the rhythm. That zone is an ellipse from the same Riccati equation that produces the classical controller, and inside it the classical controller takes over. Nothing was retrained. The hybrid captures {pc(r[0].HYBRID.capture)}, {pc(r[0.01].HYBRID.capture)} and {pc(r[0.02].HYBRID.capture)} at the three noise levels, which beats both parents every time. It also uses about a third of the energy: {r[0].HYBRID.mean_effort.toFixed(3)}, against {r[0].SAC_CLEAN.mean_effort.toFixed(3)} for pure AI and {r[0].LQR.mean_effort.toFixed(3)} for classical math.</p>

      <h2>What this does and doesn't show</h2>
      <ul>
        <li>This is a one-dimensional oscillator with perfect measurements. That makes it a clean test bench, where the unstable rhythm and its growth rate (a Floquet multiplier of {mu[0].toFixed(4)}) can be checked to nine digits. It is not a robot or a medical device.</li>
        <li>Heavy noise is still hard for everything. The best result at 0.02 is {pc(r[0.02].HYBRID.capture)}.</li>
        <li>The default start was picked so the race looks like the benchmark, which is why there's a Randomize button. Across 12 random drops on the attractor, after 24 shakes, the hybrid locked 70 to 95% of states with no noise against 35 to 55% for classical math. With noise it was 70 to 82% against 40 to 55%, while pure AI held 1 to 4%. The table is still the real measurement.</li>
        <li>Chaos, weak actuators and noise show up together in underactuated robots, low-fuel spacecraft trajectories, plasma control, and low-energy cardiac or neural pacing. This bench is a small, checkable version of that problem. It does not solve any of them.</li>
      </ul>
    </article>}

    <footer className="foot">
      <a href="https://github.com/devansh-gr/CHRONOS">Source on GitHub</a>
      <a href="lab/">Open the GPU lab: 65,536 states, basins, Floquet directions</a>
      <span>Physics: RK4 with 256 steps per shake, identical to the Python engine.</span>
    </footer>
  </main>
}
