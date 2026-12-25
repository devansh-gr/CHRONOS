import { useEffect, useState } from 'react'
import Hero from './Hero.jsx'
import Story from './story/Story.jsx'

export default function App() {
  const [preset, setPreset] = useState(null)
  useEffect(() => { fetch(`${import.meta.env.BASE_URL}preset_default.json`).then(r => r.json()).then(setPreset) }, [])
  return preset && <main><Hero preset={preset} /><Story preset={preset} /></main>
}
