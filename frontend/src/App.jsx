import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import Scene from './scene/Scene.jsx'
import { useChronos } from './sim/useChronos.js'
import { TopBar, Roster, Metrics, Divergence, EventLog, Console } from './hud/Hud.jsx'

const DEFAULTS = { controller: 'pyr', target: 'A', kp: 1.3, kf: 2, umax: 0.3, eps: 1e-6, speed: 1.5, paused: false }
const WIRE = { paused: 'pause' } // ui key -> server command name, where they differ

export default function App() {
  const { system, link, m, log, store, send } = useChronos()
  const [ui, setUi] = useState(DEFAULTS)
  const [sel, setSel] = useState(-1)
  const selected = useRef(-1)
  const locked = useRef([])

  const set = useCallback((key, value) => {
    setUi(u => ({ ...u, [key]: value }))
    send(WIRE[key] || key, value)
  }, [send])

  // A fresh WebSocket means a fresh server session: push the console state to it.
  useEffect(() => {
    if (link !== 'live') return
    for (const [k, v] of Object.entries(ui)) send(WIRE[k] || k, v)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link])

  useEffect(() => { locked.current = m ? m.lock_at.map(k => k >= 0) : [] }, [m])
  const onSelect = useCallback(i => { selected.current = i; setSel(i) }, [])

  if (!system) {
    return (
      <div className="boot">
        <div className="mark">CHRONOS</div>
        <p>{link === 'offline' ? 'Simulation engine offline. Start it with ./dev.sh, retrying…' : 'Computing unstable orbits…'}</p>
      </div>
    )
  }

  return (
    <div className="app">
      <motion.div className="stage" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1.4 }}>
        <Scene store={store} system={system} target={ui.target} selected={selected} onSelect={onSelect} locked={locked} ghostOn={!!m?.on} />
      </motion.div>
      <TopBar link={link} m={m} />
      <div className="left"><Roster m={m} selected={sel} onSelect={onSelect} /><EventLog log={log} /></div>
      <div className="right"><Metrics m={m} ui={ui} /><Divergence store={store} m={m} eps={ui.eps} /></div>
      {m?.on && <div className="ghost-key"><i />Red thread: the prime timeline with no intervention, run from the same state</div>}
      <Console ui={ui} set={set} send={send} m={m} system={system} />
      {link === 'offline' && <div className="offline">Engine offline · reconnecting</div>}
    </div>
  )
}
