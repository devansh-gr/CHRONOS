import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Engine, MODES, STEPS, PER_DRAW, TOL } from './gl/engine.js'
import { loadPreset, solveUpo } from './data.js'
import { lqrForce, sacForce } from './policy.js'
import Scrub from './Scrub.jsx'
import Bifurcation from './Bifurcation.jsx'

const DEFAULT = { d: 0.3, a: -1, b: 1, g: 0.5, w: 1.2 }
const BASIN_T = 25, HOLD_T = 5
const CMP = ['NONE', 'PYRAGAS', 'LQR', 'SAC_CLEAN', 'SAC_ROBUST', 'HYBRID']
const NAMES = { NONE: 'No control', PYRAGAS: 'Delayed feedback (Pyragas)', LQR: 'Math alone (LQR)', SAC: 'AI alone (SAC)', SAC_CLEAN: 'AI alone (SAC)', SAC_ROBUST: 'AI retrained on noise', HYBRID: 'AI + math' }
const VIEWS = { FLOW: 'Flow', STROBE: 'Strobe', BASIN: 'Map', COMPARE: 'Compare' }
const minus = v => String(v).replace('-', '−')
const same = (p, q) => ['d', 'a', 'b', 'g', 'w'].every(k => Math.abs(p[k] - q[k]) < 1e-12)

function useSize(ref) {
  const [s, setS] = useState({ w: 1, h: 1 })
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setS({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [ref])
  return s
}

export default function App() {
  const stage = useRef(null), canvas = useRef(null), eng = useRef(null)
  const size = useSize(stage)
  const [preset, setPreset] = useState(null)
  const [online, setOnline] = useState(false)
  const [err, setErr] = useState(null)
  const [params, setParams] = useState(DEFAULT)
  const [orbits, setOrbits] = useState({ for: DEFAULT, list: [] })
  const [solving, setSolving] = useState(false)
  const [umax, setUmax] = useState(0.03)
  const [sigma, setSigma] = useState(0)
  const [kp, setKp] = useState(1.0)
  const [ctrl, setCtrl] = useState('HYBRID')
  const [variant, setVariant] = useState('CLEAN')
  const [target, setTarget] = useState('P1-C')
  const [mode, setMode] = useState('FLOW')
  const [cmp, setCmp] = useState({ left: 'LQR', right: 'HYBRID' })
  const [show, setShow] = useState({ U: true, G: true, F: false, BIF: false })
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [split, setSplit] = useState(0.5)
  const [read, setRead] = useState({ cap: [0, 0], t: 0, fps: 0, k: 0, scan: 0 })
  const [drop, setDrop] = useState(null)

  // load preset, start engine
  useEffect(() => {
    loadPreset().then(({ preset, online }) => {
      setPreset(preset); setOnline(online)
      setOrbits({ for: { ...preset.params }, list: preset.orbits })
    }, e => setErr(e.message))
  }, [])
  useEffect(() => {
    if (!preset || eng.current) return
    try {
      eng.current = new Engine(canvas.current)
      eng.current.seedAttractor()
    } catch (e) { setErr(e.message) }
  }, [preset])

  // parameters -> engine; re-solve orbits when the model changes
  const orbitsValid = same(orbits.for, params)
  useEffect(() => {
    if (eng.current) eng.current.params = { ...params }
    if (same(orbits.for, params) || !online) return
    const id = setTimeout(() => {
      setSolving(true)
      solveUpo(params).then(r => setOrbits({ for: { ...params }, list: r.orbits }), () => setOrbits({ for: { ...params }, list: [] }))
        .finally(() => setSolving(false))
    }, 350)
    return () => clearTimeout(id)
  }, [params, online]) // eslint-disable-line react-hooks/exhaustive-deps

  const orbit = orbitsValid ? orbits.list.find(o => o.id === target) || orbits.list[0] : null
  useEffect(() => { if (orbit && orbit.id !== target) setTarget(orbit.id) }, [orbit, target])

  // policies and the hybrid for the current cap (trained at u_max 0.03 and 0.15, target P1-C, default parameters)
  const at15 = Math.abs(umax - 0.15) < 1e-9
  const pols = preset?.sac_policies || {}
  const clean = pols[at15 ? 'SAC_CLEAN_0.15' : 'SAC_CLEAN_0.03'] || null
  const robust = at15 ? null : pols['SAC_ROBUST_0.03'] || null
  const hyb = preset?.hybrid && preset.hybrid.by_u_max[at15 ? '0.15' : '0.03']
  const hybTables = hyb && preset.hybrid.tables[String(hyb.R)]
  const sacDefault = same(params, DEFAULT) && orbit?.id === 'P1-C'
  const offDist = Math.abs(umax - 0.03) > 1e-9 && !at15
  const spec = c => {                       // controller name -> engine mode, weights, reason it is unavailable
    const name = c === 'SAC' ? `SAC_${at15 ? 'CLEAN' : variant}` : c
    const w = { SAC_CLEAN: clean, SAC_ROBUST: robust, HYBRID: clean }[name] ?? null
    let why = null
    if (name !== 'NONE' && !orbit) why = solving ? 'solving for its paths' : 'no path found for these settings'
    else if (name.startsWith('SAC') || name === 'HYBRID') why = !sacDefault ? 'trained only for P1-C at the default settings' : !w ? 'not trained at this push limit' : name === 'HYBRID' && !hybTables ? 'no handover tables' : null
    else if (name === 'PYRAGAS' && !orbit.pyragas_admissible) why = 'cannot hold this path (odd-number limitation)'
    const mode = why && name !== 'PYRAGAS' ? MODES.NONE : MODES[name.startsWith('SAC') ? 'SAC' : name]
    return { name, mode, w, why }
  }
  const ctrlWhy = c => spec(c).why

  const sync = useRef({})
  useEffect(() => {
    const e = eng.current
    if (!e) return
    if (orbit && sync.current.orbit !== orbit) { e.setOrbit(orbit); sync.current.orbit = orbit }
    if (sync.current.hyb !== hybTables) { e.setHybrid(hybTables && { ...hybTables, r: hyb.r, r_exit: hyb.r_exit }); sync.current.hyb = hybTables }
    if (hybTables && e.hybrid) { e.hybrid.r = hyb.r; e.hybrid.r_exit = hyb.r_exit }
    e.umax = umax; e.sigma = sigma; e.kp = kp
    const set = (i, c) => { const q = spec(c); e.ens[i].mode = q.mode; e.ens[i].policy = e.pack(q.w) }
    if (mode === 'BASIN') { set(0, ctrl); set(1, ctrl) }
    else if (mode === 'COMPARE') { set(0, cmp.left); set(1, cmp.right) }
    else { set(0, ctrl); e.ens[1].mode = MODES.NONE }
  }) // every render: cheap state sync

  // basin scans restart whenever their inputs change
  const scanKey = `${mode}|${ctrl}|${cmp.left}|${cmp.right}|${umax}|${sigma}|${kp}|${orbit?.id}|${variant}|${JSON.stringify(params)}`
  const scan = useRef({ k0: 0, active: false })
  useEffect(() => {
    const e = eng.current
    if (!e) return
    if (mode === 'BASIN' || mode === 'COMPARE') {
      e.seedGrid()
      scan.current = { k0: e.k, active: true }
    }
  }, [scanKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const prevMode = useRef(mode)
  useEffect(() => {
    const e = eng.current
    if (e && (prevMode.current === 'BASIN' || prevMode.current === 'COMPARE') && (mode === 'FLOW' || mode === 'STROBE')) e.seedAttractor()
    prevMode.current = mode
  }, [mode])

  // animation loop
  const live = useRef({})
  live.current = { mode, paused, show, split }
  useEffect(() => {
    if (!preset) return
    let raf, frames = 0, last = performance.now(), lastStat = 0
    const loop = now => {
      raf = requestAnimationFrame(loop)
      const e = eng.current
      if (!e) return
      const { mode, paused, show, split } = live.current
      if (mode === 'BASIN' || mode === 'COMPARE') {
        const total = BASIN_T * STEPS
        const done = e.k - scan.current.k0
        if (done < total) e.advance(Math.min(40, (total - done) / PER_DRAW))
        e.renderBasin(mode === 'COMPARE' ? split * 2 - 1 : 2, e.k - scan.current.k0, HOLD_T * STEPS)
      } else {
        if (!paused) {
          if (mode === 'STROBE') e.advance((STEPS - (e.k % STEPS)) / PER_DRAW || STEPS / PER_DRAW)
          else e.advance(1)
        }
        e.render({ decay: mode === 'STROBE' ? [0.55, 0.55, 0.55] : [0.93, 0.985, 0.95], ghost: show.G, strobe: mode === 'STROBE' })
      }
      frames++
      if (now - lastStat > 500) {
        const cap = e.stats(mode === 'BASIN' || mode === 'COMPARE' ? HOLD_T * STEPS : STEPS)
        setRead({ cap, t: (e.k - e.ens[0].kSeed) / STEPS, fps: (frames * 1000) / (now - last), k: e.k, scan: Math.min(1, (e.k - scan.current.k0) / (BASIN_T * STEPS)) })
        frames = 0; last = now; lastStat = now
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [preset])

  // keyboard
  useEffect(() => {
    const on = ev => {
      if (ev.target.closest?.('input, select, a, [role=spinbutton], [role=slider]') || ev.metaKey || ev.ctrlKey || ev.altKey) return
      const k = ev.key.toUpperCase()
      if (k === 'U' || k === 'G' || k === 'F') setShow(s => ({ ...s, [k]: !s[k] }))
      else if (k === ' ' && ev.target.tagName !== 'BUTTON') { ev.preventDefault(); setPaused(p => !p) }
      else if (k === 'R') eng.current?.seedAttractor()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  // phase-plane geometry (matches Engine.view)
  const vr = 2.2, xr = (vr * size.w) / size.h
  const toPx = (x, v) => [((x + xr) / (2 * xr)) * size.w, ((vr - v) / (2 * vr)) * size.h]
  const toPhase = (px, py) => [(px / size.w) * 2 * xr - xr, vr - (py / size.h) * 2 * vr]

  // droplet: press, drag radius, release
  const dropRef = useRef(null)   // read by the handlers directly, so a press and release in one frame still seeds
  const onDown = ev => {
    if (mode !== 'FLOW' && mode !== 'STROBE') return
    const r = stage.current.getBoundingClientRect()
    const [x, v] = toPhase(ev.clientX - r.left, ev.clientY - r.top)
    setDrop(dropRef.current = { x, v, eps: 0.02 })
  }
  const onMove = ev => {
    const d = dropRef.current
    if (!d) return
    const r = stage.current.getBoundingClientRect()
    const [x, v] = toPhase(ev.clientX - r.left, ev.clientY - r.top)
    setDrop(dropRef.current = { ...d, eps: Math.max(0.005, Math.hypot(x - d.x, v - d.v)) })
  }
  const onUp = () => {
    const d = dropRef.current
    if (d) eng.current?.seedDroplet(d.x, d.v, d.eps)
    setDrop(dropRef.current = null)
  }

  const exportPlate = useCallback(() => {
    const e = eng.current
    if (!e) return
    const record = {
      plate: 'CHRONOS lab picture', exported: new Date().toISOString(), mode,
      params, u_max: umax, sigma, controller: mode === 'COMPARE' ? { left: spec(cmp.left).name, right: spec(cmp.right).name } : spec(ctrl).name,
      hybrid: hyb && { lqr_R: hyb.R, enter_radius: hyb.r, exit_radius: hyb.r_exit, metric: "e' P^(phi) e, P^ = Riccati cost-to-go / its mean eigenvalue" },
      pyragas_gain: kp, target: orbit && { id: orbit.id, period: orbit.period, s: orbit.s, mu: orbit.mu, type: orbit.type },
      integrator: 'GPU float32 RK4, h = T/256, u held per step (SAC per 8 steps)', ensemble: 65536,
      elapsed_T: read.t, captured_fraction: { controlled: read.cap[0], [mode === 'COMPARE' ? 'right' : 'ghost']: read.cap[1] },
      capture_rule: `||x - x*(phi)|| < ${TOL} held >= ${mode === 'FLOW' || mode === 'STROBE' ? 1 : HOLD_T} T`,
    }
    const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click() }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    save(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }), `chronos-${stamp}.json`)
    canvas.current.toBlob(b => save(b, `chronos-${stamp}.png`))
  }, [mode, params, umax, sigma, cmp, ctrl, variant, kp, orbit, read, hyb]) // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <div className="fatal"><h1>The lab could not start</h1><p>{err}</p><p><a href={import.meta.env.BASE_URL}>Back to the main page</a></p></div>

  const k = read.k, L = orbit?.samples.length || STEPS
  const field = show.F && orbit && mode !== 'BASIN' && mode !== 'COMPARE' ? fieldArrows() : null
  function hybridForce(w, x, v, phase, xs, vs) {
    const i = k % L, P = hybTables.P[i], K = hybTables.K[i], ex = x - xs, ev = v - vs
    if (P[0] * ex * ex + 2 * P[1] * ex * ev + P[2] * ev * ev <= hyb.r ** 2) return Math.max(-umax, Math.min(umax, -(K[0] * ex + K[1] * ev)))
    return sacForce(w, umax, x, v, phase, xs, vs)
  }
  function fieldArrows() {
    const q = spec(ctrl)
    if (ctrl !== 'LQR' && ctrl !== 'SAC' && ctrl !== 'HYBRID') return []
    if (ctrl !== 'LQR' && q.why) return []
    const phase = (2 * Math.PI * (k % STEPS)) / STEPS, [xs, vs] = orbit.samples[k % L]
    const out = []
    for (let x = -Math.floor(xr / 0.25) * 0.25; x <= xr; x += 0.25)
      for (let v = -2; v <= 2.001; v += 0.25) {
        const u = ctrl === 'LQR' ? lqrForce(orbit, umax, k, x, v) : ctrl === 'SAC' ? sacForce(q.w, umax, x, v, phase, xs, vs)
          : hybridForce(q.w, x, v, phase, xs, vs)
        out.push([x, v, u / umax])
      }
    return out
  }

  const mu = orbit?.mu.map(m => (Array.isArray(m) ? `${m[0].toFixed(3)}${m[1] < 0 ? '−' : '+'}${Math.abs(m[1]).toFixed(3)}i` : m.toFixed(4)))
  const P = orbit?.period || 1
  const ticksX = [], ticksV = []
  for (let x = Math.ceil(-xr); x <= Math.floor(xr); x++) ticksX.push(x)
  for (let v = -2; v <= 2; v++) ticksV.push(v)

  const map = mode === 'BASIN' || mode === 'COMPARE', held = map ? `${HOLD_T} beats` : '1 beat'
  const share = (v, name, note) => <div className="share"><b>{(v * 100).toFixed(1)}%</b><span><strong>{name}</strong>{note}</span></div>
  const pick = (on, set, label, off, aria) => <button className="pick" aria-pressed={on} disabled={!!off} title={off || undefined} aria-label={aria} onClick={set}>{label}</button>
  const off = c => c !== 'PYRAGAS' && ctrlWhy(c)
  const scrub = (word, sym, value, set, o) => <Scrub label={<>{word} <i>{sym}</i></>} value={value} onChange={set} {...o} />
  const par = (word, sym, k, o) => scrub(word, sym, params[k], v => setParams(p => ({ ...p, [k]: v })), o)

  return (
    <div className={`lab ${show.BIF ? 'with-bif' : ''}`}>
      <header className="lab-head">
        <h1>The lab</h1>
        <p>{(65536).toLocaleString('en-US')} simulated strips, solved live on your GPU. <a href={import.meta.env.BASE_URL}>Main page</a></p>
      </header>

      <div className={`shares ${mode === 'COMPARE' ? 'two' : ''}`}>
        {share(read.cap[0], mode === 'COMPARE' ? NAMES[spec(cmp.left).name] : NAMES[spec(ctrl).name], `on target for ${held}`)}
        {mode === 'COMPARE' ? share(read.cap[1], NAMES[spec(cmp.right).name], `on target for ${held}`)
          : !map && share(read.cap[1], 'No control', 'the grey copy, same starts')}
      </div>

      <main className="stage" ref={stage} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}>
        <canvas ref={canvas} role="img" aria-label={map ? 'Map of starting positions and speeds, coloured by whether and how soon each start got on target.' : 'All strips drawn by position and speed. Blue strips are on target, red strips are not.'} />
        <svg className="overlay" width={size.w} height={size.h}>
          {ticksX.map(x => { const [px] = toPx(x, 0); return <g key={'x' + x}><line x1={px} x2={px} y1={size.h} y2={size.h - 7} />{px < size.w - 80 && <text x={px + 5} y={size.h - 7}>{minus(x)}</text>}</g> })}
          {ticksV.map(v => { const [, py] = toPx(0, v); return <g key={'v' + v}><line x1={0} x2={7} y1={py} y2={py} /><text x={10} y={py - 5}>{minus(v)}</text></g> })}
          <text className="axis" x={size.w - 8} y={size.h - 7} textAnchor="end">position</text>
          <text className="axis" x={24} y={toPx(0, 2)[1] - 5}>speed</text>
          {mode !== 'BASIN' && mode !== 'COMPARE' && show.U && orbitsValid && orbits.list.map(o => {
            const isT = o.id === orbit?.id
            const pts = o.samples.filter((_, i) => i % 2 === 0).map(s => toPx(s[0], s[1]).join(',')).join(' ')
            const fixed = Array.from({ length: o.period }, (_, m) => toPx(...o.samples[m * STEPS]))
            return (
              <g key={o.id} className={`upo ${isT ? 'target' : ''}`} onPointerDown={ev => { ev.stopPropagation(); setTarget(o.id) }}>
                {mode === 'FLOW' && <><polygon className="hit" points={pts} /><polygon className="curve" points={pts} /></>}
                {fixed.map(([px, py], m) => <g key={m}><circle className="hit" cx={px} cy={py} r={9} /><circle className="pt" cx={px} cy={py} r={isT ? 4 : 2.5} /></g>)}
                {(isT || mode === 'STROBE') && <text className="lab" x={fixed[0][0] + 10} y={fixed[0][1] - 8}>{o.id}</text>}
              </g>)
          })}
          {mode !== 'BASIN' && mode !== 'COMPARE' && show.U && orbit && (() => {
            const s = orbit.samples[0], [px, py] = toPx(s[0], s[1]), sc = size.h / (2 * vr) * 0.18
            const seg = (d) => [px - d[0] * sc, py + d[1] * sc, px + d[0] * sc, py - d[1] * sc]
            const n = d => { const l = Math.hypot(...d); return [d[0] / l, d[1] / l] }
            const [a1, b1, a2, b2] = seg(n(orbit.stable_dir)), [c1, d1, c2, d2] = seg(n(orbit.unstable_dir))
            const cur = mode === 'FLOW' ? toPx(...orbit.samples[k % L]) : null
            return <g className="eig">
              <line className="ws" x1={a1} y1={b1} x2={a2} y2={b2} /><line className="wu" x1={c1} y1={d1} x2={c2} y2={d2} />
              {cur && <circle className="now" cx={cur[0]} cy={cur[1]} r={3} />}
            </g>
          })()}
          {mode !== 'BASIN' && mode !== 'COMPARE' && show.U && ctrl === 'HYBRID' && !ctrlWhy('HYBRID') && (() => {
            // handoff region e' P^ e <= r^2 at the current forcing phase (phase 0 in STROBE)
            const i = mode === 'STROBE' ? 0 : k % L, [a, b, c] = hybTables.P[i], [xs, vs] = orbit.samples[i]
            const tr = (a + c) / 2, dt = Math.sqrt(((a - c) / 2) ** 2 + b * b), l1 = tr + dt, l2 = tr - dt
            const ang = 0.5 * Math.atan2(2 * b, a - c), [px, py] = toPx(xs, vs), sc = size.h / (2 * vr)
            const deg = -ang * 180 / Math.PI
            return <g className="handoff" transform={`translate(${px} ${py}) rotate(${deg})`}>
              <ellipse rx={hyb.r / Math.sqrt(l1) * sc} ry={hyb.r / Math.sqrt(l2) * sc} />
              <ellipse className="exit" rx={hyb.r_exit / Math.sqrt(l1) * sc} ry={hyb.r_exit / Math.sqrt(l2) * sc} />
            </g>
          })()}
          {(mode === 'BASIN' || mode === 'COMPARE') && preset?.attractor_section_phase0 && <g className="attractor">
            {preset.attractor_section_phase0.map(([x, v], i) => { const [px, py] = toPx(x, v); return <rect key={i} x={px - 0.6} y={py - 0.6} width={1.2} height={1.2} /> })}
          </g>}
          {field && <g className="field">{field.map(([x, v, f], i) => {
            const [px, py] = toPx(x, v), len = f * 16
            return <g key={i}><line x1={px} y1={py} x2={px} y2={py - len} />{Math.abs(len) > 3 && <path d={`M${px - 2},${py - len + Math.sign(len) * 3} L${px},${py - len} L${px + 2},${py - len + Math.sign(len) * 3}`} />}</g>
          })}</g>}
          {drop && (() => { const [px, py] = toPx(drop.x, drop.v); return <circle className="drop" cx={px} cy={py} r={drop.eps * size.h / (2 * vr)} /> })()}
        </svg>
        {mode === 'COMPARE' && <div className="divider" role="slider" tabIndex={0} aria-label="Divider between left and right" aria-valuemin={5} aria-valuemax={95} aria-valuenow={Math.round(split * 100)} style={{ left: `${split * 100}%` }}
          onKeyDown={ev => { const d = { ArrowLeft: -0.02, ArrowRight: 0.02 }[ev.key]; if (d) { ev.preventDefault(); setSplit(q => Math.min(0.95, Math.max(0.05, q + d))) } }}
          onPointerDown={ev => {
            ev.stopPropagation()
            const r = stage.current.getBoundingClientRect()
            const mv = e2 => setSplit(Math.min(0.95, Math.max(0.05, (e2.clientX - r.left) / r.width)))
            const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up) }
            window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
          }} />}
      </main>

      {show.BIF && preset && <Bifurcation data={preset.bifurcation} gamma={params.g} onGamma={g => setParams(p => ({ ...p, g }))} />}

      <aside className="panel">
        <section>
          <div className="tabs">{Object.keys(VIEWS).map(m => <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{VIEWS[m]}</button>)}</div>
          {map ? <>
            <p>Each pixel is one start, run for {BASIN_T} beats. {mode === 'COMPARE' && 'Drag the line to compare.'}</p>
            <div className="scale" role="img" aria-label="Colour scale: dark blue got on target soon, pale blue late, pale red not within 25 beats"><span>sooner</span><i /><span>later</span><i className="never" /><span>not in 25 beats</span></div>
            <p>Black dots: where strips go with no control, and where the AI trained. The square includes starts outside the chaos, so scores differ from the test. {read.scan < 1 ? `Solving, ${(read.scan * 100).toFixed(0)}%.` : 'Solved.'}</p>
          </> : <p>{mode === 'FLOW' ? 'Every strip as it moves.' : 'Every strip, seen once per beat.'} Drag in the picture to drop a new group.</p>}
        </section>

        <section>
          <h2>Controller</h2>
          {mode === 'COMPARE' ? <div className="sides">
            <span /><span>left</span><span>right</span>
            {CMP.map(c => <Fragment key={c}><span title={ctrlWhy(c) || undefined} className={off(c) ? 'dim' : ''}>{NAMES[c]}</span>
              {['left', 'right'].map(q => <Fragment key={q}>{pick(cmp[q] === c, () => setCmp(s => ({ ...s, [q]: c })), '', off(c), `${NAMES[c]}, ${q}`)}</Fragment>)}</Fragment>)}
          </div> : <div className="list">
            {['NONE', 'PYRAGAS', 'LQR', 'SAC', 'HYBRID'].map(c => <Fragment key={c}>{pick(ctrl === c, () => setCtrl(c), NAMES[c], off(c))}
              {c === 'SAC' && ctrl === 'SAC' && !at15 && <div className="sub">{['ROBUST', 'CLEAN'].map(v => <Fragment key={v}>{pick(variant === v, () => setVariant(v), v === 'CLEAN' ? 'trained without noise' : 'retrained on noise')}</Fragment>)}</div>}</Fragment>)}
          </div>}
          {(ctrl === 'PYRAGAS' || cmp.left === 'PYRAGAS' || cmp.right === 'PYRAGAS') && scrub('feedback gain', 'K', kp, setKp, { min: 0, max: 5, step: 0.05 })}
          {offDist && <p className="note">The networks were trained at push limits 0.03 and 0.15 only.</p>}
          {(ctrl === 'SAC' || ctrl === 'HYBRID') && ctrlWhy(ctrl) && mode !== 'COMPARE' && <p className="note">{NAMES[ctrl]}: {ctrlWhy(ctrl)}.</p>}
          {!map && ctrl === 'HYBRID' && !ctrlWhy('HYBRID') && show.U && <p>Math takes over inside the oval and lets go outside the dashed one.</p>}
        </section>

        <section>
          <h2>Settings {!same(params, DEFAULT) && <button className="text-btn" onClick={() => setParams(DEFAULT)}>Reset</button>}</h2>
          <div className="params">
            {par('friction', 'δ', 'd', { min: 0, max: 1, step: 0.005, digits: 3 })}
            {par('table force', 'γ', 'g', { min: 0, max: 1, step: 0.001, digits: 3 })}
            {par('stiffness', 'α', 'a', { min: -2, max: 2, step: 0.01 })}
            {par('table speed', 'ω', 'w', { min: 0.5, max: 2, step: 0.001, digits: 3 })}
            {par('stiffening', 'β', 'b', { min: 0.05, max: 2, step: 0.01 })}
            {scrub('noise', 'σ', sigma, setSigma, { min: 0, max: 0.05, step: 0.0005, digits: 4 })}
            {scrub('push limit', '', umax, setUmax, { min: 0, max: 0.25, step: 0.001, digits: 3 })}
            <span className="dim">{(umax / Math.max(params.g, 1e-9) * 100).toFixed(0)}% of table force</span>
          </div>
          <p>Drag a number sideways, or click it to type.</p>
        </section>

        <section>
          <h2>Target</h2>
          <div className="target">
            <select aria-label="Target path" value={orbit?.id || ''} onChange={ev => setTarget(ev.target.value)}>
              {orbitsValid && orbits.list.map(o => <option key={o.id} value={o.id}>{o.id}</option>)}
            </select>
            {orbit && <span>multipliers {minus(mu[0])}, {minus(mu[1])}</span>}
          </div>
          {orbit && !orbit.pyragas_admissible && <p className="note">Delayed feedback cannot hold this path (odd-number limitation).</p>}
          {!orbitsValid && <p className="note">{online ? (solving ? 'Solving for the repeating paths.' : 'No repeating paths found.') : 'Without the Python engine, targets exist only at the default settings.'}</p>}
        </section>

        <section>
          <h2>Show</h2>
          <div className="shows">
            {[['U', 'repeating paths', 'Repeating paths, with the directions that lead in (solid) and out (dashed)'], ['G', 'uncontrolled copy', 'The same starts with no control'], ['F', 'push directions', 'Which way the controller would push at each point']].map(([t, label, tip]) =>
              <button key={t} className="pick" title={`${tip}. Key: ${t}`} aria-pressed={show[t]} onClick={() => setShow(s => ({ ...s, [t]: !s[t] }))}>{label}</button>)}
            <button className="pick" title="Where strips settle or scatter for every table force" aria-pressed={show.BIF} onClick={() => setShow(s => ({ ...s, BIF: !s.BIF }))}>bifurcation</button>
          </div>
          <p>{read.t.toFixed(1)} beats, {read.fps.toFixed(0)} frames a second. Keys: space pauses, R restarts.</p>
        </section>

        <section className="run">
          <button className="solid" onClick={() => setPaused(p => !p)}>{paused ? 'Run' : 'Pause'}</button>
          <button className="text-btn" onClick={exportPlate}>Save picture and data</button>
        </section>
      </aside>
    </div>
  )
}
