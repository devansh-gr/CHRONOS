import { useEffect, useRef, useState } from 'react'
import { Pct, useScene } from '../ui.jsx'
import { makeScene } from './scene.js'
import './hero.css'

const still = matchMedia('(prefers-reduced-motion: reduce)').matches   // the frame does not move then
const LEFT = [['sac', 'AI alone', 'trained without shaking', 'AI alone drops to a few percent and AI + math stays at 100%'], ['lqr', 'Math alone', 'slower to get there', 'Math alone loses a few percent and AI + math stays at 100%']]

// Also shown alone while the data loads.
export const Head = () => (
  <header className="hero-head">
    <h1>AI gets there. Math stays there.</h1>
    <p>65,536 simulated steel strips a side swing in chaos. Tiny pushes steer them to the outlined target: blue is on it, red is off. On the right, math takes over up close.</p>
  </header>
)

export default function Section({ preset }) {
  const root = useRef(), canvas = useRef(), scene = useRef(), button = useRef(), handled = useRef(-1e9)
  const [s, set] = useState({ l: null, r: null, left: 'sac', shaking: false, ready: false, say: '' })
  const [failed, setFailed] = useState(false)
  const error = useScene(root, canvas, ({ still }) => (scene.current = makeScene(canvas.current, { root: root.current, preset, still, onState: set, onFail: () => setFailed(true) })), [preset]) || failed

  useEffect(() => {
    const go = e => {
      root.current.scrollIntoView({ behavior: still ? 'auto' : 'smooth' })
      button.current?.focus({ preventScroll: true })
      handled.current = performance.now(); button.current?.dispatchEvent(new Event('click', { bubbles: true }))   // wakes the scene if motion is paused; once() ignores it
      scene.current?.shakeWith(e.detail)
    }
    window.addEventListener('shake-with', go); return () => window.removeEventListener('shake-with', go)
  }, [])

  const busy = !s.ready && !s.shaking, [, name, note, result] = LEFT.find(([id]) => id === s.left), num = v => v === null ? <span className="pct">&nbsp;</span> : <Pct v={v} />
  const touch = () => { handled.current = performance.now() }
  const down = e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); touch(); scene.current?.press() }, up = () => scene.current?.release()
  const hold = e => e.key === ' ' || e.key === 'Enter'
  return (
    <section className="sec hero" id="hero" ref={root}>
      <canvas ref={canvas} style={error ? { display: 'none' } : undefined} role="img" aria-label={`Simulation. Two frames on one shaken table, each holding 65,536 steel strips over two magnets.${s.l === null ? '' : ` ${name}: ${s.l}% on target. AI + math: ${s.r}% on target.`} When the same shake hits both, ${result}.`} />
      <Head />
      {!error && <div className="hero-sides">
        <div className="hero-side">
          <div className="hero-names" role="group" aria-label="Left side">{LEFT.map(([id, n]) => <button key={id} aria-pressed={s.left === id} onClick={() => s.left !== id && scene.current?.setLeft(id)}>{n}</button>)}</div>
          <span className="hero-note">{note}</span>{num(s.l)}<span className="hero-cap">on target for the last 5 beats</span>
        </div>
        <div className="hero-side hero-right">
          <div className="hero-names">AI + math</div>
          <span className="hero-note">&nbsp;</span>{num(s.r)}<span className="hero-cap">on target for the last 5 beats</span>
        </div>
      </div>}
      {error
        ? <p className="hero-error">The simulation did not start in this browser. It needs WebGL2. In it, the same shake drops the AI alone from 99% to about 4% on target, and AI + math stays at 100%.</p>
        : <div className="hero-act">
            <p className="hero-say">{s.say}{s.plan && ' '}{s.plan && <small>{s.plan}</small>}</p>
            <p className="sr" aria-live="polite">{s.over && `${name} ${s.over[0]}%, AI + math ${s.over[1]}%`}</p>
            <button ref={button} className="solid" aria-disabled={busy} onPointerDown={down} onPointerUp={() => { touch(); up() }} onPointerCancel={up} onBlur={up} onContextMenu={e => e.preventDefault()}
              onKeyDown={e => { if (hold(e)) { e.preventDefault(); touch(); if (!e.repeat) scene.current?.press() } }} onKeyUp={e => { if (hold(e)) { touch(); up() } }}
              onClick={() => performance.now() - handled.current > 400 && scene.current?.once()}>Hold to shake</button>
            <button className="text-btn" onClick={() => scene.current?.again()}>Start over</button>
          </div>}
    </section>
  )
}
