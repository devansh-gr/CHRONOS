import { useEffect, useMemo, useRef, useState } from 'react'
import { useScene } from '../ui.jsx'
import { context } from '../../sim.js'
import { makeScene, plot, GAP, PARTED } from './scene.js'
import './plate.css'

const DARK = true                                      // pale ink on a dark ground, or false for dark ink on the page's own ground

const S = 36, L = 84, TOP = 8                          // small machine: pixels per unit of position, strip length, clamp height
const bend = x => 'M' + Array.from({ length: 13 }, (_, i) => { const s = i / 12; return `${(x * S * (3 * s * s - s ** 3) / 2).toFixed(2)} ${(TOP + L * s).toFixed(2)}` }).join('L')

export default function Plate({ preset }) {
  const root = useRef(), canvas = useRef(), over = useRef(), rig = useRef(), scene = useRef()
  const [box, setBox] = useState(null), [run, setRun] = useState(null), [bare, setBare] = useState(false)
  const ctx = useMemo(() => context(preset), [preset])

  useEffect(() => {
    const ro = new ResizeObserver(() => setBox({ w: over.current.clientWidth, h: over.current.clientHeight })); ro.observe(over.current)
    return () => ro.disconnect()
  }, [])

  const machine = now => {
    const [a, b, tip, mark, arrow, speed, head] = ['a', 'b', 'tip', 'mark', 'arrow', 'speed', 'head'].map(k => rig.current.querySelector('.plate-' + k)), two = now.length > 1, X = now[0][0] * S, V = now[0][1] * S
    for (const p of a.children) p.setAttribute('d', bend(now[0][0]))
    if (two) for (const p of b.children) p.setAttribute('d', bend(now[1][0]))
    tip.setAttribute('d', now.map(([x]) => `M${x * S} ${TOP + L}V138`).join('')); mark.setAttribute('d', now.map(([x]) => `M${x * S} 138l-5 -9h10z`).join(''))
    b.style.display = two ? '' : 'none'; arrow.style.display = two ? 'none' : ''; if (two) return
    speed.setAttribute('d', `M${X} ${TOP + L}h${V}`); head.setAttribute('d', Math.abs(V) < 3 ? '' : `M${X + V + Math.sign(V) * 6} ${TOP + L}l${-Math.sign(V) * 9} -5v10z`)
  }
  const error = useScene(root, over, ({ still }) => {
    const css = getComputedStyle(root.current), c = k => css.getPropertyValue('--' + k).trim()
    return scene.current = makeScene({ canvas: canvas.current, over: over.current, preset, ctx, still, machine, tell: setRun, noInk: () => setBare(true), colours: { bg: c('bg'), fg: c('fg'), ink: c('ink'), paper: c('paper') }, dark: DARK })
  })
  const press = e => { const r = over.current.getBoundingClientRect(); scene.current?.release(...scene.current.where(e.clientX - r.left, e.clientY - r.top)) }
  const P = box && plot(box.w, box.h), small = box && box.w < 700
  const loop = P && 'M' + ctx.orbit.map(([x, v]) => `${P.x(x).toFixed(1)} ${P.y(v).toFixed(1)}`).join('L') + 'Z'

  return <section ref={root} className={DARK ? 'sec plate-dark' : 'sec'} id="plate">
    <div className="plate-top">
      <div>
        <h2>The shape of chaos</h2>
        <p>With no pushes, a strip keeps to this shape and never repeats. The blue loop is the target: no strip stays on it by itself.</p>
      </div>
      <div className="plate-key">
        <svg ref={rig} viewBox="-70 0 140 166" aria-hidden="true">
          <path className="plate-scale" d="M-66 138H66M-36 138v6M0 138v6M36 138v6" />
          <rect x="-43" y="108" width="14" height="14" /><rect x="29" y="108" width="14" height="14" />
          <path className="plate-tip" /><path className="plate-mark" />
          <g className="plate-arrow"><path className="plate-speed" /><path className="plate-head" /></g>
          <g className="plate-b"><path /><path /></g><g className="plate-a"><path /><path /></g>
          <path className="plate-clamp" d="M-20 6H20" />
          <text x="0" y="163" textAnchor="middle">position</text>
        </svg>
        <div>
          {run ? <p><b>{run.parted ? `Parted after ${run.beats} beats` : `Beat ${run.beats}`}</b> The two strips started {GAP} apart. Parted means {PARTED} apart on this picture.</p>
            : <p>One point is one strip at one moment: where it is, and how fast it moves (the arrow).</p>}
          {!error && <><button className="text-btn" onClick={() => scene.current?.release()}>Release two strips</button> <span className="plate-or">or press the picture</span></>}
        </div>
      </div>
    </div>
    <div className="plate-pic" onClick={press} role="img" aria-label="Position against speed for 65,536 simulated strips with no pushes. They fill one folded, two-lobed shape. The target is a single closed loop inside its right half.">
      <canvas ref={canvas} style={bare ? { display: 'none' } : undefined} />
      {P && <svg width={P.w} height={P.h} aria-hidden="true">
        <path className="plate-axis" d={`M${P.l} ${P.bottom}H${P.right}M${P.l} ${P.t}V${P.bottom}` + [-1, 0, 1].map(q => `M${P.x(q)} ${P.bottom}v7M${P.l} ${P.y(q)}h-7`).join('')} />
        {[-1, 0, 1].map(q => <g key={q}>
          <text x={P.x(q)} y={P.bottom + 25} textAnchor="middle">{String(q).replace('-', '−')}{q ? box.w < 1000 ? ', by a magnet' : `, by the ${q < 0 ? 'left' : 'right'} magnet` : ''}</text>
          <text x={P.l - 12} y={P.y(q) + 5} textAnchor="end">{String(q).replace('-', '−')}</text>
        </g>)}
        <text x={small ? P.x(0) : P.right} y={P.bottom + (small ? 46 : 25)} textAnchor={small ? 'middle' : 'end'}>position</text>
        <text x={P.l + 10} y={P.t + 14}>speed: up means moving right</text>
        <path className="plate-loop-edge" d={loop} /><path className="plate-loop" d={loop} />
      </svg>}
      <canvas ref={over} />
      {P && <svg width={P.w} height={P.h} aria-hidden="true"><text className="plate-target" x={P.label[0]} y={P.label[1]}>target</text></svg>}
    </div>
    {error && <p className="plate-note">The strips could not be drawn in this browser.</p>}
    {bare && !error && <p className="plate-note">The shaded picture needs WebGL2, which is not available here. The strips and the target still work.</p>}
    {!bare && <p className="plate-note">{DARK ? 'Paler' : 'Darker'} means strips spend more time there (log scale). It shows every moment of the beat, not one instant per beat, for 65,536 simulated strips.</p>}
    <span className="sr" aria-live="polite">{run?.parted ? `Parted after ${run.beats} beats` : ''}</span>
  </section>
}
