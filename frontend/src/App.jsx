import { useEffect, useState } from 'react'
import Hero from './Hero.jsx'
import Story from './story/Story.jsx'

export default function App() {
  const [preset, setPreset] = useState(null), [failed, setFailed] = useState(false)
  useEffect(() => { fetch(`${import.meta.env.BASE_URL}preset_default.json`).then(r => { if (!r.ok) throw r.status; return r.json() }).then(setPreset).catch(() => setFailed(true)) }, [])
  if (failed) return <main style={{ padding: '30vh 24px', textAlign: 'center' }}>The data didn't load. Reload to try again, or see the <a style={{ color: '#F5C044' }} href="https://github.com/devansh-gr/CHRONOS">source on GitHub</a>.</main>
  return preset && <main><Hero preset={preset} /><Story preset={preset} /></main>
}
