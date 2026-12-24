import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Grid, Line, OrbitControls } from '@react-three/drei'
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing'
import * as THREE from 'three'
import { Lane, context, cluster, DEMO, N, HOLD, LOCK } from './sim.js'

const RATE = 1.5 * N            // RK4 steps per second (1.5 forcing periods per second)
const NOISE = 0.01
const SX = 1.05, SY = 1.1, GAP = 4.7, XR = 1.8   // lane x scale, potential scale, lane spacing, drawn x range
const H = 80, DZ = 0.07, LABEL_Y = 2.3                            // trail samples (one per frame) and depth per sample
const AMBER = new THREE.Color('#FF6B2B'), CYAN = new THREE.Color('#22D3EE')

const LANES = [
  { title: 'NO CONTROL', sub: 'Chaos left alone' },
  { title: 'CLASSICAL MATH', sub: 'Optimal local control (LQR)' },
  { ai: { sac: { title: 'AI ONLY', sub: 'PyTorch neural net (RL)' }, hybrid: { title: 'AI + MATH', sub: 'AI steers, math locks' } } },
]

const V = (x, ph, g) => -0.5 * x * x + 0.25 * x ** 4 - g * Math.cos(ph) * x

function Driver({ lanes, paused }) {
  const acc = useRef(0)
  useFrame((_, dt) => {
    if (paused.current) return
    acc.current = Math.min(acc.current + dt * RATE, 32)
    while (acc.current >= 1) { for (const l of lanes) l.step(); acc.current -= 1 }
  }, -1)
  return null
}

function LaneView({ lane, ox, umax, g, ui }) {
  const m = lane.m
  const balls = useRef(), track = useRef(), ribbon = useRef(), ring = useRef(), trails = useRef()
  const hist = useMemo(() => ({ p: new Float32Array(H * m * 2), c: new Float32Array(H * m), head: 0, k: -1 }), [m])
  const NX = 160
  const ribbonGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry(), pos = new Float32Array(NX * 2 * 3), idx = []
    for (let i = 0; i < NX - 1; i++) { const a = 2 * i; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx)
    return geo
  }, [])
  const trailGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m * (H - 1) * 6), 3))
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m * (H - 1) * 6), 3))
    return geo
  }, [m])
  const tmp = useMemo(() => ({ o: new THREE.Object3D(), c: new THREE.Color() }), [])
  const frame = useRef(0)
  const { camera, size } = useThree()
  const anchor = useMemo(() => new THREE.Vector3(), [])

  useFrame(() => {
    const ph = 2 * Math.PI * (lane.k % N) / N
    // track: the tilting double well
    const pts = new Float32Array(NX * 3), rp = ribbonGeo.attributes.position.array
    for (let i = 0; i < NX; i++) {
      const x = -XR + 2 * XR * i / (NX - 1), y = SY * V(x, ph, g)
      pts.set([ox + SX * x, y, 0], 3 * i)
      rp.set([ox + SX * x, y, -0.32, ox + SX * x, y, 0.32], 6 * i)
    }
    track.current.geometry.setPositions(pts)
    ribbonGeo.attributes.position.needsUpdate = true

    // states on the track
    if (lane.k === 0 && hist.k !== 0) { hist.head = 0; hist.full = false }
    const fresh = hist.k !== lane.k
    hist.k = lane.k
    if (fresh) hist.head = (hist.head + 1) % H
    for (let j = 0; j < m; j++) {
      const x = Math.max(-XR, Math.min(XR, lane.x[j])), y = SY * V(x, ph, g)
      const locked = lane.streak[j] >= HOLD, near = lane.err[j] < LOCK
      tmp.o.position.set(ox + SX * x, y + 0.055, 0); tmp.o.scale.setScalar(locked ? 1.7 : 1); tmp.o.updateMatrix()
      balls.current.setMatrixAt(j, tmp.o.matrix)
      const boost = 1.1 + 1.8 * Math.abs(lane.u[j]) / umax
      tmp.c.copy(locked ? CYAN : near ? AMBER.clone().lerp(CYAN, 0.45) : AMBER).multiplyScalar(boost)
      balls.current.setColorAt(j, tmp.c)
      if (fresh) { const b = (hist.head * m + j); hist.p[2 * b] = ox + SX * x; hist.p[2 * b + 1] = y; hist.c[b] = locked ? 1 : 0 }
    }
    balls.current.instanceMatrix.needsUpdate = true
    balls.current.instanceColor.needsUpdate = true

    // timeline ribbons streaming back in -z
    if (fresh) {
      const tp = trailGeo.attributes.position.array, tc = trailGeo.attributes.color.array
      const depth = Math.min(H - 1, lane.k)
      let w = 0
      for (let j = 0; j < m; j++) for (let a = 0; a < H - 1; a++) {
        const b0 = ((hist.head - a + H) % H) * m + j, b1 = ((hist.head - a - 1 + H) % H) * m + j
        const live = a < depth
        const f = live ? 0.5 * (1 - a / (H - 1)) ** 1.6 : 0
        const c = hist.c[b0] ? CYAN : AMBER
        tp[w] = hist.p[2 * b0]; tp[w + 1] = hist.p[2 * b0 + 1]; tp[w + 2] = -a * DZ
        tp[w + 3] = live ? hist.p[2 * b1] : hist.p[2 * b0]; tp[w + 4] = live ? hist.p[2 * b1 + 1] : hist.p[2 * b0 + 1]; tp[w + 5] = -(a + 1) * DZ
        tc[w] = tc[w + 3] = c.r * f; tc[w + 1] = tc[w + 4] = c.g * f; tc[w + 2] = tc[w + 5] = c.b * f
        w += 6
      }
      trailGeo.attributes.position.needsUpdate = true
      trailGeo.attributes.color.needsUpdate = true
    }

    // target ring on P1-C
    const [xs] = lane.ctx.orbit[lane.k % N]
    ring.current.position.set(ox + SX * xs, SY * V(xs, ph, g) + 0.055, 0)

    // readout: project its anchor to the screen and update the number
    const r = ui.current
    if (r.box) {
      anchor.set(ox, LABEL_Y, 0).project(camera)
      r.box.style.transform = `translate(-50%, -100%) translate(${(anchor.x + 1) / 2 * size.width}px, ${(1 - anchor.y) / 2 * size.height}px)`
      if (frame.current++ % 4 === 0) {
        const p = Math.round(lane.locked * 100)
        r.pct.textContent = `${p}%`
        r.bar.style.width = `${p}%`
      }
    }
  })

  return <group>
    <mesh geometry={ribbonGeo}>
      <meshBasicMaterial color="#20304a" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
    <Line ref={track} points={[[0, 0, 0], [1, 0, 0]]} color="#9fb6d8" lineWidth={2.2} transparent opacity={0.9} />
    <lineSegments geometry={trailGeo}>
      <lineBasicMaterial vertexColors transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </lineSegments>
    <instancedMesh ref={balls} args={[null, null, m]}>
      <sphereGeometry args={[0.05, 14, 10]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
    <mesh ref={ring}>
      <torusGeometry args={[0.13, 0.012, 8, 56]} />
      <meshBasicMaterial color={[2.2, 2.2, 2.2]} toneMapped={false} />
    </mesh>
  </group>
}

function Research({ preset, open, onClose }) {
  const b = preset.benchmark, o = preset.orbits.find(o => o.id === 'P1-C')
  const rows = b.results.filter(r => r.u_max === 0.03)
  const mu = o.mu.map(z => (Array.isArray(z) ? z[0] : z.re ?? z)).sort((a, c) => Math.abs(c) - Math.abs(a))
  const cols = [['LQR', 'Classical math (LQR)'], ['SAC_CLEAN', 'AI only (SAC)'], ['SAC_ROBUST', 'AI trained on noise'], ['HYBRID', 'AI + math (hybrid)']]
  const pc = v => `${(100 * v).toFixed(1)}%`
  return <aside className={`research ${open ? 'open' : ''}`} aria-hidden={!open}>
    <button className="close" onClick={onClose}>Close</button>
    <h2>Research data</h2>
    <p className="eq">ẍ + δẋ − x + x³ = γ cos(ωt) + u(t), &nbsp;|u| ≤ 0.03</p>
    <p>δ = 0.3, γ = 0.5, ω = 1.2. The cap is 6% of the drive. Target: the unstable period-1 orbit P1-C, a flip saddle with Floquet multipliers μ₁ = {mu[0].toFixed(4)}, μ₂ = {mu[1].toFixed(4)}. Largest Lyapunov exponent of the free system: {preset.lyapunov['gamma_0.50'].mean.toFixed(4)} per unit time.</p>
    <h3>Benchmark: 1,000 attractor states, 25 periods</h3>
    <p className="note">Capture means staying within 0.05 of the orbit for the final 5 periods. Hybrid switching: e′P̂(φ)e ≤ 0.2² hands over to LQR (R = 0.1), and leaving 0.25 hands back to SAC.</p>
    <table>
      <thead><tr><th>Noise σ</th>{cols.map(([k, n]) => <th key={k}>{n}</th>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.sigma}><td>{r.sigma.toFixed(2)}</td>{cols.map(([k]) => {
        const c = r.controllers[k], best = Math.max(...cols.map(([q]) => r.controllers[q].capture))
        return <td key={k} className={c.capture === best ? 'best' : ''}>{pc(c.capture)}</td>
      })}</tr>)}</tbody>
    </table>
    <h3>Control effort <span className="lc">(∫u² dt over 25 periods, σ = 0)</span></h3>
    <table><tbody><tr>{cols.map(([k, n]) => <td key={k}><span className="k">{n}</span>{rows[0].controllers[k].mean_effort.toFixed(3)}</td>)}</tr></tbody></table>
    <h3>This screen</h3>
    <p className="note">150 states start in a cluster of spread {DEMO.spread} around ({DEMO.center.join(', ')}) on the chaotic attractor. The cluster was picked offline so this 150-state run lands close to the 1,000-state benchmark. A lane counts a state as locked once it has stayed within {LOCK} of the orbit for 2 periods, a shorter hold than the benchmark's 5 periods. The lanes therefore read higher than the table, most of all for a controller that wobbles near the orbit without staying on it: AI only with noise shows about 15 to 20% here against 2.6% in the benchmark. The ranking is the same. Noise ON means σ = {NOISE}. The physics is RK4 with h = T/256, the same integrator as the Python engine, and the policy is the exported PyTorch actor evaluated in JavaScript.</p>
  </aside>
}

export default function App() {
  const [preset, setPreset] = useState(null)
  const [noise, setNoise] = useState(false)
  const [ai, setAi] = useState('hybrid')
  const [open, setOpen] = useState(false)
  const paused = useRef(false)
  const [, force] = useState(0)
  const uis = [useRef({}), useRef({}), useRef({})]

  useEffect(() => { fetch(`${import.meta.env.BASE_URL}preset_default.json`).then(r => r.json()).then(setPreset) }, [])
  const ctx = useMemo(() => preset && context(preset), [preset])
  const lanes = useMemo(() => {
    if (!ctx) return null
    const [x0, v0] = cluster()
    return ['none', 'lqr', 'hybrid'].map(c => new Lane(ctx, c, x0, v0, 0, DEMO.noiseSeed))
  }, [ctx])

  const replay = () => { const [x0, v0] = cluster(); lanes.forEach(l => l.reset(x0, v0, DEMO.noiseSeed)); paused.current = false; force(n => n + 1) }
  useEffect(() => { if (lanes) lanes.forEach(l => { l.sigma = noise ? NOISE : 0 }) }, [noise, lanes])
  useEffect(() => { if (lanes) lanes[2].ctrl = ai }, [ai, lanes])
  useEffect(() => {
    const k = e => {
      if (e.code === 'Space') { e.preventDefault(); paused.current = !paused.current; force(n => n + 1) }
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  return <div className="app">
    <header>
      <div className="brand">CHRONOS</div>
      <div className="tag">150 identical futures · 6% max steering force · Chaos vs. Math vs. AI</div>
      <button className="quiet" onClick={() => setOpen(o => !o)}>Research Data</button>
    </header>
    {lanes && <Canvas dpr={[1, 2]} camera={{ position: [0.9, 2.7, 10.6], fov: 44 }} gl={{ antialias: true }}>
      <color attach="background" args={['#070A10']} />
      <fog attach="fog" args={['#070A10', 14, 30]} />
      <Driver lanes={lanes} paused={paused} />
      {lanes.map((l, i) => <LaneView key={i} lane={l} ox={(i - 1) * GAP} umax={ctx.umax} g={ctx.prm.g} ui={uis[i]} />)}
      <Grid position={[0, -1.15, -3]} args={[60, 60]} cellSize={0.5} cellThickness={0.6} cellColor="#111827"
        sectionSize={2.5} sectionThickness={1} sectionColor="#1c2638" fadeDistance={30} fadeStrength={1.4} infiniteGrid />
      <OrbitControls target={[0, 0.7, -1.6]} enableDamping dampingFactor={0.06} enablePan={false}
        minDistance={7} maxDistance={20} minPolarAngle={0.6} maxPolarAngle={1.5} minAzimuthAngle={-0.9} maxAzimuthAngle={0.9} />
      <EffectComposer multisampling={4}>
        <Bloom mipmapBlur intensity={0.85} luminanceThreshold={0.55} luminanceSmoothing={0.2} />
        <Vignette offset={0.3} darkness={0.55} />
      </EffectComposer>
    </Canvas>}
    {lanes && LANES.map((L, i) => { const label = L.ai ? L.ai[ai] : L, u = uis[i].current
      return <div key={i} className="readout" ref={e => { u.box = e }}>
        <div className="title">{label.title}</div>
        <div className="sub">{label.sub}</div>
        <div className="pct" ref={e => { u.pct = e }}>0%</div>
        <div className="unit">LOCKED ON TARGET</div>
        <div className="bar"><i ref={e => { u.bar = e }} /></div>
      </div>
    })}
    <nav className="pill">
      <button onClick={replay}>REPLAY</button>
      <span className="sep" />
      <span className="lbl">NOISE</span>
      <div className="seg">
        <button className={!noise ? 'on' : ''} onClick={() => setNoise(false)}>OFF</button>
        <button className={noise ? 'on' : ''} onClick={() => setNoise(true)}>ON</button>
      </div>
      <span className="sep" />
      <div className="seg">
        <button className={ai === 'sac' ? 'on' : ''} onClick={() => setAi('sac')}>AI ONLY</button>
        <button className={ai === 'hybrid' ? 'on' : ''} onClick={() => setAi('hybrid')}>AI + MATH</button>
      </div>
    </nav>
    {paused.current && <div className="paused">PAUSED · SPACE TO RESUME</div>}
    {preset && <Research preset={preset} open={open} onClose={() => setOpen(false)} />}
  </div>
}
