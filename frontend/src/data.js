// Engine API with a static fallback: if the server is not running, the exported preset is served from /public.
export async function loadPreset() {
  try {
    const r = await fetch('/api/preset/default')
    if (r.ok) return { preset: await r.json(), online: true }
  } catch { /* offline */ }
  const r = await fetch(`${import.meta.env.BASE_URL}preset_default.json`)
  if (!r.ok) throw new Error('No engine and no static preset. Run ./dev.sh')
  return { preset: await r.json(), online: false }
}

export async function solveUpo(params) {
  const r = await fetch('/api/upo/solve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params) })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText)
  return r.json()
}

export async function compare(body) {
  const r = await fetch('/api/benchmark/compare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error(r.statusText)
  return r.json()
}
