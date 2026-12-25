import { useMemo, useRef, useState } from 'react'
import { context } from '../../sim.js'
import { Pct, useScene } from '../ui.jsx'
import { settle, LOCK } from './facts.js'
import { makeScene } from './scene.js'
import Gate from './Gate.jsx'
import './why.css'

const NAMES = ['AI alone', 'AI + math']
const p100 = v => Math.round(100 * v)

export default function Why({ preset }) {
  const root = useRef(null), d0 = useRef(null), d1 = useRef(null), u0 = useRef(null), u1 = useRef(null), n0 = useRef(null), n1 = useRef(null), lens = useRef(null), S = useRef(null)
  const [ctx, path] = useMemo(() => { const c = context(preset); return [c, settle(c)] }, [preset]), [moved, setMoved] = useState(null)
  const starts = useMemo(() => preset.attractor_section_phase0.slice(0, 120), [preset])
  const [live, setLive] = useState({ shaking: false, sides: [{ held: 100, work: p100(path.work), gone: 0, one: true }, { held: 100, work: 0, gone: 0, one: true }] }), [scale, setScale] = useState(0)
  const error = useScene(root, d0, ({ still }) => S.current = makeScene({ ctx, path, disc: [d0.current, d1.current], push: [u0.current, u1.current], notes: [n0.current, n1.current], lens: lens.current, still, onRead: setLive, onScale: setScale }))
  const hold = on => S.current?.shake(on), key = on => e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) hold(on) } }
  const xs = ctx.orbit.map(o => o[0]), vs = ctx.orbit.map(o => o[1]), pad = 0.08
  const box = [Math.min(...xs) - pad, -Math.max(...vs) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...vs) - Math.min(...vs) + 2 * pad]
  const rest = Math.sqrt(-ctx.prm.a / ctx.prm.b), f = v => v.toFixed(3)

  return <section className="sec why" id="why" ref={root}>
    <div className="why-live">
    <div className="why-head">
      <div>
        <h2>Why the AI lets go</h2>
        <p>Here we ride along with the target, so it stays still in the middle. AI + math settles exactly on it. The AI alone circles around it, on average {p100(path.mean / LOCK)}% of the way to the edge, so a small shake tips its strips out.</p>
        <button className="solid" aria-pressed={live.shaking} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); hold(true) }} onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onKeyDown={key(true)} onKeyUp={key(false)} onBlur={() => live.shaking && hold(false)} onContextMenu={e => e.preventDefault()}>{live.shaking ? 'Shaking' : 'Hold to shake'}</button>
      </div>
      <figure className="why-lens">
        <svg viewBox={box.join(' ')} aria-hidden="true">
          <path d={'M' + ctx.orbit.map(([x, v]) => `${x} ${-v}`).join('L') + 'Z'} />
          <circle ref={lens} r={LOCK} cx={ctx.orbit[0][0]} cy={-ctx.orbit[0][1]} />
        </svg>
        <figcaption>One whole swing of the target: position across, speed up. The small circle is the view below, {Math.round(scale)} times larger.</figcaption>
      </figure>
    </div>
    {error ? <p>This picture could not be drawn here. At rest the AI circles {f(path.min)} to {f(path.max)} from the target, where {LOCK} is the limit. AI + math sits on it.</p> :
      <div className="why-pair">
        {NAMES.map((n, i) => { const s = live.sides[i]; return <div className="why-side" key={n}>
          <div className="why-view">
            <canvas ref={[d0, d1][i]} role="img" aria-label={i ? 'AI plus math: 300 strips sit on the target, and stay well inside the limit when shaken.' : 'AI alone: 300 strips circle beside the target, inside the limit. When shaken they keep spilling over it.'} />
            <div className="why-name"><h3>{n}</h3><Pct v={s.held} /><span>on target for 5{'\u00a0'}beats</span></div>
            <span className="why-note" ref={[n0, n1][i]}>{i ? <>Limit: {LOCK}<br />from target</> : <>AI circles<br />{f(path.min)} to {f(path.max)}<br />from target</>}</span>
            <span className="why-gone">{s.gone > 0 ? `${s.gone} of 300 strips are out of view` : s.one ? '300 strips, all on one spot' : '300 strips'}</span>
          </div>
          <div className="why-row"><span>Pushes on one strip</span><span>average {s.work}% of full push</span></div>
          <canvas className="why-push" ref={[u0, u1][i]} aria-hidden="true" />
        </div> })}
      </div>}
    <p className="why-cap">Each strip gets its own random kicks, the same on both sides. The outer lines are full push, {p100(ctx.umax / ctx.prm.g)}% of the table's force. Even with no shake the AI peaks at {p100(path.peak)}% of full push to hold its path.</p>
    </div>
    <div className="why-hand">
      <Gate ctx={ctx} path={path} starts={starts} onMoved={setMoved} />
      <div>
        <h3>The handover</h3>
        <p>AI + math uses each for what it does well. The AI steers a strip in from far away. Once it crosses the oval, the math pulls it to the middle.</p>
        <p>The offset does most of the damage. Told to hold the AI's path instead of the target, the same math kept only {moved === null ? '...' : p100(moved)}% of its strips after 7 beats of shaking.</p>
        <p className="why-small">This is one trained network. It circles {f(path.min)} to {f(path.max)} from the target, and the limit is {LOCK}, or 1/{Math.round(2 * rest / LOCK)} of the distance between the strip's two resting places. Another network could settle closer or farther.</p>
      </div>
    </div>
  </section>
}
