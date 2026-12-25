import { useEffect, useRef, useState } from 'react'
import { Landscape, START } from './arena/Landscape.js'
import './hero.css'

const SHAKE = 0.01                       // noise while the button is held, the benchmark's middle setting
const CHAOS_T = 5, GATHER = 2.6, FAST = 8, RUN = 1.7   // free periods before control starts; periods per second
const FULL = 0.9995                      // every state locked, to the nearest 0.1%
const LEFT = { sac: 'AI alone', lqr: 'Math alone' }
const pct = v => `${v >= FULL ? 100 : Math.floor(100 * v)}%`   // never rounds up to 100
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function Hero({ preset }) {
  const root = useRef(), canvas = useRef(), wrap = useRef(), eng = useRef(null), nums = [useRef(), useRef()]
  const [left, setLeft] = useState('sac')
  const [phase, setPhase] = useState('chaos')      // chaos -> gather -> ready
  const [shaking, setShaking] = useState(false)
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState(false)
  const [stack, setStack] = useState(false)

  useEffect(() => {
    let L
    try { L = new Landscape(canvas.current, preset) } catch (e) { console.warn(e); setError(true); return }
    const E = eng.current = { L, left: 'sac', phase: '', visible: true, touched: false, idle: 0, auto: 0, hold: false, sec: 0 }
    const still = reduced()
    const go = p => {
      if (p === E.phase) return
      E.phase = p; E.idle = 0; setPhase(p)
      if (p === 'chaos') { L.setControllers('none', 'none'); L.track = 0 } else { L.setControllers(E.left, 'hybrid'); L.track = 1 }
      if (p !== 'ready') { L.rate = GATHER; E.full = false }
    }
    E.start = START
    E.restart = c => { E.start = c; E.shake(false); E.phase = ''; go('chaos'); L.seed(c) }
    E.drop = c => { E.shake(false); E.phase = ''; go('gather'); L.seed(c, 0.06, false) }
    E.shake = on => { E.hold = on; L.setNoise(on ? SHAKE : 0); setShaking(on) }
    E.setLeft = id => { if (id !== E.left) { E.left = id; E.touched = true; E.restart(E.start) } }   // both sides start over, so no score carries across
    go('chaos')
    if (still) { go('gather'); L.skip(80); go('ready'); E.full = true; L.rate = RUN; E.touched = true; setPaused(true) }          // reduced motion: a still picture until asked
    let raf, last = 0, n = 0
    const loop = now => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.1, (now - last) / 1000); last = now
      if (!E.visible) return
      if (!E.paused) {
        if (E.phase === 'chaos' && L.t >= CHAOS_T) go('gather')
        if (E.phase === 'gather' && (L.sides[1].locked > 0.85 || L.t > CHAOS_T + 22)) go('ready')
        // Speed up until the last stragglers lock, then settle to normal speed. Shaking ends the fast-forward too.
        if (E.phase !== 'chaos' && !E.full) {
          L.rate = Math.min(FAST, L.rate + 1.4 * dt)
          if (E.hold || L.sides[1].locked >= FULL || L.t > CHAOS_T + 90) { E.full = true; L.rate = RUN; E.idle = 0 }
        }
        // Until someone touches it, the button presses itself now and then, so a passive viewer sees what it does.
        if (E.phase === 'ready' && E.full && !E.touched) {
          E.idle += dt
          if (!E.hold && E.idle > 1.2 && E.idle < 1.6) E.shake(true)
          if (E.hold && E.idle > 5) E.shake(false)
          if (E.idle > 15) E.idle = 0
        }
      }
      E.sec += dt
      const j = E.hold && !still && !E.paused ? 5 : 0
      wrap.current.style.transform = j ? `translate(${(j * Math.sin(E.sec * 71)).toFixed(1)}px, ${(j * Math.sin(E.sec * 93 + 1)).toFixed(1)}px)` : ''
      L.frame(now)
      if (n++ % 5 === 0) nums.forEach((r, i) => {
        const v = L.sides[i].locked
        r.current.textContent = pct(v); r.current.style.setProperty('--v', v.toFixed(3))
      })
    }
    raf = requestAnimationFrame(loop)
    const lost = () => { cancelAnimationFrame(raf); setError(true) }
    canvas.current.addEventListener('webglcontextlost', lost)
    const ro = new ResizeObserver(() => { L.resize(); setStack(L.stack) }); ro.observe(canvas.current)
    const io = new IntersectionObserver(([x]) => { E.visible = x.isIntersecting; if (!E.visible) E.shake(false) }); io.observe(root.current)
    const cv = canvas.current
    return () => { cancelAnimationFrame(raf); cv.removeEventListener('webglcontextlost', lost); ro.disconnect(); io.disconnect(); L.destroy(); eng.current = null }
  }, [preset])

  useEffect(() => { eng.current?.setLeft(left) }, [left])
  useEffect(() => { const E = eng.current; if (E) { E.paused = paused; E.L.paused = paused } }, [paused])

  const press = on => { const E = eng.current; if (!E || (on ? E.phase !== 'ready' : !E.hold)) return; E.touched = true; if (on) setPaused(false); E.shake(on) }
  useEffect(() => {
    const up = () => { if (eng.current?.touched && eng.current.hold) press(false) }
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); window.addEventListener('blur', up)
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('blur', up) }
  }, [])
  const key = on => e => { if (e.code !== 'Space' && e.code !== 'Enter') return; e.preventDefault(); if (!e.repeat) press(on) }

  // A tap drops a new swarm there, on both sides. A drag or a scroll does nothing.
  const down = useRef(null)
  const onDown = e => { down.current = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, t: e.timeStamp, s: window.scrollY } : null }
  const onUp = e => {
    const d = down.current, E = eng.current; down.current = null
    if (!d || !E || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || e.timeStamp - d.t > 400 || window.scrollY !== d.s) return
    const c = E.L.pick(e.clientX, e.clientY)
    if (c) { E.touched = true; setPaused(false); E.drop(c) }
  }
  const again = () => { const S = preset.attractor_section_phase0; setPaused(false); eng.current?.restart(S[Math.floor(Math.random() * S.length)]) }

  return <section className={`hero2 is-${phase}${stack ? ' is-stack' : ''}${shaking ? ' is-shaking' : ''}`} ref={root} aria-label="Live demo">
    <div className="h-wrap" ref={wrap}>
      <canvas ref={canvas} role="img" onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => { down.current = null }}
        aria-label="Two copies of the same swarm of 65,536 simulated states. Left, one controller. Right, AI plus math. Each tries to gather the swarm onto one track." />
    </div>
    <h1>Can AI tame chaos?</h1>
    {error ? <p className="h-error">The live demo can't run on this browser or GPU right now. Everything below still works.</p> : <>
      <div className="h-side a">
        <b ref={nums[0]}>0%</b><small>on track</small>
        <div className="h-pick" role="group" aria-label="Left controller">
          {Object.entries(LEFT).map(([id, t]) => <button key={id} aria-pressed={left === id} onClick={() => setLeft(id)}>{t}</button>)}
        </div>
      </div>
      <div className="h-side b"><b ref={nums[1]}>0%</b><small>on track</small><p>AI + Math</p></div>
      <div className="h-foot">
        <button className="h-shake" aria-pressed={shaking} disabled={phase !== 'ready'} onPointerDown={e => { if (e.button === 0) press(true) }} onKeyDown={key(true)} onKeyUp={key(false)} onBlur={() => press(false)}
            onClick={e => { if (e.detail === 0) press(!shaking) }} onContextMenu={e => e.preventDefault()}>
          <span>{shaking ? 'Shaking' : 'Hold to shake'}</span>
        </button>
        <div className="h-mini">
          <button onClick={again}>New start</button>
          <button onClick={() => setPaused(p => !p)}>{paused ? 'Play' : 'Pause'}</button>
          <button onClick={() => root.current.nextElementSibling?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' })}>How it works ↓</button>
        </div>
      </div>
    </>}
  </section>
}
