import { useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, Html } from '@react-three/drei'
import { EffectComposer, Bloom, Vignette, Noise } from '@react-three/postprocessing'
import * as THREE from 'three'
import { CAP } from '../sim/useChronos.js'
import { COLORS, GREEN, RED, GOLD } from '../theme.js'

const S = 1.7      // phase-space scale (x, xdot -> scene units)
const DZ = 0.11    // scene units per unit of simulation time
const WINDOW = 32  // forcing periods of history drawn

const col = c => new THREE.Color(c)
const BASE = COLORS.map(col)
const GREEN_C = col(GREEN)
const RED_C = col(RED)

function Thread({ store, b, selected, locked }) {
  const ref = useRef()
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CAP * 3), 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(CAP * 3), 3).setUsage(THREE.DynamicDrawUsage))
    return g
  }, [])
  const tmp = useMemo(() => new THREE.Color(), [])
  useFrame(() => {
    const s = store.current
    if (!s) return
    const pos = geo.attributes.position.array, cl = geo.attributes.color.array
    const span = WINDOW * s.n
    const sel = selected.current
    const dim = sel < 0 || sel === b ? 1 : 0.18
    const ghost = b < 0
    tmp.copy(ghost ? RED_C : BASE[b])
    if (!ghost && locked.current[b]) tmp.lerp(GREEN_C, 0.65)
    let c = 0
    const start = (s.head - s.count + CAP) % CAP
    for (let q = 0; q < s.count; q++) {
      const j = (start + q) % CAP, k = s.ks[j]
      if (k > s.kView) break
      const age = s.kView - k
      if (age > span) continue
      const x = ghost ? s.gx[j] : s.xs[b * CAP + j]
      if (Number.isNaN(x)) { if (c) break; continue }
      const v = ghost ? s.gv[j] : s.vs[b * CAP + j]
      pos[c * 3] = x * S; pos[c * 3 + 1] = v * S; pos[c * 3 + 2] = -age * s.h * DZ
      const fade = Math.pow(1 - age / span, 1.6) * dim * (ghost ? 0.55 : 1) * (b === 0 ? 1.25 : 1)
      cl[c * 3] = tmp.r * fade; cl[c * 3 + 1] = tmp.g * fade; cl[c * 3 + 2] = tmp.b * fade
      c++
    }
    geo.setDrawRange(0, c)
    geo.attributes.position.needsUpdate = true
    geo.attributes.color.needsUpdate = true
    if (ref.current) ref.current.visible = c > 1
  })
  return (
    <line ref={ref} geometry={geo} frustumCulled={false}>
      <lineBasicMaterial vertexColors transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </line>
  )
}

function Heads({ store, nb, selected, onSelect, locked }) {
  const refs = useRef([])
  useFrame(() => {
    const s = store.current
    if (!s || !s.count) return
    // newest sample at or before the view time
    let j = (s.head - 1 + CAP) % CAP
    for (let q = 0; q < s.count && s.ks[j] > s.kView; q++) j = (j - 1 + CAP) % CAP
    for (let b = 0; b < nb; b++) {
      const m = refs.current[b]
      if (!m) continue
      m.position.set(s.xs[b * CAP + j] * S, s.vs[b * CAP + j] * S, 0)
      const sel = selected.current
      m.scale.setScalar((b === 0 ? 1.4 : 1) * (sel === b ? 1.7 : 1))
      m.material.color.copy(locked.current[b] ? GREEN_C : BASE[b]).multiplyScalar(sel < 0 || sel === b ? 2.2 : 0.5)
    }
  })
  return Array.from({ length: nb }, (_, b) => (
    <mesh key={b} ref={el => (refs.current[b] = el)}
      onClick={e => { e.stopPropagation(); onSelect(selected.current === b ? -1 : b) }}
      onPointerOver={() => (document.body.style.cursor = 'pointer')}
      onPointerOut={() => (document.body.style.cursor = '')}>
      <sphereGeometry args={[0.055, 20, 20]} />
      <meshBasicMaterial toneMapped={false} />
    </mesh>
  ))
}

function SacredTimeline({ store, orbit }) {
  const ref = useRef()
  const geo = useMemo(() => {
    const n = orbit.length, h = store.current.h, pts = []
    for (let j = 0; j <= (WINDOW + 1) * n; j += 4) {
      const [x, v] = orbit[j % n]
      pts.push(new THREE.Vector3(x * S, v * S, -j * h * DZ))
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length, 0.018, 6, false)
  }, [orbit, store])
  useFrame(() => {
    const s = store.current
    if (s && ref.current) ref.current.position.z = (s.kView % s.n) * s.h * DZ
  })
  return (
    <mesh ref={ref} geometry={geo}>
      <meshBasicMaterial color={GOLD} transparent opacity={0.5} toneMapped={false} depthWrite={false} />
    </mesh>
  )
}

function Loom({ store, cloud }) {
  const strobe = useRef()
  const cloudGeo = useMemo(() => {
    const a = new Float32Array(cloud.length * 3)
    cloud.forEach(([x, v], i) => { a[i * 3] = x * S; a[i * 3 + 1] = v * S })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(a, 3))
    return g
  }, [cloud])
  const strobeGeo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(1500 * 3), 3).setUsage(THREE.DynamicDrawUsage))
    return g
  }, [])
  useFrame(() => {
    const s = store.current
    if (!s) return
    const a = strobeGeo.attributes.position.array, n = Math.min(s.strobeN, 1500)
    for (let i = 0; i < n; i++) { a[i * 3] = s.strobe[i * 2] * S; a[i * 3 + 1] = s.strobe[i * 2 + 1] * S; a[i * 3 + 2] = 0.001 }
    strobeGeo.setDrawRange(0, n)
    strobeGeo.attributes.position.needsUpdate = true
  })
  const ticks = useMemo(() => {
    const a = []
    for (let i = 0; i < 72; i++) {
      const t = (i / 72) * Math.PI * 2, r0 = i % 6 ? 3.55 : 3.4, r1 = 3.7
      a.push(Math.cos(t) * r0, Math.sin(t) * r0, 0, Math.cos(t) * r1, Math.sin(t) * r1, 0)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(a), 3))
    return g
  }, [])
  return (
    <group>
      <mesh><ringGeometry args={[3.7, 3.72, 128]} /><meshBasicMaterial color="#8a6a3c" transparent opacity={0.6} toneMapped={false} side={THREE.DoubleSide} /></mesh>
      <lineSegments geometry={ticks}><lineBasicMaterial color="#6b5434" transparent opacity={0.7} /></lineSegments>
      <lineSegments>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[new Float32Array([-3.7, 0, 0, 3.7, 0, 0, 0, -3.7, 0, 0, 3.7, 0]), 3]} /></bufferGeometry>
        <lineBasicMaterial color="#3d3226" />
      </lineSegments>
      <points geometry={cloudGeo}><pointsMaterial size={0.018} color="#7d6a4f" transparent opacity={0.45} sizeAttenuation /></points>
      <points ref={strobe} geometry={strobeGeo}><pointsMaterial size={0.035} color={GOLD} toneMapped={false} sizeAttenuation /></points>
      <Html position={[3.85, 0, 0]} className="axis">x</Html>
      <Html position={[0, 3.85, 0]} className="axis">ẋ</Html>
      <Html position={[-3.6, -3.6, 0]} className="axis">NOW · POINCARE PLANE</Html>
    </group>
  )
}

function Gates({ store }) {
  const refs = useRef([])
  const N_G = 7, EVERY = 5
  useFrame(() => {
    const s = store.current
    if (!s) return
    const per = s.n * EVERY, base = Math.floor(s.kView / per) * per
    for (let g = 0; g < N_G; g++) {
      const m = refs.current[g]
      if (!m) continue
      const z = (base - g * per - s.kView) * s.h * DZ
      m.position.z = z
      m.material.opacity = 0.22 * (1 + z / (WINDOW * s.n * s.h * DZ))
    }
  })
  return Array.from({ length: N_G }, (_, g) => (
    <mesh key={g} ref={el => (refs.current[g] = el)}>
      <ringGeometry args={[3.7, 3.715, 96]} />
      <meshBasicMaterial color="#c8873a" transparent opacity={0.2} toneMapped={false} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  ))
}

function Effects({ store }) {
  const group = useRef()
  const pool = useMemo(() => Array.from({ length: 40 }, () => ({ mesh: null })), [])
  useFrame(() => {
    const s = store.current
    if (!s || !group.current) return
    const now = performance.now()
    pool.forEach((p, i) => {
      const ev = s.fx[i], m = p.mesh
      if (!m) return
      if (!ev) { m.visible = false; return }
      const age = (now - ev.born) / 1000
      const life = ev.type === 'lock' ? 2.2 : 6
      if (age > life) { m.visible = false; return }
      m.visible = true
      if (ev.type === 'nexus') {
        m.position.set(ev.x * S, ev.v * S, (ev.k - s.kView) * s.h * DZ)
        m.scale.setScalar(0.35 + 0.65 * Math.min(1, age * 4))
        m.material.color.copy(RED_C)
      } else {
        m.position.set(s.xs[ev.i * CAP + ((s.head - 1 + CAP) % CAP)] * S, s.vs[ev.i * CAP + ((s.head - 1 + CAP) % CAP)] * S, 0)
        m.scale.setScalar(0.3 + age * 2.2)
        m.material.color.copy(GREEN_C)
      }
      m.material.opacity = Math.max(0, 1 - age / life)
    })
  })
  return (
    <group ref={group}>
      {pool.map((p, i) => (
        <mesh key={i} ref={el => (p.mesh = el)} visible={false}>
          <ringGeometry args={[0.13, 0.155, 48]} />
          <meshBasicMaterial transparent toneMapped={false} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  )
}

function Clock({ store, speed }) {
  // Smooth view time: chase the newest sample so motion is continuous between 30 Hz frames.
  useFrame((_, dt) => {
    const s = store.current
    if (!s) return
    const gap = s.kLatest - s.kView
    s.kView = gap > s.n * 4 || gap < 0 ? s.kLatest : s.kView + gap * (1 - Math.exp(-dt * 10))
  })
  return null
}

function CameraRig() {
  const done = useRef(false)
  useFrame(({ camera, clock }) => {
    if (done.current) return
    const t = Math.min(1, clock.elapsedTime / 3.2), e = 1 - Math.pow(1 - t, 3)
    camera.position.set(THREE.MathUtils.lerp(0.5, 6.4, e), THREE.MathUtils.lerp(0.3, 3.1, e), THREE.MathUtils.lerp(26, 7.2, e))
    camera.lookAt(0, 0, -4.5)
    if (t >= 1) done.current = true
  })
  return null
}

export default function Scene({ store, system, target, selected, onSelect, locked, ghostOn }) {
  const nb = system.branches
  return (
    <Canvas dpr={[1, 2]} camera={{ fov: 42, near: 0.1, far: 80, position: [0.5, 0.3, 26] }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onPointerMissed={() => onSelect(-1)}>
      <color attach="background" args={['#060607']} />
      <fog attach="fog" args={['#060607', 10, 30]} />
      <Clock store={store} />
      <CameraRig />
      <Loom store={store} cloud={system.cloud} />
      <Gates store={store} />
      <SacredTimeline store={store} orbit={system.orbits[target].samples} />
      {Array.from({ length: nb }, (_, b) => <Thread key={b} store={store} b={b} selected={selected} locked={locked} />)}
      {ghostOn && <Thread store={store} b={-1} selected={selected} locked={locked} />}
      <Heads store={store} nb={nb} selected={selected} onSelect={onSelect} locked={locked} />
      <Effects store={store} />
      <OrbitControls target={[0, 0, -4.5]} enableDamping dampingFactor={0.08} minDistance={3} maxDistance={32} />
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur intensity={0.85} luminanceThreshold={0.12} luminanceSmoothing={0.35} />
        <Vignette darkness={0.65} offset={0.28} />
        <Noise opacity={0.028} />
      </EffectComposer>
    </Canvas>
  )
}
