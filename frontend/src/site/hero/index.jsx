import { useEffect, useRef, useState } from 'react'
import { Pct, useScene } from '../ui.jsx'
import { makeScene } from './scene.js'
import './hero.css'

const still = matchMedia('(prefers-reduced-motion: reduce)').matches   // the frame does not move then
const LEFT = [['sac', 'AI alone'], ['lqr', 'Math alone']]

// Also shown alone while the data loads.
export const Head = () => (
  <header className="hero-head">
    <h1>AI gets there. Math stays there.</h1>
    <p>65,536 simulated steel strips a side swing in chaos. Tiny pushes steer them to the grey target. On the right, math takes over up close.</p>
  </header>
)

export default function Section({ preset }) {
  const root = useRef(), canvas = useRef(), scene = useRef()
  const [s, set] = useState({ l: 0, r: 0, left: 'sac', shaking: false, ready: false })
  const [failed, setFailed] = useState(false)
  const error = useScene(root, canvas, ({ still }) => (scene.current = makeScene(canvas.current, { root: root.current, preset, still, onState: set, onFail: () => setFailed(true) })), [preset]) || failed

  useEffect(() => {
    const go = e => {
      root.current.scrollIntoView({ behavior: still ? 'auto' : 'smooth' })
      scene.current?.shakeWith(e.detail)
    }
    window.addEventListener('shake-with', go); return () => window.removeEventListener('shake-with', go)
  }, [])

  const busy = !s.ready && !s.shaking, name = LEFT.find(([id]) => id === s.left)?.[1] ?? 'AI retrained on noise'
  const down = e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); scene.current?.press() }, up = () => scene.current?.release()
  const hold = e => e.key === ' ' || e.key === 'Enter'
  return (
    <section className="sec hero" id="hero" ref={root}>
      <canvas ref={canvas} style={error ? { display: 'none' } : undefined} role="img" aria-label={`Simulation. Two frames on one shaken table, each holding 65,536 steel strips over two magnets. ${name}: ${s.l}% on target. AI + math: ${s.r}% on target. When the same shake hits both, the AI alone drops to a few percent and AI + math stays at 100%.`} />
      <Head />
      {!error && <div className="hero-sides">
        <div className="hero-side">
          <div className="hero-names" role="group" aria-label="Left side">{LEFT.map(([id, n]) => <button key={id} aria-pressed={s.left === id} onClick={() => s.left !== id && scene.current?.setLeft(id)}>{n}</button>)}</div>
          <Pct v={s.l} /><span className="hero-cap">on target for the last 5 beats</span>
        </div>
        <div className="hero-side hero-right">
          <div className="hero-names">AI + math</div>
          <Pct v={s.r} /><span className="hero-cap">on target for the last 5 beats</span>
        </div>
      </div>}
      {!error && <><div className="hero-paper" aria-hidden="true" /><div className="hero-paper hero-paper-r" aria-hidden="true" /></>}
      {(s.shaking || s.posed) && <p className="hero-same">same shake</p>}
      {error
        ? <p className="hero-error">The simulation did not start in this browser. It needs WebGL2. In it, the same shake drops the AI alone from 99% to about 4% on target, and AI + math stays at 100%.</p>
        : <div className="hero-act">
            {s.shaking && !still && <p className="hero-kicks">The frame shows one strip's random kicks, enlarged.</p>}
            <button className="solid" aria-disabled={busy} onPointerDown={down} onPointerUp={up} onPointerCancel={up} onBlur={up} onContextMenu={e => e.preventDefault()}
              onKeyDown={e => { if (hold(e)) { e.preventDefault(); if (!e.repeat) scene.current?.press() } }} onKeyUp={e => hold(e) && up()}>{s.shaking ? 'Shaking both' : 'Hold to shake'}</button>
            <button className="text-btn" onClick={() => scene.current?.again()}>Start over</button>
          </div>}
    </section>
  )
}
