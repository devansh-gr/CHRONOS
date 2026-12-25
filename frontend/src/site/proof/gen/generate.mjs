// Makes ../survival.json with the page's own GPU solver. Needs the dev server on :5173 and Google Chrome.
//   node src/site/proof/gen/generate.mjs [out.json]
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const OUT = process.argv[2] || new URL('../survival.json', import.meta.url).pathname
const NOISE = Array.from({ length: 15 }, (_, i) => (i + 1) / 500), BEATS = Array.from({ length: 12 }, (_, i) => i + 1)
const CHAOS = 5, SETTLE = 300, AFTER = 3   // beats: free swing, control with no shake, watching after the shake

// Runs in the page. Two controllers at a time, as in the hero.
async function setup(left, right, CHAOS, SETTLE, stiff) {
  const { Duel, COUNT, HOLD } = await import('/src/site/duel.js')
  const preset = await (await fetch('/preset_default.json')).json(), nap = () => new Promise(r => setTimeout(r))
  window.D?.destroy()
  const D = window.D = new Duel(document.createElement('canvas'), preset, { left, right, auto: false }), E = D.engine
  if (stiff) E.setOrbit({ samples: D.orbit, lqr_K: E.hybrid.K })   // math alone with the gains that AI + math uses near the target
  E.advance(32 * CHAOS)
  D.set(0, left); D.set(1, right)
  for (let b = 0; b < SETTLE; b++) { E.advance(32); if (b % 10 === 0) { E.read(E.ens[0]); await nap() } }
  const S = window.S = E.ens.map(e => E.read(e)), ok = window.OK = S.map(s => Array.from({ length: COUNT }, (_, j) => s[4 * j + 2] >= HOLD))
  // One cell: every strip back to its settled state, then shake for `beats`, then `after` beats of quiet. E.k never repeats, so no two cells share kicks.
  window.cell = async (noise, beats, after) => {
    const n = ok.map(o => o.filter(Boolean).length)
    const share = min => E.ens.map((e, i) => { const d = E.read(e); let c = 0; for (let j = 0; j < COUNT; j++) if (ok[i][j] && d[4 * j + 2] >= min) c++; return c / n[i] })
    E.ens.forEach((e, i) => { const s = S[i].slice(); for (let j = 0; j < COUNT; j++) s[4 * j + 2] = HOLD; e.upload(s) })
    E.sigma = noise
    for (let b = 0; b < beats; b++) { E.advance(32); await nap() }
    const end = share(HOLD), low = end.slice()
    E.sigma = 0
    for (let q = 0; q < 4 * after; q++) { E.advance(8); share(HOLD).forEach((v, i) => { low[i] = Math.min(low[i], v) }) }
    await nap()
    return { end, low }
  }
  const o = D.orbit[E.k % 256], err = S.map((s, i) => { let m = 0, M = 0, c = 0; for (let j = 0; j < COUNT; j++) if (ok[i][j]) { const e = Math.hypot(s[4 * j] - o[0], s[4 * j + 1] - o[1]); m += e; M = Math.max(M, e); c++ } return [m / c, M] })
  return { settled: ok.map(o => o.filter(Boolean).length), strips: COUNT, err, k0: E.k, gpu: E.gl.getParameter(E.gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? E.gl.RENDERER) }
}

const port = 9100 + Math.floor(Math.random() * 200)
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist',
  `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(tmpdir() + '/survival-')}`, 'about:blank'], { stdio: 'ignore' })
try {
  let tab
  for (let i = 0; i < 50 && !tab; i++) { await new Promise(r => setTimeout(r, 200)); tab = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(t => t.find(x => x.type === 'page')).catch(() => null) }
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r })
  let id = 0; const wait = new Map()
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)(d.result); wait.delete(d.id) } }
  const send = (method, params) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
  const run = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600)); return r.result.value }
  await send('Page.navigate', { url: 'http://localhost:5173/proto/_shared/BRIEF.md' }); await new Promise(r => setTimeout(r, 800))
  const maps = {}, info = {}
  for (const pair of [['sac', 'hybrid'], ['lqr', 'none'], ['lqr_stiff', 'none']]) {
    const t = Date.now(), s = await run(`(${setup})('${pair[0].split('_')[0]}', '${pair[1]}', ${CHAOS}, ${SETTLE}, ${pair[0] === 'lqr_stiff'})`)
    pair.forEach((c, i) => { if (c !== 'none') { info[c] = { settled: s.settled[i], error_mean: s.err[i][0], error_max: s.err[i][1] }; maps[c] = { end: [], low: [] } } })
    Object.assign(info, { strips: s.strips, k0: s.k0, gpu: s.gpu })
    for (const n of NOISE) {
      const row = []
      for (const b of BEATS) row.push(await run(`cell(${n}, ${b}, ${AFTER})`))
      pair.forEach((c, i) => { if (maps[c]) for (const m of ['end', 'low']) maps[c][m].push(row.map(r => +r[m][i].toFixed(4))) })
    }
    console.log(pair.join(' + '), ((Date.now() - t) / 1000).toFixed(0) + ' s', JSON.stringify(s))
  }
  writeFileSync(OUT, JSON.stringify({ settings: { chaos_beats: CHAOS, settle_beats: SETTLE, after_beats: AFTER, u_max: 0.03, tolerance: 0.05, hold_beats: 5,
    end: 'share with 5 beats in a row on target at the moment the shake stops', low: 'the lowest that share gets from then until after_beats later (shown on the page)', ...info }, noise: NOISE, beats: BEATS, maps }))
} finally { chrome.kill() }
