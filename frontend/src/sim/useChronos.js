import { useCallback, useEffect, useRef, useState } from 'react'

// Samples kept per timeline (server sends every 2nd RK4 step, so this is ~32 forcing periods).
export const CAP = 3200
const STROBE_CAP = 1500

function makeStore(sys) {
  const nb = sys.branches
  return {
    sys, nb, n: sys.params.n, h: sys.params.h,
    ks: new Int32Array(CAP), xs: new Float32Array(nb * CAP), vs: new Float32Array(nb * CAP),
    gx: new Float32Array(CAP).fill(NaN), gv: new Float32Array(CAP).fill(NaN),
    head: 0, count: 0, kLatest: 0, kView: 0, branchK: 0,
    strobe: new Float32Array(STROBE_CAP * 2), strobeN: 0,
    fx: [], // visual events: {type, k, i, x, v, born}
  }
}

function clear(s) {
  s.head = 0; s.count = 0; s.kLatest = 0; s.kView = 0; s.branchK = 0
  s.strobeN = 0; s.fx = []; s.gx.fill(NaN); s.gv.fill(NaN)
}

function ingest(s, f, onEvent) {
  if (f.ks.length && f.ks[0] < s.kLatest - s.n) clear(s) // reset or replay restarted time
  for (const ev of f.events) {
    if (ev.type === 'branch') {
      // variants share the prime's past: copy it so every thread has its full history
      for (let b = 1; b < s.nb; b++) {
        s.xs.copyWithin(b * CAP, 0, CAP)
        s.vs.copyWithin(b * CAP, 0, CAP)
      }
      s.branchK = ev.k
    }
    if (ev.type === 'nexus' || ev.type === 'lock') s.fx.push({ ...ev, born: performance.now() })
    onEvent(ev)
  }
  for (let i = 0; i < f.ks.length; i++) {
    const j = s.head, k = f.ks[i]
    s.ks[j] = k
    for (let b = 0; b < s.nb; b++) {
      s.xs[b * CAP + j] = f.x[i][b]
      s.vs[b * CAP + j] = f.v[i][b]
    }
    const g = f.ghost[i]
    s.gx[j] = g ? g[0] : NaN
    s.gv[j] = g ? g[1] : NaN
    s.head = (j + 1) % CAP
    s.count = Math.min(s.count + 1, CAP)
    s.kLatest = k
    if (k % s.n === 0) {
      const q = s.strobeN % STROBE_CAP
      s.strobe[q * 2] = f.x[i][0]; s.strobe[q * 2 + 1] = f.v[i][0]
      s.strobeN++
    }
  }
  if (s.fx.length > 40) s.fx.splice(0, s.fx.length - 40)
}

export function useChronos() {
  const [system, setSystem] = useState(null)
  const [link, setLink] = useState('connecting')
  const [m, setM] = useState(null)
  const [log, setLog] = useState([])
  const store = useRef(null)
  const ws = useRef(null)

  useEffect(() => {
    let dead = false
    const load = () => fetch('/api/system').then(r => r.json()).then(sys => {
      if (dead) return
      store.current = makeStore(sys)
      setSystem(sys)
    }).catch(() => { setLink('offline'); if (!dead) setTimeout(load, 2000) })
    load()
    return () => { dead = true }
  }, [])

  useEffect(() => {
    if (!system) return
    let alive = true, retry, lastM = 0
    const connect = () => {
      const w = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
      ws.current = w
      w.onopen = () => { clear(store.current); setLink('live') }
      w.onclose = () => { setLink('offline'); if (alive) retry = setTimeout(connect, 1500) }
      w.onmessage = e => {
        const f = JSON.parse(e.data)
        ingest(store.current, f, ev => {
          if (ev.type === 'nexus' || ev.type === 'lock' || ev.type === 'unlock')
            setLog(l => [{ ...ev, id: `${ev.type}${ev.k}${ev.i}` }, ...l].slice(0, 6))
        })
        const now = performance.now()
        if (now - lastM > 120) { lastM = now; setM(f.m) }
      }
    }
    connect()
    return () => { alive = false; clearTimeout(retry); ws.current?.close() }
  }, [system])

  const send = useCallback((type, value) => {
    if (ws.current?.readyState === 1) ws.current.send(JSON.stringify({ type, value }))
  }, [])

  return { system, link, m, log, store, send }
}
