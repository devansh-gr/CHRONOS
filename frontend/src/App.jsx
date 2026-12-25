import { useEffect, useState } from 'react'
import { PauseMotion } from './site/ui.jsx'
import Hero, { Head } from './site/hero/index.jsx'
import Try from './site/try/index.jsx'
import Why from './site/why/index.jsx'
import Plate from './site/plate/index.jsx'
import Proof from './site/proof/index.jsx'
import Notes from './site/notes/index.jsx'

export default function App() {
  const [preset, setPreset] = useState(null), [failed, setFailed] = useState(false)
  useEffect(() => { fetch(`${import.meta.env.BASE_URL}preset_default.json`).then(r => { if (!r.ok) throw r.status; return r.json() }).then(setPreset).catch(() => setFailed(true)) }, [])
  if (failed) return <main className="sec"><p>The data didn't load. Reload to try again, or see the <a href="https://github.com/devansh-gr/CHRONOS">source on GitHub</a>.</p></main>
  if (!preset) return <main><section className="sec hero"><Head /></section></main>
  return <main><PauseMotion /><Hero preset={preset} /><Plate preset={preset} /><Why preset={preset} /><Try preset={preset} /><Proof preset={preset} /><Notes preset={preset} /></main>
}
