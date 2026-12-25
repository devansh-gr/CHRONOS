import { useEffect, useMemo, useRef, useState } from 'react'
import { useScene } from '../ui.jsx'
import useWidth from './useWidth.js'
import S from './survival.json'
import { makeRuns, COUNT, BEFORE, TOTAL } from './run.js'

const MAPS = [{ id: 'sac', name: 'AI alone' }, { id: 'lqr', name: 'Math alone' }, { id: 'hybrid', name: 'AI + math' }]
const { noise: NOISE, beats: BEATS } = S, NI = NOISE.length, NB = BEATS.length, OURS = { i: NOISE.indexOf(0.01), j: BEATS.indexOf(12) }
const share = (id, { i, j }) => S.maps[id].low[i][j]
const held = id => S.maps[id].low.flat().filter(v => v >= 0.5).length
// Never round a lost strip away: 100% and 0% only when they are true to a tenth of a percent.
const pct = v => v >= 0.9995 ? '100%' : v > 0.99 ? '99%' : v < 0.0005 ? '0%' : v < 0.01 ? 'under 1%' : `${Math.round(100 * v)}%`
// Red (lost) to paper (half) to blue (held).
const RAMP = [[0, [217, 58, 43]], [0.25, [240, 160, 146]], [0.5, [247, 249, 249]], [0.75, [139, 161, 214]], [1, [22, 55, 158]]]
const colour = v => { const k = Math.min(3, Math.floor(v * 4)), t = v * 4 - k; return `rgb(${RAMP[k][1].map((c, n) => Math.round(c + (RAMP[k + 1][1][n] - c) * t))})` }

const same = (a, b) => a && b && a.i === b.i && a.j === b.j
const say = c => `Noise ${NOISE[c.i].toFixed(3)} for ${BEATS[c.j]} ${BEATS[c.j] > 1 ? 'beats' : 'beat'}`

// A word on the map, on ink so it reads over every colour. x is its right edge, y its middle.
const Word = ({ x, y, w, children }) => <g><rect x={x - w} y={y - 10} width={w} height="20" fill="var(--ink)" /><text x={x - w / 2} y={y + 5} textAnchor="middle" className="proof-t proof-on">{children}</text></g>

function Map({ m, pick, hover, onPick, onHover, live, error, canvas }) {
  const [box, w] = useWidth(432), L = 46, T = 26, small = window.innerWidth < 760, ch = small ? 22 : 21, cw = (w - L) / NB, H = T + ch * NI
  const X = j => L + j * cw, Y = i => H - (i + 1) * ch
  const find = e => { const r = e.currentTarget.getBoundingClientRect(), x = Math.floor((e.clientX - r.left - L) / cw), y = Math.floor((H - e.clientY + r.top) / ch); return x >= 0 && x < NB && y >= 0 && y < NI ? { i: y, j: x } : null }
  const key = e => {
    const d = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Enter: [0, 0], ' ': [0, 0] }[e.key]
    if (!d) return
    e.preventDefault(); onHover(null); onPick({ i: Math.max(0, Math.min(NI - 1, pick.i + d[0])), j: Math.max(0, Math.min(NB - 1, pick.j + d[1])) }, d[0] || d[1] ? 350 : 0)
  }
  // Where half the strips are lost, drawn along the cell edges.
  const row = S.maps[m.id].low.map(r => { const n = r.findIndex(v => v < 0.5); return n < 0 ? NB : n })
  const half = row.map((n, i) => (n > 0 && n < NB ? `M${X(n)},${Y(i - 1)}V${Y(i)}` : '') + (i < NI - 1 && row[i + 1] !== n ? `M${X(n)},${Y(i)}H${X(row[i + 1])}` : '')).join('')
  const field = useMemo(() => S.maps[m.id].low.map((r, i) => r.map((v, j) => <rect key={`${i} ${j}`} x={X(j)} y={Y(i)} width={cw - 1} height={ch - 1} fill={colour(v)} />)), [w, small])
  const v = share(m.id, pick), under = [pick, hover].some(c => c && c.i === OURS.i && c.j < OURS.j && c.j >= OURS.j - Math.ceil(90 / cw))   // keep the label clear of the marked squares
  const ring = (c, cls, a, b) => <g className={cls}>{[['var(--paper)', a], ['var(--ink)', b]].map(([s, n]) => <rect key={s} x={X(c.j) - 1.5} y={Y(c.i) - 1.5} width={cw + 2} height={ch + 2} fill="none" stroke={s} strokeWidth={n} />)}</g>
  const hid = i => pick.i === i && pick.j >= NB - Math.ceil(60 / cw)   // no word behind the chosen square
  const at = n => `${100 * n / TOTAL}%`
  return <div className="proof-map" ref={box}>
    <h3>{m.name}<b>{pct(v).replace('under ', '<')}</b></h3>
    <svg width={w} height={H + 46} role="application" tabIndex={0} aria-roledescription="map" onKeyDown={key}
      aria-label={`${m.name}. ${say(pick)}: ${pct(v)} still on target. Arrow keys choose a shake and run it. Enter runs it again.`}
      onClick={e => { const c = find(e); if (c) onPick(c, 0) }} onPointerMove={e => e.pointerType === 'mouse' && onHover(find(e))} onPointerLeave={() => onHover(null)}>
      <text x="0" y="14" className="proof-t proof-soft">Noise</text>
      <rect className="proof-field" x={L} y={T} width={w - L} height={H - T} fill="transparent" />
      <g className="proof-field">{field}</g>
      <path d={half} strokeLinecap="square" fill="none" stroke="var(--ink)" strokeWidth="2.5" transform="translate(-0.5 -0.5)" />
      {!hid(NI - 2) && <Word x={w - 5} y={Y(NI - 2) + ch / 2 - 0.5} w={54}>let go</Word>}
      {!hid(0) && <Word x={w - 5} y={Y(0) + ch / 2 - 0.5} w={46}>held</Word>}
      <circle cx={X(OURS.j) + cw / 2 - 0.5} cy={Y(OURS.i) + ch / 2 - 0.5} r={small ? 4 : 5} fill="var(--paper)" />
      <Word x={under ? w - 5 : X(OURS.j) - 7} y={Y(OURS.i - under) + ch / 2 - 0.5} w={82}>our shake</Word>
      {ring(pick, 'proof-pick', 6, 3)}
      {hover && !same(hover, pick) && ring(hover, 'proof-hover', 5, 1.5)}
      {[0.01, 0.02, 0.03].map(n => <text key={n} x="0" y={Y(NOISE.indexOf(n)) + ch / 2 + 5} className="proof-t">{n}</text>)}
      {[1, 4, 8, 12].map(b => <text key={b} x={X(b - 1) + cw / 2} y={H + 19} textAnchor="middle" className="proof-t">{b}</text>)}
      <text x={L} y={H + 40} className="proof-t proof-soft">Beats of shaking</text>
    </svg>
    {!error && <div className="proof-live" role="img" aria-label={`${COUNT} fresh strips under this shake. ${live?.done ? `Lowest share on target ${Math.round(100 * live.low)}%, ${Math.round(100 * live.now)}% at the end.` : 'Running.'}`}>
      <p className="proof-soft">Distance from target</p>
      <div className="proof-bar"><i style={{ left: at(BEFORE), width: at(BEATS[pick.j]) }} /><span style={{ left: at(BEFORE + BEATS[pick.j]) }}>{w < 270 ? `${BEATS[pick.j]} beats` : `${BEATS[pick.j]}-beat shake`}</span></div>
      <div className="proof-plot"><canvas ref={canvas} /><span>limit</span></div>
      <p>{COUNT} fresh strips: <b>{live ? Math.round(100 * live.now) : 100}%</b> now, {live ? Math.round(100 * live.low) : 100}% at lowest</p>
    </div>}
    <p className="proof-count">Of all {NI * NB} shakes, half or more held in {held(m.id)}.</p>
  </div>
}

export default function Survival({ preset }) {
  const [pick, setPick] = useState({ ...OURS, id: 'sac', n: 0, wait: 0 }), [hover, setHover] = useState(null), [live, setLive] = useState([])
  const maps = useRef(), canvas = useRef(), canvases = useRef([]), runs = useRef(), now = useRef(pick); now.current = pick
  const args = p => [NOISE[p.i], BEATS[p.j]]
  // The live runs begin with our own shake when they come into view.
  const error = useScene(maps, canvas, ({ still }) => (runs.current = makeRuns(preset, { ids: MAPS.map(m => m.id), canvases: canvases.current, pick: () => args(now.current), still, onState: setLive })), [preset])
  useEffect(() => {
    if (!pick.n) return
    const t = setTimeout(() => runs.current?.start(...args(pick)), pick.wait)
    return () => clearTimeout(t)
  }, [pick])
  const left = pick.id === 'lqr' ? 'lqr' : 'sac', values = c => MAPS.map(m => `${m.name.replace('Math', 'math')} ${pct(share(m.id, c))}`).join(', ')
  const top = () => window.dispatchEvent(new CustomEvent('shake-with', { detail: { noise: NOISE[pick.i], beats: BEATS[pick.j], left } }))
  return <div className="proof-survival">
    <div className="proof-ask">
      <h2>Did we pick a shake that suits us?</h2>
      <p>We shook settled strips in {NI * NB} ways. At noise 0.002 all three hold. At 0.03 all three let go within a few beats. In between, AI alone always keeps the fewest.</p>
    </div>
    <figure>
      <div className="proof-top">
        <p className="proof-press">{hover ? `${say(hover)}: ${values(hover)}.` : 'Press any square to run that shake.'}</p>
        <div className="proof-scale" aria-hidden="true"><span>Strips still on target</span><span>0%</span><i /><span>100%</span></div>
      </div>
      <div className="proof-maps" ref={maps}>{MAPS.map((m, k) => <Map key={m.id} m={m} pick={pick} hover={hover} live={live[k]} error={error} canvas={c => { canvases.current[k] = c; if (!k) canvas.current = c }}
        onPick={(c, wait) => setPick(p => ({ ...c, id: m.id, n: p.n + 1, wait }))} onHover={c => setHover(h => same(h, c) ? h : c)} />)}</div>
      <p className="sr" aria-live="polite">{say(pick)}: {values(pick)}.</p>
      <div className="proof-run">
        <p>{say(pick)}</p>
        <button className="text-btn" onClick={top}>Run it at the top with 65,536 strips a side</button>
        <p className="proof-soft">{left === 'lqr' ? 'Math alone' : 'AI alone'} beside AI + math</p>
      </div>
      <p className="proof-fair">The gap between the last two maps is tuning. Give math alone the same stiffer settings that AI + math uses near the target, and the two maps match to within 0.2 points. Once strips have settled, the math does all the holding.</p>
    </figure>
    <details className="proof-more"><summary>How we measured, and the numbers</summary>
      <p>Every square is {S.settings.strips.toLocaleString('en-US')} strips, each with its own random kicks. No two squares in a map share kicks, and the three maps get the same ones. We show the lowest share on target for 5 beats, from the moment the shake stops until {S.settings.after_beats} beats later, because a short shake can knock a strip loose that only leaves afterwards. A second program checked 27 of these squares, and none differed by more than 1.3 points. Here math alone keeps one setting, the one in the demo. In the test above it was tuned again for each noise level.</p>
      <p>The live runs are new strips each time, so they differ a little from the maps. A strip is blue once it has been under the limit, 0.05, for 5 beats in a row. The view is cut off at five times the limit.</p>
      <div className="proof-scroll"><table><caption>Lowest share still on target, in percent, by noise and beats</caption>
        <thead><tr><th rowSpan="2">Noise</th>{MAPS.map(m => <th key={m.id} colSpan="4">{m.name}</th>)}</tr><tr>{MAPS.map(m => [1, 3, 7, 12].map(b => <th key={m.id + b}>{b}</th>))}</tr></thead>
        <tbody>{NOISE.map((n, i) => <tr key={n}><th>{n.toFixed(3)}</th>{MAPS.map(m => [1, 3, 7, 12].map(b => <td key={m.id + b}>{(100 * share(m.id, { i, j: b - 1 })).toFixed(1)}</td>))}</tr>)}</tbody></table></div>
    </details>
  </div>
}
