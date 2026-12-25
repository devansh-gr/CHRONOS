import { useMemo, useState } from 'react'
import useWidth from './useWidth.js'
import S from './survival.json'

const MAPS = [{ id: 'sac', name: 'AI alone' }, { id: 'lqr', name: 'Math alone' }, { id: 'hybrid', name: 'AI + math' }]
const { noise: NOISE, beats: BEATS } = S, NI = NOISE.length, NB = BEATS.length, OURS = { i: NOISE.indexOf(0.01), j: BEATS.indexOf(7) }
const share = (id, { i, j }) => S.maps[id].low[i][j]
const held = id => S.maps[id].low.flat().filter(v => v >= 0.5).length
// Never round a lost strip away: 100% and 0% only when they are true to a tenth of a percent.
const pct = v => v >= 0.9995 ? '100%' : v > 0.99 ? '99%' : v < 0.0005 ? '0%' : v < 0.01 ? 'under 1%' : `${Math.round(100 * v)}%`
// Red (lost) to paper (half) to blue (held).
const RAMP = [[0, [217, 58, 43]], [0.25, [240, 160, 146]], [0.5, [247, 249, 249]], [0.75, [139, 161, 214]], [1, [22, 55, 158]]]
const colour = v => { const k = Math.min(3, Math.floor(v * 4)), t = v * 4 - k; return `rgb(${RAMP[k][1].map((c, n) => Math.round(c + (RAMP[k + 1][1][n] - c) * t))})` }

function Map({ m, cell, onPick, onHover }) {
  const [box, w] = useWidth(432), L = 46, small = window.innerWidth < 760, ch = small ? 18 : 21, cw = (w - L) / NB, H = ch * NI
  const X = j => L + j * cw, Y = i => H - (i + 1) * ch
  const find = e => { const r = e.currentTarget.getBoundingClientRect(), clamp = (v, n) => Math.max(0, Math.min(n - 1, v)); return { i: clamp(NI - 1 - Math.floor((e.clientY - r.top) / ch), NI), j: clamp(Math.floor((e.clientX - r.left - L) / cw), NB) } }
  const key = e => {
    const d = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]
    if (!d) return
    e.preventDefault(); onHover(null); onPick({ i: Math.max(0, Math.min(NI - 1, cell.i + d[0])), j: Math.max(0, Math.min(NB - 1, cell.j + d[1])) })
  }
  // Where half the strips are lost, drawn along the cell edges.
  const row = S.maps[m.id].low.map(r => { const n = r.findIndex(v => v < 0.5); return n < 0 ? NB : n })
  const half = row.map((n, i) => (n > 0 && n < NB ? `M${X(n)},${Y(i - 1)}V${Y(i)}` : '') + (i < NI - 1 && row[i + 1] !== n ? `M${X(n)},${Y(i)}H${X(row[i + 1])}` : '')).join('')
  const field = useMemo(() => S.maps[m.id].low.map((r, i) => r.map((v, j) => <rect key={`${i} ${j}`} x={X(j)} y={Y(i)} width={cw - 1} height={ch - 1} fill={colour(v)} />)), [w, small])
  const v = share(m.id, cell), flip = cell.i === OURS.i && cell.j > OURS.j   // keep the label clear of the chosen square
  return <div className="proof-map" ref={box}>
    <h3>{m.name}<b>{pct(v)}</b></h3>
    <svg width={w} height={H + 30} role="application" tabIndex={0} aria-roledescription="map" onKeyDown={key}
      aria-label={`${m.name}. Noise ${NOISE[cell.i].toFixed(3)} for ${BEATS[cell.j]} beats: ${pct(v)} still on target. Arrow keys choose another shake.`}
      onClick={e => onPick(find(e))} onPointerMove={e => e.pointerType === 'mouse' && onHover(find(e))} onPointerLeave={() => onHover(null)}>
      {field}
      <path d={half} strokeLinecap="square" fill="none" stroke="var(--ink)" strokeWidth="2.5" transform="translate(-0.5 -0.5)" />
      <text x={w - 9} y={Y(NI - 2) + ch / 2 + 5} textAnchor="end" className="proof-t proof-on">let go</text>
      <text x={w - 9} y={Y(0) + ch / 2 + 5} textAnchor="end" className="proof-t proof-on">held</text>
      <circle cx={X(OURS.j) + cw / 2 - 0.5} cy={Y(OURS.i) + ch / 2 - 0.5} r={small ? 4 : 5} fill="var(--paper)" />
      <text x={flip ? X(OURS.j) - 6 : X(OURS.j + 1) + 6} textAnchor={flip ? 'end' : 'start'} y={Y(OURS.i) + ch / 2 + 5} className="proof-t proof-on">our shake</text>
      <rect x={X(cell.j) - 1.5} y={Y(cell.i) - 1.5} width={cw + 2} height={ch + 2} fill="none" stroke="var(--paper)" strokeWidth="5" />
      <rect x={X(cell.j) - 1.5} y={Y(cell.i) - 1.5} width={cw + 2} height={ch + 2} fill="none" stroke="var(--ink)" strokeWidth="2.5" />
      {[0.01, 0.02, 0.03].map(n => <text key={n} x="0" y={Y(NOISE.indexOf(n)) + ch / 2 + 5} className="proof-t">{n}</text>)}
      <text x="0" y={H - 6} className="proof-t">noise</text>
      {[1, 4, 7].map(b => <text key={b} x={X(b - 1) + cw / 2} y={H + 21} textAnchor="middle" className="proof-t">{b}</text>)}
      <text x={w} y={H + 21} textAnchor="end" className="proof-t">{NB} beats</text>
    </svg>
    <p className="proof-count">Half or more held in {held(m.id)} of {NI * NB} shakes.</p>
  </div>
}

export default function Survival() {
  const [pick, setPick] = useState({ ...OURS, id: 'sac' }), [hover, setHover] = useState(null)
  const cell = hover || pick, left = pick.id === 'lqr' ? 'lqr' : 'sac'
  const run = () => window.dispatchEvent(new CustomEvent('shake-with', { detail: { noise: NOISE[pick.i], beats: BEATS[pick.j], left } }))
  return <div className="proof-survival">
    <div className="proof-ask">
      <h2>Did we pick a shake that suits us?</h2>
      <p>Judge for yourself. We shook settled strips in {NI * NB} ways, from gentle to violent. At noise 0.002 all three hold. At 0.03 all three let go within a few beats. In between, AI alone always keeps the fewest.</p>
    </div>
    <figure>
      <div className="proof-scale" aria-hidden="true"><span>Strips still on target</span><span>0%</span><i /><span>100%</span></div>
      <div className="proof-maps">{MAPS.map(m => <Map key={m.id} m={m} cell={cell} onPick={c => setPick({ ...c, id: m.id })} onHover={setHover} />)}</div>
      <div className="proof-run">
        <p aria-live="polite">Noise {NOISE[cell.i].toFixed(3)} for {BEATS[cell.j]} {BEATS[cell.j] > 1 ? 'beats' : 'beat'}</p>
        <button className="solid" onClick={run}>Run this shake at the top</button>
        <p className="proof-soft">{left === 'lqr' ? 'Math alone' : 'AI alone'} beside AI + math</p>
      </div>
    <p className="proof-fair">The gap between the last two maps is tuning. Give math alone the same stiffer settings that AI + math uses near the target, and the two maps match to within 0.2 points. Once strips have settled, the math does all the holding.</p>
    </figure>
    <details className="proof-more"><summary>How we measured, and the numbers</summary>
      <p>Every square is {S.settings.strips.toLocaleString('en-US')} strips, each with its own random kicks. No two squares in a map share kicks, and the three maps get the same ones. We show the lowest share on target for 5 beats, from the moment the shake stops until {S.settings.after_beats} beats later, because a short shake can knock a strip loose that only leaves afterwards. A second program checked 24 of these squares, and none differed by more than 1.3 points. Here math alone keeps one setting, the one in the demo. In the test above it was tuned again for each noise level.</p>
      <div className="proof-scroll"><table><caption>Lowest share still on target, in percent, by noise and beats</caption>
        <thead><tr><th rowSpan="2">Noise</th>{MAPS.map(m => <th key={m.id} colSpan="4">{m.name}</th>)}</tr><tr>{MAPS.map(m => [1, 3, 7, 12].map(b => <th key={m.id + b}>{b}</th>))}</tr></thead>
        <tbody>{NOISE.map((n, i) => <tr key={n}><th>{n.toFixed(3)}</th>{MAPS.map(m => [1, 3, 7, 12].map(b => <td key={m.id + b}>{(100 * share(m.id, { i, j: b - 1 })).toFixed(1)}</td>))}</tr>)}</tbody></table></div>
    </details>
  </div>
}
