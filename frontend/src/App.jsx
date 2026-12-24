import { useEffect, useState } from 'react'
import { get, post } from './api.js'
import { useAsync } from './util.js'
import Tex from './Tex.jsx'
import PhaseSpace from './views/PhaseSpace.jsx'
import Section from './views/Section.jsx'
import Sensitivity from './views/Sensitivity.jsx'
import Bifurcation from './views/Bifurcation.jsx'
import Orbits from './views/Orbits.jsx'
import Control from './views/Control.jsx'

const VIEWS = [
  ['phase', 'Phase space'], ['section', 'Poincaré section'], ['sensitivity', 'Sensitivity'],
  ['bifurcation', 'Bifurcation'], ['orbits', 'Periodic orbits'], ['control', 'Control experiment'],
]
const PARAMS = [
  ['d', 'δ', 'damping', 0.01], ['a', 'α', 'linear stiffness', 0.1], ['b', 'β', 'cubic stiffness', 0.1],
  ['g', 'γ', 'forcing amplitude', 0.01], ['w', 'ω', 'forcing frequency', 0.01],
]
const hashView = () => (VIEWS.some(([k]) => k === location.hash.slice(1)) ? location.hash.slice(1) : 'phase')

export default function App() {
  const meta = useAsync(() => get('/api/meta'), [])
  const [system, setSystem] = useState(null)
  const [draft, setDraft] = useState(null)
  const [ic, setIc] = useState({ x0: 0.1, v0: 0.0 })
  const [view, setView] = useState(hashView)
  const [target, setTarget] = useState('P1-B')
  const [experiment, setExperiment] = useState(null)

  useEffect(() => { if (meta.data && !system) { setSystem(meta.data.defaults); setDraft(meta.data.defaults) } }, [meta.data, system])
  useEffect(() => { const f = () => setView(hashView()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const orbits = useAsync(() => (system ? post('/api/orbits', system) : Promise.resolve(null)), [system])
  useEffect(() => { setExperiment(null) }, [system])

  if (meta.error) return <div className="boot"><h1>CHRONOS</h1><p>Numerical engine unreachable ({meta.error}). Start it with <code>./dev.sh</code>.</p></div>
  if (!system) return <div className="boot"><h1>CHRONOS</h1><p>Connecting to the numerical engine…</p></div>

  const dirty = PARAMS.some(([k]) => +draft[k] !== system[k])
  const T = (2 * Math.PI) / system.w
  const v = meta.data.integrator
  const props = { system, ic, orbits: orbits.data?.orbits || [], orbitsLoading: orbits.loading, meta: meta.data,
    target, setTarget: id => { setTarget(id); location.hash = 'control' }, experiment, setExperiment }

  return (
    <div className="app">
      <header>
        <div className="brand">
          <h1>CHRONOS</h1>
          <span>Chaos and its control in the forced Duffing oscillator</span>
        </div>
        <nav>{VIEWS.map(([k, l]) => <a key={k} href={'#' + k} className={view === k ? 'on' : ''}>{l}</a>)}</nav>
      </header>

      <aside>
        <section>
          <h2>Model</h2>
          <Tex block>{String.raw`\ddot{x} + \delta\dot{x} + \alpha x + \beta x^3 = \gamma\cos(\omega t) + u(t)`}</Tex>
          <p className="note">Dimensionless. State <Tex>{String.raw`(x,\dot{x})`}</Tex>; forcing period <Tex>{String.raw`T = 2\pi/\omega`}</Tex> = {T.toFixed(4)}.</p>
        </section>
        <section>
          <h2>Parameters</h2>
          {PARAMS.map(([k, sym, name, step]) => (
            <label key={k} className="param">
              <Tex>{'\\' + { d: 'delta', a: 'alpha', b: 'beta', g: 'gamma', w: 'omega' }[k]}</Tex>
              <span>{name}</span>
              <input type="number" step={step} value={draft[k]} onChange={e => setDraft({ ...draft, [k]: e.target.value === '' ? '' : +e.target.value })} aria-label={sym} />
            </label>
          ))}
          <div className="row">
            <button className="primary" disabled={!dirty} onClick={() => setSystem(Object.fromEntries(PARAMS.map(([k]) => [k, +draft[k]])))}>Apply</button>
            <button onClick={() => { setDraft(meta.data.defaults); setSystem(meta.data.defaults) }}>Defaults</button>
          </div>
        </section>
        <section>
          <h2>Initial condition</h2>
          <label className="param"><Tex>{'x_0'}</Tex><span>position</span><input type="number" step="0.01" value={ic.x0} onChange={e => setIc({ ...ic, x0: +e.target.value })} /></label>
          <label className="param"><Tex>{'\\dot{x}_0'}</Tex><span>velocity</span><input type="number" step="0.01" value={ic.v0} onChange={e => setIc({ ...ic, v0: +e.target.value })} /></label>
          <p className="note">At <Tex>{'t = 0'}</Tex>, forcing phase 0.</p>
        </section>
        <section>
          <h2>Numerics</h2>
          <p className="note">{v.method}. One-period error against {v.reference}: {v.one_period_error_max.toExponential(1)} (h/2: {v.one_period_error_max_h_half.toExponential(1)}), observed order {v.observed_order.toFixed(2)}.</p>
          <p className="note">Periodic orbits: {orbits.loading ? 'searching…' : `${props.orbits.length} found by Newton shooting on the stroboscopic map`}.</p>
        </section>
      </aside>

      <main>
        {view === 'phase' && <PhaseSpace {...props} />}
        {view === 'section' && <Section {...props} />}
        {view === 'sensitivity' && <Sensitivity {...props} />}
        {view === 'bifurcation' && <Bifurcation {...props} />}
        {view === 'orbits' && <Orbits {...props} />}
        {view === 'control' && <Control {...props} />}
      </main>
    </div>
  )
}
