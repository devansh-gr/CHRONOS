import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CAP } from '../sim/useChronos.js'
import { COLORS, NAMES, RED, GREEN, GOLD } from '../theme.js'

const fmt = (v, d = 3) => (v == null ? '…' : v.toFixed(d))
const sci = v => (v < 1e-3 && v > 0 ? v.toExponential(1) : v.toFixed(3))
const enter = (d = 0) => ({ initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { delay: 0.6 + d, duration: 0.7, ease: [0.2, 0.7, 0.2, 1] } })

export function status(m, ui) {
  if (!m) return { text: 'Linking to engine', sub: '', tone: 'amber' }
  const name = { pyr: 'Pyragas delayed feedback', fb: 'State feedback', none: 'No control' }[ui.controller]
  if (!m.on) return m.nexus ? { text: 'Timelines diverged', sub: `${m.nexus} of 7 variants split from the prime`, tone: 'red' } : { text: 'Timelines diverging', sub: 'No intervention', tone: 'amber' }
  if (m.locked === 8) return { text: 'Sacred Timeline restored', sub: name + (ui.controller === 'pyr' ? ', controller now silent' : ''), tone: 'green' }
  if (m.other_lock && ui.controller === 'pyr') return { text: `Landed on orbit ${ui.target === 'A' ? 'B' : 'A'} instead`, sub: 'Delayed feedback holds any period-T orbit it can, and orbit B is not one of them', tone: 'red' }
  if (m.locked) return { text: `${m.locked} of 8 timelines locked`, sub: name + ' acting', tone: 'amber' }
  return { text: 'Intervening', sub: `${name}, waiting for the state to come close`, tone: 'amber' }
}

export function TopBar({ link, m }) {
  return (
    <motion.header className="top" {...enter(0)}>
      <div>
        <div className="mark">CHRONOS</div>
        <div className="sub">Temporal stability instrument · forced Duffing oscillator</div>
        <div className="eqn">ẍ + 0.3ẋ − x + x³ = 0.5 cos 1.2t + u(t)</div>
      </div>
      <div className="clock">
        <div className={`link ${link}`}><i />{link === 'live' ? 'Engine linked' : link === 'offline' ? 'Engine offline' : 'Linking'}</div>
        <div className="t"><span>T+</span>{m ? m.periods.toFixed(1).padStart(6, '0') : '----.-'}</div>
        <div className="sub">forcing periods · RK4, T/200</div>
      </div>
    </motion.header>
  )
}

export function Roster({ m, selected, onSelect }) {
  return (
    <motion.section className="frame roster" {...enter(0.15)}>
      <h3>Timelines</h3>
      {NAMES.map((n, i) => {
        const err = m ? Math.max(m.err[i], 1e-6) : 1
        const pct = Math.min(100, Math.max(2, ((Math.log10(err) + 6) / 6) * 100))
        const locked = m && m.lock_at[i] >= 0, split = m && m.nex_at[i] >= 0
        const st = locked ? 'locked' : split ? `split T+${(m.nex_at[i] / 200).toFixed(0)}` : i ? 'tracking' : 'reference'
        return (
          <button key={n} className={`tl ${selected === i ? 'sel' : ''}`} onClick={() => onSelect(selected === i ? -1 : i)}>
            <i style={{ background: locked ? GREEN : COLORS[i] }} />
            <span>{n}</span>
            <b className="bar"><em style={{ width: pct + '%', background: locked ? GREEN : split ? RED : GOLD }} /></b>
            <small className={locked ? 'ok' : split ? 'bad' : ''}>{st}</small>
          </button>
        )
      })}
      <p className="hint">Bar: distance to the Sacred Timeline, log scale 10⁻⁶ to 1. Click a timeline or its head to isolate it.</p>
    </motion.section>
  )
}

export function Metrics({ m, ui }) {
  const s = status(m, ui)
  return (
    <motion.section className="frame metrics" {...enter(0.25)}>
      <AnimatePresence mode="wait">
        <motion.div key={s.text} className={`state ${s.tone}`} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.35 }}>
          <b>{s.text}</b><span>{s.sub}</span>
        </motion.div>
      </AnimatePresence>
      <dl>
        <div><dt>λ<sub>max</sub> free system</dt><dd>{m?.lyapunov != null ? (m.lyapunov > 0 ? '+' : '') + fmt(m.lyapunov) : '…'}<small>/t</small></dd></div>
        <div><dt>Nexus events</dt><dd className={m?.nexus ? 'bad' : ''}>{m ? m.nexus : 0}<small>/7</small></dd></div>
        <div><dt>Locked to target</dt><dd className={m?.locked ? 'ok' : ''}>{m ? m.locked : 0}<small>/8</small></dd></div>
        <div><dt>|u| prime, now</dt><dd>{m ? sci(m.u_now) : '…'}</dd></div>
        <div><dt>∫u² dt prime</dt><dd>{m ? m.Ju.toFixed(3) : '…'}</dd></div>
        <div><dt>Controller</dt><dd className="small">{m?.on ? { pyr: 'Pyragas', fb: 'Feedback' }[ui.controller] : 'Idle'}</dd></div>
      </dl>
    </motion.section>
  )
}

export function Divergence({ store, m, eps }) {
  const [paths, setPaths] = useState([])
  useEffect(() => {
    const id = setInterval(() => {
      const s = store.current
      if (!s || !s.count) return
      const W = 260, H = 110, out = []
      const start = (s.head - s.count + CAP) % CAP
      const span = Math.max(s.n * 10, s.kLatest - s.branchK)
      for (let b = 1; b < s.nb; b++) {
        let d = ''
        for (let q = 0; q < s.count; q += 6) {
          const j = (start + q) % CAP, k = s.ks[j]
          if (k < s.branchK) continue
          const dist = Math.hypot(s.xs[b * CAP + j] - s.xs[j], s.vs[b * CAP + j] - s.vs[j])
          const l = Math.log10(Math.max(dist, 1e-9))
          const X = ((k - s.branchK) / span) * W, Y = H - ((l + 9) / 10) * H
          d += (d ? 'L' : 'M') + X.toFixed(1) + ' ' + Y.toFixed(1)
        }
        out.push(d)
      }
      setPaths(out)
    }, 250)
    return () => clearInterval(id)
  }, [store])
  const s = store.current, lam = m?.lyapunov
  let pred = null
  if (s && lam > 0) {
    const span = Math.max(s.n * 10, s.kLatest - s.branchK), l0 = Math.log10(eps)
    const tEnd = ((-1 - l0) * Math.LN10) / lam, kEnd = Math.min(span, tEnd / s.h)
    const y = l => 110 - ((l + 9) / 10) * 110
    pred = `M0 ${y(l0)}L${((kEnd / span) * 260).toFixed(1)} ${y(l0 + (lam * kEnd * s.h) / Math.LN10).toFixed(1)}`
  }
  return (
    <motion.section className="frame diverge" {...enter(0.35)}>
      <h3>Divergence from prime</h3>
      <svg viewBox="0 0 260 110" preserveAspectRatio="none">
        {[-8, -6, -4, -2, 0].map(l => <line key={l} x1="0" x2="260" y1={110 - ((l + 9) / 10) * 110} y2={110 - ((l + 9) / 10) * 110} className="grid" />)}
        <line x1="0" x2="260" y1={110 - (8 / 10) * 110} y2={110 - (8 / 10) * 110} className="nexus" />
        {pred && <path d={pred} className="pred" />}
        {paths.map((d, i) => <path key={i} d={d} stroke={COLORS[i + 1]} className="dv" />)}
      </svg>
      <div className="legend"><span>log₁₀ ‖δx‖, since branching</span><span className="r">red line: 0.1 nexus · dashed: e<sup>λt</sup></span></div>
    </motion.section>
  )
}

export function EventLog({ log }) {
  return (
    <div className="events">
      <AnimatePresence initial={false}>
        {log.slice(0, 4).map(ev => (
          <motion.div key={ev.id} className={`ev ${ev.type}`} layout initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
            <b>{ev.type === 'nexus' ? 'Nexus event' : ev.type === 'lock' ? 'Timeline locked' : 'Lock lost'}</b>
            <span>{NAMES[ev.i]} · T+{(ev.k / 200).toFixed(1)}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

export function Console({ ui, set, send, m, system }) {
  const muA = Math.min(...system.orbits.A.mu), muB = Math.max(...system.orbits.B.mu)
  const slider = (key, label, min, max, step, show = v => v) => (
    <label className="sl">
      <span>{label}<output>{show(ui[key])}</output></span>
      <input type="range" min={min} max={max} step={step} value={key === 'eps' ? Math.log10(ui.eps) : ui[key]}
        onChange={e => { const v = key === 'eps' ? 10 ** +e.target.value : +e.target.value; set(key, v) }} />
    </label>
  )
  return (
    <motion.footer className="console" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9, duration: 0.8, ease: [0.2, 0.7, 0.2, 1] }}>
      <div className="acts">
        <button className="primary" onClick={() => send('branch', ui.eps)}>Branch timelines</button>
        <button className={m?.on ? 'armed' : 'go'} disabled={ui.controller === 'none'} onClick={() => send('intervene', !m?.on)}>{m?.on ? 'Stop intervention' : 'Intervene'}</button>
        <button onClick={() => set('paused', !ui.paused)}>{ui.paused ? 'Resume' : 'Pause'}</button>
        <button onClick={() => send('replay')}>Replay</button>
        <button onClick={() => send('reset')}>New start</button>
      </div>
      <div className="seg" role="group" aria-label="Controller">
        {[['none', 'Off'], ['pyr', 'Pyragas'], ['fb', 'State feedback']].map(([v, l]) => (
          <button key={v} aria-pressed={ui.controller === v} onClick={() => set('controller', v)}>{l}</button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Target orbit">
        <button aria-pressed={ui.target === 'A'} onClick={() => set('target', 'A')}>Orbit A <small>μ {muA.toFixed(2)}</small></button>
        <button aria-pressed={ui.target === 'B'} onClick={() => set('target', 'B')}>Orbit B <small>μ +{muB.toFixed(1)}</small></button>
      </div>
      <div className="sliders">
        {slider('eps', 'Branch offset ε', -8, -2, 0.5, v => '10^' + Math.log10(v).toFixed(1))}
        {slider('kp', 'Pyragas K', 0, 3, 0.1, v => v.toFixed(1))}
        {slider('kf', 'Feedback k', 0, 5, 0.1, v => v.toFixed(1))}
        {slider('umax', 'u max', 0.05, 1, 0.05, v => v.toFixed(2))}
        {slider('speed', 'Speed T/s', 0.25, 8, 0.25, v => v.toFixed(2))}
      </div>
    </motion.footer>
  )
}
