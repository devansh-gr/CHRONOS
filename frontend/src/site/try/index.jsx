import { useMemo, useRef, useState } from 'react'
import { context } from '../../sim.js'
import { useScene } from '../ui.jsx'
import { Try, Odds, others, FULL, SLOW, GOAL, RUN, FREE, SHAKE, N } from './game.js'
import { Rig } from './draw.js'
import './try.css'

const NAME = { you: 'You', example: 'Example player', sac: 'AI alone', hybrid: 'AI + math' }
const b1 = v => (Math.floor(v * 10 + 1e-9) / 10).toFixed(1)

export default function Section({ preset }) {
  const root = useRef(), canvas = useRef(), rail = useRef(), scene = useRef()
  const [ui, setUi] = useState({ who: 'example', beats: '0.0', done: false, lost: false, free: false, slow: true, shaking: false, ready: false }), [tried, setTried] = useState(false), [slow, setSlow] = useState(true), [round, setRound] = useState(null), [odds, setOdds] = useState(null)
  const ctx = useMemo(() => context(preset), [preset])

  const error = useScene(root, canvas, ({ still }) => {
    const rig = new Rig(canvas.current, ctx.orbit, () => { dirty = true }), S = scene.current = { slow: true, pull: 0, key: 0 }
    let t, kicks = 7, many = new Odds(ctx, 200), acc = 0, last = null, hold = 0, ghost = null, key = '', wasSlow = true, dirty = true
    const waiting = () => t.who === 'you' && t.lane.k === FREE && !S.began     // the strip is held, and the clock stands still, until the first push
    const deal = seed => { kicks = seed; setRound({ you: null, ...others(ctx, kicks) }) }
    const shown = () => {
      const s = { who: t.who, beats: b1(t.beats), done: t.done, lost: t.lost !== null, free: t.free, slow: wasSlow, raw: t.beats, speed: t.speed, shaking: t.lane.k > SHAKE, ready: waiting() }, k = [s.who, s.beats, s.done, s.lost, s.free, s.shaking, s.ready].join()
      if (k !== key) { key = k; setUi(s) }
    }
    S.go = (who, pushing) => {
      if (who !== 'you' || (t.who === 'you' && t.lost === null)) S.pull = S.key = 0
      if (who === 'you') deal(Math.floor(Math.random() * 2 ** 31))     // a new shake for every try; the others get the same one
      S.began = false; t = new Try(ctx, who, kicks, who === 'you' ? (pushing ? 0 : .3) : .4); acc = 0; hold = 0; wasSlow = S.slow; dirty = true
      if (who === 'you') { ghost = null; setTried(true) }
      shown()
    }
    S.busy = () => t.who === 'you' && (!t.done || hold < .7)
    deal(kicks); S.go('example')
    if (still) { while (!t.done) t.step(); shown() }
    let told = 0
    const tell = u => { const r = rail.current, p = Math.round(10 * Math.abs(u)) * 10; r.setAttribute('aria-valuenow', Math.sign(u) * p); r.setAttribute('aria-valuetext', p ? `${p === 100 ? 'full' : `${p}%`} push ${u < 0 ? 'left' : 'right'}` : 'no push') }
    const move = (u, now) => {   // the handle follows every push; a screen reader hears only the visitor's own, at most twice a second
      rail.current.style.setProperty('--u', u.toFixed(3))
      if (t.who === 'you' && !t.done) { if (now - told >= 500) { told = now; tell(u) } } else if (told) { told = 0; tell(0) }
    }
    if (import.meta.env.DEV) window.TRY = { get t() { return t }, get acc() { return acc } }   // for tests only
    return {
      frame(now) {
        const dt = last === null ? 0 : Math.min(.05, (now - last) / 1000); last = now
        if (!t.done) {
          if (!S.pull && t.who === 'you') { const d = S.key - (S.ramp || 0); S.ramp = (S.ramp || 0) + Math.sign(d) * Math.min(Math.abs(d), dt * (S.key ? 4 : 8)) }
          t.push = S.pull ? S.pull.u : S.ramp || 0; wasSlow = S.slow || (t.free && wasSlow)
          if (Math.abs(t.push) > .05) S.began = true
          acc += dt * (S.slow || t.who === 'example' ? SLOW : FULL) * N
          for (; acc >= 1 && !t.done && !waiting(); acc--) t.step()
          if (waiting()) acc = 0
          shown(); dirty = true
          if (t.done && t.who === 'you') { ghost = t.hist; const you = t.beats; setRound(q => ({ ...q, you })) }
        } else {
          hold += dt
          if (t.who === 'example' && hold > 1.8 && !still) S.go('example')
        }
        if (many && many.step(4)) { setOdds(many.slipped); many = null }
        if (!dirty) return
        dirty = false
        rig.draw(t, t.done || waiting() ? 1 : acc, t.who === 'sac' || t.who === 'hybrid' ? ghost : null, { you: 'you take over', example: 'the player takes over', sac: 'AI alone takes over', hybrid: 'AI + math takes over' }[t.who], still)
        move(t.who === 'you' ? (t.done ? 0 : t.push) : t.hist.at(-1).u, now)
      },
      resize() { rig.resize(); dirty = true },
    }
  }, [ctx])

  const start = () => { scene.current?.go('you'); rail.current.focus({ preventScroll: true }) }
  // On the rail the push is where the handle is. A mouse may also grab the drawing: then it is how far it has moved since.
  const aim = (e, x0) => { const w = (rail.current.clientWidth - 64) / 2; scene.current.pull = { id: e.pointerId, x0, u: Math.max(-1, Math.min(1, (e.clientX - x0) / w)) } }
  const down = e => { const S = scene.current; if (!S || e.button) return; e.currentTarget.setPointerCapture(e.pointerId); if (!S.busy()) S.go('you', true)
    const r = rail.current.getBoundingClientRect(); aim(e, e.currentTarget === rail.current ? r.left + r.width / 2 : e.clientX) }
  const drag = e => { if (scene.current?.pull?.id === e.pointerId) aim(e, scene.current.pull.x0) }
  const up = e => { const S = scene.current; if (S?.pull?.id === e.pointerId) { S.ramp = 0; S.pull = 0 } }
  const press = e => {
    const S = scene.current, d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!S) return
    if (d) { e.preventDefault(); if (!S.busy() && !e.repeat) S.go('you', true); S.held = { ...S.held, [d]: true }; S.key = d }
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); S.go('you') }
  }
  const letGo = e => { const S = scene.current, d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!S) return
    if (e.type === 'blur') S.held = {}; else if (d) S.held = { ...S.held, [d]: false }; else return
    S.key = S.held[S.key] ? S.key : S.held[-S.key] ? -S.key : 0 }

  const { who, done, lost, free, beats, shaking, ready } = ui, me = who === 'you', over = done || lost, all = done && !lost
  const lead = who === 'example' ? 'Example: a simulated player' : ready ? 'Your turn' : !free ? `${NAME[who]}: get ready` : me ? (over ? `You held it${ui.slow ? ' in slow motion' : ''} for` : 'You are holding it') : `${NAME[who]} ${over ? 'held it for' : 'is holding it'}`
  const note = who === 'example' ? 'Drag the handle to push, or hold the arrow keys.'
    : ready || !free ? (me ? 'The clock starts with your first push.' : 'Same start, same limit, same shake.')
    : !over ? (shaking ? 'Shaking. The frame moves with the real kicks, enlarged.' : me ? 'The shake starts at 3 beats.' : 'Same start, same limit, same shake.')
    : me ? (all ? 'All the way through the shake.' : +beats >= GOAL ? 'That would count in the percentages above.' : `${ui.speed ? 'Right place, wrong speed. ' : ''}${ui.raw < round.none - .15 ? 'Doing nothing lasts longer.' : ui.raw < round.none + .15 ? 'Doing nothing lasts about as long.' : 'Longer than doing nothing.'}`)
    : all ? 'All the way through the shake.' : 'The shake pushed it past the limit.'
  const row = round && [[tried ? 'You' : 'Example', tried ? round.you : who === 'example' && done ? ui.raw : null], ['AI alone', round.sac], ['AI + math', round.hybrid], ['No pushes', round.none]]
  const often = odds && `Over 200 other random shakes, AI alone slipped off ${odds[0]} times, AI + math ${odds[1] === 0 ? 'never' : odds[1] === 1 ? 'once' : `${odds[1]} times`}.`
  const showRow = row && (tried ? round.you !== null : done)
  return <section className="sec" id="try" ref={root}>
    <div className="try-words">
      <h2>Now you try</h2>
      <p>Keep the strip on the grey target. Your push has the same limit as the AI's.</p>
    </div>
    <div className="try-score" aria-hidden="true">
      <span>{lead}</span>
      <strong className={lost ? 'try-off' : free ? 'try-on' : ''}>{[...beats].map((c, i) => <i key={i} className={c === '.' ? 'try-dot' : ''}>{c}</i>)}<small>beats</small></strong>
      <span className="try-note">{note}</span>
    </div>
    <p className="sr" aria-live="polite">{done && who !== 'example' ? `${NAME[who]} held it for ${beats} beats. ${note}` : ''}</p>
    <div className="try-row" data-on={showRow || undefined}>
      <p>Beats on target, out of {RUN}. Same start, same kicks.</p>
      {row && <dl>{row.map(([name, v]) => <div key={name}><dt>{name}</dt><dd className={v === null ? '' : v >= RUN ? 'try-on' : 'try-off'}>{v === null ? '' : b1(v)}</dd></div>)}</dl>}
      <p>{often}</p>
    </div>
    <div className="try-rig">
      {error ? <p>The drawing could not start here. The results beside it are still simulated.</p> : <>
        <canvas ref={canvas} role="img" aria-label={`Front view of one simulated steel strip writing on moving paper. ${NAME[who]}: on target for ${beats} beats.`}
          onMouseDown={e => e.preventDefault()} onPointerDown={e => { if (e.pointerType === 'mouse') { rail.current.focus({ preventScroll: true }); down(e) } }} onPointerMove={drag} onPointerUp={up} onPointerCancel={up} />
        <div className="try-rail" ref={rail} tabIndex={0} role="slider" aria-label="Push the strip left or right. Hold the arrow keys. Enter starts again." aria-valuemin={-100} aria-valuemax={100} aria-valuenow={0} aria-valuetext="no push"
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
