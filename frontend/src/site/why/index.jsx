import { useMemo, useRef, useState } from 'react'
import { context } from '../../sim.js'
import { Pct, useScene } from '../ui.jsx'
import { settle, LOCK } from './facts.js'
import { makeScene } from './scene.js'
import Gate from './Gate.jsx'
import './why.css'

const NAMES = ['AI alone', 'AI + math'], KEY = [[2, 'stayed inside'], [1, 'slipped, back in'], [0, 'outside now']]
const p100 = v => Math.round(100 * v)

export default function Why({ preset }) {
  const root = useRef(null), d0 = useRef(null), d1 = useRef(null), S = useRef(null)
  const [ctx, path] = useMemo(() => { const c = context(preset); return [c, settle(c)] }, [preset])
  const starts = useMemo(() => preset.attractor_section_phase0.slice(0, 120), [preset])
  const [live, setLive] = useState({ shaking: false, sides: [path.work, 0].map(w => ({ n: [0, 0, 300], gone: 0, held: 100, work: p100(w) })) })
  const [kept, setKept] = useState(null), [oval, setOval] = useState(null)
  const was = useRef(false), pointer = useRef(false), [say, setSay] = useState('')
  const error = useScene(root, d0, ({ still }) => S.current = makeScene({ ctx, path, disc: [d0.current, d1.current], still, onRead: r => { if (was.current && !r.shaking) setSay(`After the shake: AI alone ${r.sides[0].held}% on target, AI + math ${r.sides[1].held}%.`); was.current = r.shaking && r.byUser; setLive(r) } }))
  const hold = on => S.current?.shake(on), key = on => e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) hold(on) } }
  const rest = Math.sqrt(-ctx.prm.a / ctx.prm.b), f = v => v.toFixed(3), blank = '...'

  return <section className="sec why" id="why" ref={root}>
    <div className="why-live">
      <div className="why-head">
        <h2>Why the AI lets go</h2>
        <p>Each dot is one simulated strip. The ring in the middle is the target. AI + math settles right on it. The AI alone settles, on average, {p100(path.mean / LOCK)}% of the way out to the edge, so a small shake can tip its strips over.</p>
      </div>
      {error ? <p className="why-pair">This picture could not be drawn here. With no shake the AI circles {f(path.min)} to {f(path.max)} from the target, where {LOCK} is the edge. AI + math sits on the target.</p> :
        <div className="why-pair">
          {NAMES.map((n, i) => { const s = live.sides[i]; return <div key={n}>
            <h3>{n}</h3><Pct v={s.held} />
            <p>on target: inside the circle for the last 5{'\u00a0'}beats</p>
            <canvas ref={[d0, d1][i]} role="img" aria-label={i ? 'AI plus math: 300 strips sit on the target, and stay well inside the circle when shaken.' : 'AI alone: 300 strips circle around the target, part of the way out. When shaken they keep slipping over the edge of the circle.'} />
            <p className="why-mark">{i ? 'AI + math settles here' : 'the AI settles on this path'}</p>
            <ul>{KEY.map(([k, words]) => <li key={k} className={`why-k${k}`}><b>{s.n[k]}</b> {words}{!k && s.gone > 0 && <span className="why-gone">({s.gone} out of view)</span>}</li>)}</ul>
            <p>Pushing at {s.work}% of full strength</p>
          </div> })}
        </div>}
      <p className="sr" role="status">{say}</p>
      {!error && <button className="solid" aria-pressed={live.shaking} onClick={() => { if (!pointer.current) { hold(true); hold(false) } pointer.current = false }} onPointerDown={e => { pointer.current = true; e.currentTarget.setPointerCapture(e.pointerId); hold(true) }} onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onKeyDown={key(true)} onKeyUp={key(false)} onBlur={() => live.shaking && hold(false)} onContextMenu={e => e.preventDefault()}>{live.shaking ? 'Shaking' : 'Hold to shake'}</button>}
      <div className="why-find">
        <p>Most of the damage comes from where the AI settles. We told the same math to hold the AI's path. After 7 beats of shaking it kept {kept ? p100(kept[1]) : blank}% of its strips. On the target it kept {kept ? p100(kept[0]) : blank}%.</p>
        <p className="why-small">The picture moves along with the target: left to right is position, up and down is speed. Strips far outside leave it. The edge is {LOCK} from the target, or 1/{Math.round(2 * rest / LOCK)} of the distance between the strip's two resting places. This AI, one trained network, circles {f(path.min)} to {f(path.max)} away. Another could settle closer or farther. Full strength is {p100(ctx.umax / ctx.prm.g)}% of the table's force. Both sides get the same random kicks.</p>
      </div>
    </div>
    <div className="why-hand">
      <Gate ctx={ctx} path={path} starts={starts} onKept={setKept} onOval={setOval} />
      <div>
        <h3>The handover</h3>
        <p>Far from the target, the AI steers. It is good at bringing strips in from all over.</p>
        <p>When a strip enters the oval, the math takes over and pulls it to the middle. The oval reaches {oval ? Math.round(oval[0]) : blank} to {oval ? Math.round(oval[1]) : blank} times as far out as the circle, so the math steps in well before a strip is on target.</p>
        <p>If a strip gets out past an oval {p100(ctx.hyb.r_exit / ctx.hyb.r - 1)}% larger, the AI takes it back.</p>
      </div>
    </div>
  </section>
}
