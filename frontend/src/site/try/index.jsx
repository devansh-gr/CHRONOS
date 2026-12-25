import { useMemo, useRef, useState } from 'react'
import { context } from '../../sim.js'
import { useScene } from '../ui.jsx'
import { Try, run, FULL, SLOW, GOAL } from './game.js'
import { Rig } from './draw.js'
import './try.css'

const NAME = { you: 'You', example: 'Example player', sac: 'AI alone', hybrid: 'AI + math' }
const b1 = v => (Math.floor(v * 10 + 1e-9) / 10).toFixed(1)

export default function Section({ preset }) {
  const root = useRef(), canvas = useRef(), rail = useRef(), scene = useRef()
  const [ui, setUi] = useState({ who: 'example', beats: '0.0', done: false, lost: false, free: false, slow: true }), [tried, setTried] = useState(false), [slow, setSlow] = useState(true)
  const ctx = useMemo(() => context(preset), [preset]), none = useMemo(() => b1(run(ctx, 'none').beats), [ctx])

  const error = useScene(root, canvas, ({ still }) => {
    const rig = new Rig(canvas.current, ctx.orbit), S = scene.current = { slow: true, pull: 0, key: 0 }
    let t, acc = 0, last = null, hold = 0, ghost = null, key = '', wasSlow = true, dirty = true
    const shown = () => {
      const s = { who: t.who, beats: b1(t.beats), done: t.done, lost: t.lost !== null, free: t.free, slow: wasSlow, gap: t.gap, speed: t.speed }, k = [s.who, s.beats, s.done, s.lost, s.free].join()
      if (k !== key) { key = k; setUi(s) }
    }
    S.go = who => {
      if (who !== 'you' || (t.who === 'you' && t.lost === null)) S.pull = S.key = 0
      const rate = S.slow ? SLOW : FULL
      t = new Try(ctx, who, who === 'example' ? .3 : Math.max(.5, 1.6 * rate)); acc = 0; hold = 0; wasSlow = S.slow; dirty = true
      if (who === 'you') { ghost = null; setTried(true) }
      shown()
    }
    S.busy = () => t.who === 'you' && (!t.done || hold < .7)
    S.go('example')
    if (still) { while (!t.done) t.step(); shown() }
    const move = u => { rail.current.style.setProperty('--u', u.toFixed(3)); rail.current.setAttribute('aria-valuenow', Math.round(100 * u)) }
    if (import.meta.env.DEV) window.TRY = { get t() { return t }, get acc() { return acc } }   // for tests only
    return {
      frame(now) {
        const dt = last === null ? 0 : Math.min(.05, (now - last) / 1000); last = now
        if (!t.done) {
          if (!S.pull && t.who === 'you') { const d = S.key - (S.ramp || 0); S.ramp = (S.ramp || 0) + Math.sign(d) * Math.min(Math.abs(d), dt * (S.key ? 4 : 8)) }
          t.push = S.pull ? S.pull.u : S.ramp || 0; wasSlow = S.slow || (t.free && wasSlow)
          acc += dt * (S.slow || t.who === 'example' ? SLOW : FULL) * 256
          for (; acc >= 1 && !t.done; acc--) t.step()
          shown(); dirty = true
          if (t.done && t.who === 'you') ghost = t.hist
        } else {
          hold += dt
          if (t.who === 'example' && hold > 1.8 && !still) S.go('example')
        }
        if (!dirty) return
        dirty = false
        rig.draw(t, t.done ? 1 : acc, t.who === 'sac' || t.who === 'hybrid' ? ghost : null, { takes: { you: 'you take over', example: 'example player takes over', sac: 'AI alone takes over', hybrid: 'AI + math takes over' }[t.who] })
        move(t.who === 'you' ? (t.done ? 0 : t.push) : t.hist.at(-1).u)
      },
      resize() { rig.resize(); dirty = true },
    }
  }, [ctx])

  const start = () => { scene.current?.go('you'); rail.current.focus({ preventScroll: true }) }
  // On the rail the push is where the handle is. A mouse may also grab the drawing: then it is how far it has moved since.
  const aim = (e, x0) => { const w = (rail.current.clientWidth - 64) / 2; scene.current.pull = { id: e.pointerId, x0, u: Math.max(-1, Math.min(1, (e.clientX - x0) / w)) } }
  const down = e => { const S = scene.current; if (!S || e.button) return; e.currentTarget.setPointerCapture(e.pointerId); if (!S.busy()) S.go('you')
    const r = rail.current.getBoundingClientRect(); aim(e, e.currentTarget === rail.current ? r.left + r.width / 2 : e.clientX) }
  const drag = e => { if (scene.current?.pull?.id === e.pointerId) aim(e, scene.current.pull.x0) }
  const up = e => { const S = scene.current; if (S?.pull?.id === e.pointerId) { S.ramp = 0; S.pull = 0 } }
  const press = e => {
    const S = scene.current, d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!S) return
    if (d) { e.preventDefault(); if (!S.busy() && !e.repeat) S.go('you'); S.held = { ...S.held, [d]: true }; S.key = d }
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); S.go('you') }
  }
  const letGo = e => { const S = scene.current, d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!S) return
    if (e.type === 'blur') S.held = {}; else if (d) S.held = { ...S.held, [d]: false }; else return
    S.key = S.held[S.key] ? S.key : S.held[-S.key] ? -S.key : 0 }

  const { who, done, lost, free, beats } = ui, me = who === 'you', over = done || lost
  const lead = who === 'example' ? 'Example: a simulated player' : !free ? `${NAME[who]}: get ready` : me ? (over ? `You held it${ui.slow ? ' in slow motion' : ''} for` : 'You are holding it') : `${NAME[who]} ${over ? 'held it for' : 'is holding it'}`
  const note = who === 'example' ? 'Drag the handle to push, or hold the arrow keys.'
    : !over ? (me && +beats >= GOAL ? `Past ${GOAL} beats. That would count in the percentages above.` : me ? `With no pushes it lasts ${none}. Can you reach ${GOAL}?` : 'Same start, same limit.')
    : me ? (+beats >= GOAL ? `That would count in the percentages above.${ui.slow ? ' Now try it without slow motion.' : ''}` : `${ui.speed ? 'Right place, wrong speed. ' : ''}With no pushes at all it lasts ${none}.`)
    : who === 'sac' ? `Same start, same limit. On average it is ${ui.gap.toFixed(3)} from the target. The limit is 0.05.` : `Same start, same limit. On average it is ${ui.gap.toFixed(4)} from the target.`
  return <section className="sec" id="try" ref={root}>
    <div className="try-words">
      <h2>Now you try</h2>
      <p>Keep the strip on the target path. Your push has the same limit as the AI's.</p>
    </div>
    <div className="try-score" aria-hidden="true">
      <span>{lead}</span>
      <strong className={lost ? 'try-off' : free ? 'try-on' : ''}>{[...beats].map((c, i) => <i key={i} className={c === '.' ? 'try-dot' : ''}>{c}</i>)}<small>beats</small></strong>
      <span className="try-note">{note}</span>
    </div>
    <p className="sr" aria-live="polite">{done && who !== 'example' ? `${NAME[who]} held it for ${beats} beats. ${note}` : ''}</p>
    <div className="try-rig">
      {error ? <p>The drawing could not start here. With no pushes the strip stays on target for {none} beats; the AI, and AI + math, hold it from the same start.</p> : <>
        <canvas ref={canvas} role="img" aria-label={`Front view of one simulated steel strip writing on moving paper. ${NAME[who]}: on target for ${beats} beats.`}
          onPointerDown={e => { if (e.pointerType === 'mouse') { rail.current.focus({ preventScroll: true }); down(e) } }} onPointerMove={drag} onPointerUp={up} onPointerCancel={up} />
        <div className="try-rail" ref={rail} tabIndex={0} role="slider" aria-label="Push the strip left or right. Hold the arrow keys. Enter starts again." aria-valuemin={-100} aria-valuemax={100} aria-valuenow={0}
          onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onKeyDown={press} onKeyUp={letGo} onBlur={letGo}><i /></div>
      </>}
    </div>
    <div className="try-do">
      <button className="solid" onClick={start}>{tried ? 'Try again' : 'Start'}</button>
      <label><input type="checkbox" checked={slow} onChange={e => { setSlow(e.target.checked); if (scene.current) scene.current.slow = e.target.checked }} /><span>Slow motion<span className="try-wide"> (6 times slower)</span></span></label>
      <div>
        <button className="text-btn" onClick={() => scene.current?.go('sac')}>Watch AI alone</button>
        <button className="text-btn" onClick={() => scene.current?.go('hybrid')}>Watch AI + math</button>
      </div>
    </div>
  </section>
}
