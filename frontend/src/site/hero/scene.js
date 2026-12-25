import { Duel, COUNT, PER_DRAW, STEPS, pct } from '../duel.js'
import { SOURCES, H, KX, KY, BASE, TOP, ZS, WID, BINS, RING, ROWS, SEG, BLADES, PENS } from './shaders.js'
import rigL from './img/rigL.webp'
import rigR from './img/rigR.webp'
import rigP from './img/rigP.webp'
import disc from './img/disc.webp'
import yoke from './img/yoke.webp'
import pin from './img/pin.webp'

const BEAT = STEPS / PER_DRAW                               // solver draws per beat (32)
const RATE = 1.8                                            // beats per second, always. Waiting is shortened by skipping whole beats, never by a faster swing.
const CHAOS = 4.6, SHAKE = 12, NOISE = 0.01                 // beats before the pushes start, beats of the automatic shake, its strength
const SOLVE = { sac: 48, lqr: 95 }, INKED = 8, CHUNK = 6     // pre-solve: beats from the first push to settled, how many of them reach the paper, beats per GPU job
const REST = { open: .3, cycle: 2, job: .8 }                // seconds both sides are seen on target before a shake starts by itself
const WATCH = { first: 3.4, after: 9 }                      // beats shown at full length before any are skipped
const SETTLED = { sac: 0.985, lqr: 0.95 }     // held share that counts as settled on the left (the right always needs 99.5%)
const BLOCK = 6, SNAPS = 12, BUDGET = 7                     // while skipping: show 6 draws, skip 32, at most 7 solver draws a frame
const SWAY = 0.4 * 0.5 / 1.2 ** 2                           // true table travel is g/w^2 = 0.347; drawn at 40% so the strip stays readable
const JOLT = 7                                              // one strip's kicks over the last 24 steps, drawn this much larger as frame travel (the notes say so)
const EXP = { x0: -2.1, x1: 2.4, y0: BASE + 0.35, y1: TOP + 0.3 }   // window of the strip buffers, in the strip's front plane
const RIG = [-3, -.4, 5, 6.8], SMALL = [-1.8, -.4, 2.6, 2], ONE = [-4.6, -.4, 6, 6.8], PC = 1.95   // PC: phone frame, strips this far from its post

export function makeScene(canvas, { root, preset, still, onState, onFail }) {
  const D = new Duel(canvas, preset, { auto: false, noise: NOISE }), gl = D.gl, E = D.engine
  const $ = s => root.querySelector(s)

  // ---------- GL helpers
  const prog = ([vs, fs]) => {
    const p = gl.createProgram()
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, H + fs]]) {
      const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o)
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o))
      gl.attachShader(p, o)
    }
    gl.linkProgram(p); const u = {}
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(p, i).name; u[a] = gl.getUniformLocation(p, a) }
    return { p, u }
  }
  const P = Object.fromEntries(Object.entries(SOURCES).map(([k, s]) => [k, prog(s)]))
  const target = (w, h, ifmt, fmt, type, filter = gl.NEAREST, wrap = gl.CLAMP_TO_EDGE, mips = false) => {
    const t = gl.createTexture(), f = gl.createFramebuffer()
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, ifmt, w, h)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    return { t, f, w, h, free() { gl.deleteTexture(t); gl.deleteFramebuffer(f) } }
  }
  const half = (w, h, ...a) => target(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, ...a)
  const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t) }
  const into = (t, clear = true) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.viewport(0, 0, t.w, t.h); if (clear) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT) } }
  const quad = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  const use = (p, u = {}) => { gl.useProgram(p.p); for (const k in u) { const v = u[k]; Array.isArray(v) ? gl[`uniform${v.length}f`](p.u[k], ...v) : gl.uniform1f(p.u[k], v) } }
  const units = (p, ...names) => names.forEach((n, i) => gl.uniform1i(p.u[n], i))
  const vao = gl.createVertexArray()

  let img = null, dead = false
  const sets = {}
  function load(set) {   // the phone has its own frame, so each layout downloads only what it shows
    img = null
    const urls = set === 'one' ? { one: rigP } : { rigL, rigR, disc, yoke, pin }
    sets[set] ??= Promise.all(Object.entries(urls).map(async ([k, src]) => {
      const im = new Image(); im.src = src; await im.decode(); if (dead) return
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D)
      for (const [n, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, n, v)
      return [k, t]
    })).then(Object.fromEntries)
    sets[set].then(all => { if (!dead && set === (G.one ? 'one' : 'desk')) { img = all; dirty = true } }).catch(() => { if (!dead) { dead = true; onFail() } })
  }
  const blank = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(230 / 255, 234 / 255, 235 / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT) }   // the ground colour until the pictures are in

  // ---------- layout (css px)
  let G, dirty = true
  const bins = target(BINS, ROWS, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT)
  const side = [0, 1].map(() => ({ ring: target(BINS, RING, gl.RGBA32F, gl.RGBA, gl.FLOAT), snap: Array.from({ length: SNAPS }, () => target(256, 256, gl.RGBA32F, gl.RGBA, gl.FLOAT)) }))
  let track
  function layout() {
    const W = canvas.clientWidth, HH = canvas.clientHeight
    if (G && G.W === W && G.HH === HH && G.dpr === devicePixelRatio) return false
    E.resize()
    const lay = getComputedStyle(root).getPropertyValue('--lay').trim(), one = lay !== 'desk', short = lay === 'short'   // hero.css decides: desk, phone or short (a phone on its side, no paper)
    const r = canvas.width / W, box = q => $(q).getBoundingClientRect(), y0 = root.getBoundingClientRect().top
    const top = box(lay === 'phone' ? '.hero-sides' : '.hero-head').bottom - y0 + (one ? 4 : 20)
    const bottom = lay === 'phone' ? HH - $('.hero-act').offsetHeight : HH - (short ? 6 : 32), paper = short ? 10 : one ? Math.max(126, HH * .15) : Math.max(214, HH * .264)   // the sheet ends above the fold, whole
    const words = Math.max(...[...root.querySelectorAll('.hero-side:first-child > *')].map(e => e.getBoundingClientRect().right))
    const U = Math.min(one ? (W - 14) / 7.7 : Math.min(W / 13.6, (W / 2 - words) / 4.4), (bottom - paper - top) / 5.64)   // on a wide screen the clamp stays clear of the words beside it
    const off = (one ? PC : 3.5) * U, floor = top + 5.64 * U, pt = floor + (one ? 10 : 16), ahead = one ? 30 : 42, was = G?.one
    G = { W, HH, dpr: devicePixelRatio, r, U, one, short, floor, pt, ahead, now: pt + ahead, cx: [W / 2 - off, W / 2 + off], half: one ? Math.min(off - 5, W / 2 - off - 8) : 1.85 * U, bottom, adv: one ? Math.max(.75, U / 80) : Math.max(.85, U / 100) }
    for (const s of side) {
      s.exp?.free(); s.bld?.free(); s.pap?.free()
      s.exp = half(Math.round((EXP.x1 - EXP.x0) * U * r), Math.round((EXP.y1 - EXP.y0) * U * r), gl.CLAMP_TO_EDGE, true); s.bld = half(s.exp.w, s.exp.h)
      s.pap = half(Math.round(2 * G.half * r), Math.max(8, Math.round((bottom - G.now) * r)) + 40, gl.REPEAT)
    }
    // the target path, one beat tall
    track?.free(); track = target(side[0].pap.w, Math.round(BEAT * G.adv * r), gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, gl.REPEAT); into(track)
    gl.bindVertexArray(vao); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.blendEquation(gl.MAX); bind(0, E.orbitTex)
    use(P.TRACK, { uS: [track.w, track.h], uHalf: 3.6 * r }); units(P.TRACK, 'uO')
    for (const o of [-track.h, 0, track.h]) { gl.uniform4f(P.TRACK.u.uP, track.w / 2, U * r, o, track.h); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 64) }
    gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND)
    for (const [k, v] of Object.entries({ now: G.now, mid: G.cx[1] - G.cx[0] - 2 * G.half})) root.style.setProperty('--' + k, v.toFixed(1) + 'px')
    if (one !== was) load(one ? 'one' : 'desk')
    return dirty = true
  }

  // ---------- time: the solver runs ahead into a short queue of snapshots, so whole beats can be skipped between shown draws without a dropped frame
  const tags = new Float64Array(RING)
  let slot, shown, k, acc, queue, tail, snapAt, skipLeft, made, now, mode, mark, first, rest, ready, shook, stopAt, rounds, last = null, nextRead = 0, opened = false
  let touched = false, halted = false, job = null, marks = [], solver = null, fences = [], over = null, asked = ''   // asked: the shake chosen on the map, in words. over: both shares at the end of a shake, to be read aloud once
  const snap = () => { snapAt = (snapAt + 1) % SNAPS; side.forEach((s, i) => { const e = E.ens[i]; gl.bindFramebuffer(gl.READ_FRAMEBUFFER, e.fbo[e.cur]); gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, D.tex(i), 0); bind(0, s.snap[snapAt].t); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, 256, 256) }); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); return snapAt }
  const since = () => (E.k - mark) / STEPS
  function restart() {
    solver = over = null; D.restart(); slot = shown = k = acc = snapAt = skipLeft = made = rest = rounds = 0; tags.fill(-1); queue = []; mode = 'chaos'; mark = E.k; first = true; ready = false
    marks = []; tail = snap(); now = { p: tail, c: tail, j: 0, j0: 0 }
    side.forEach(s => { into(s.pap); into(s.ring) }); dirty = true; posed = false; tell()
  }
  function startShake(beats, noise = NOISE) { over = null; if (!job) asked = ''; D.noise = noise; D.shake(true, false); mode = 'shake'; shook = 0; stopAt = beats * BEAT; ready = false; marks.push({ kind: 'shake', a: k + queue.length, b: null }) }
  function stopShake() { D.shake(false, false); mode = 'catch'; first = false; mark = E.k; rest = 0; rounds++; D.read(); if (touched || rounds === 1) over = D.sides.map(s => pct(s.locked)); marks.findLast(m => m.kind === 'shake').b = k + queue.length }
  function produce(need, skipping) {
    let budget = Math.max(need, skipping || skipLeft ? BUDGET : 0)
    const depth = skipping ? BLOCK + 2 : need
    while (budget > 0) {
      if (skipLeft) { const n = Math.min(budget, skipLeft); E.advance(n, [0, 1]); budget -= n; skipLeft -= n; if (!skipLeft) tail = snap(); continue }
      if (queue.length >= depth) break
      E.advance(1, [0, 1]); budget--; const c = snap()
      queue.push({ p: tail, c, j0: queue.at(-1)?.j ?? now.j, j: D.shaking ? -JOLT * D.kick(Math.min(24, (shook + 1) * PER_DRAW)) : 0 }); tail = c
      if (mode === 'chaos' && since() >= CHAOS) { D.set(0, D.left); D.set(1, D.right); D.phase = 'gather'; mode = 'catch'; mark = E.k }
      if (mode === 'shake' && ++shook >= stopAt) stopShake()
      if (skipping && ++made % BLOCK === 0) { skipLeft = BEAT; marks.push({ kind: 'skip', a: k + queue.length }) }
    }
  }
  // Draws one queued step into the density ring and onto the paper.
  function ink(q, strips = true) {
    now = q; k++; const sub = strips ? 3 : 0
    gl.bindVertexArray(vao)
    for (let j = 1; j <= sub; j++) {   // a few instants per step (an open shutter)
      slot = (slot + 1) % RING; tags[slot] = k - 1 + j / sub
      for (const s of side) {
        into(bins); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); use(P.SPLAT, { uF: j / sub }); units(P.SPLAT, 'uA', 'uB'); bind(0, s.snap[q.p].t); bind(1, s.snap[q.c].t); gl.drawArrays(gl.POINTS, 0, COUNT)
        gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, s.ring.f); gl.viewport(0, slot, BINS, 1); use(P.SUM, { uR: [0, 0, 1, 1] }); units(P.SUM, 'uH'); bind(0, bins.t); quad()
      }
    }
    const dy = G.adv * G.r
    for (const s of side) {
      const h = s.pap.h, y = ((k - 1) * dy) % h, c0 = Math.floor(y + dy + 4) % h
      into(s.pap, false); gl.enable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0)
      gl.scissor(0, c0, s.pap.w, 8); gl.clear(gl.COLOR_BUFFER_BIT); if (c0 + 8 > h) { gl.scissor(0, 0, s.pap.w, c0 + 8 - h); gl.clear(gl.COLOR_BUFFER_BIT) }
      gl.disable(gl.SCISSOR_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); use(P.PEN, { uS: [s.pap.w, h], uT: 1.1 * G.r }); units(P.PEN, 'uA', 'uB'); bind(0, s.snap[q.p].t); bind(1, s.snap[q.c].t)
      for (const o of y + dy + 4 > h ? [0, -h] : y < 4 ? [0, h] : [0]) { gl.uniform4f(P.PEN.u.uP, s.pap.w / 2, G.U * G.r, y + o, dy); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, PENS) }
      gl.disable(gl.BLEND)
    }
  }

  // ---------- drawing
  const rect = (p, x0, y0, x1, y1) => { gl.uniform4f(p.u.uR, x0 / G.W, 1 - y1 / G.HH, x1 / G.W, 1 - y0 / G.HH); quad() }   // css px, y down
  const sprite = (t, ox, box, dy = 0) => { use(P.SPRITE); units(P.SPRITE, 'uT'); bind(0, t); rect(P.SPRITE, ox + box[0] * G.U, G.floor - box[3] * G.U + dy, ox + box[2] * G.U, G.floor - box[1] * G.U + dy) }
  const fill = (c, x0, y0, x1, y1) => { use(P.FILL, { uC: c }); rect(P.FILL, x0, y0, x1, y1) }
  const INK = [.078, .133, .176, 1], TICK = [.227, .267, .294, 1]
  function draw(tau) {
    const { U, r } = G, px = U * r, win = [EXP.x0, EXP.y0, EXP.x1, EXP.y1]
    let from = slot; for (let i = 0; i < 40 && tags[from] > tau + 1e-6; i++) from = (from + RING - 1) % RING   // rows of the ring inside this frame's exposure
    let n = 1; while (n < 24 && tags[(from - n + RING) % RING] > shown && tags[(from - n + RING) % RING] < tags[from]) n++
    let mid = 0; for (let i = 0; i < n; i++) mid += tags[(from - i + RING) % RING] / n   // the middle of the exposure: the outline and the single strips are drawn at this instant too
    gl.bindVertexArray(vao); gl.enable(gl.BLEND)
    for (const s of side) {
      into(s.exp); gl.blendFunc(gl.ONE, gl.ONE); use(P.STRIP, { uW: win, uPx: px, uEdge: Math.max(1.4, U * .017) * r }); units(P.STRIP, 'uD'); gl.uniform1i(P.STRIP.u.uRow, from); gl.uniform1i(P.STRIP.u.uN, n); bind(0, s.ring.t)
      if (tags[from] >= 0) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * SEG + 2, 2 * BINS)
      bind(0, s.exp.t); gl.generateMipmap(gl.TEXTURE_2D)
      into(s.bld); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); use(P.BLADE, { uF: mid - (k - 1), uW: win, uPx: px, uEdge: Math.max(1.1, U * .012) * r }); units(P.BLADE, 'uA', 'uB'); bind(0, s.snap[now.p].t); bind(1, s.snap[now.c].t)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * SEG + 2, BLADES)
    }
    // the drive, 0.5 cos(1.2 t), moves both frames through one rod; the shake adds one strip's real kicks
    const ph = 2 * Math.PI * tau / BEAT, sway = still ? 0 : SWAY, s = sway * Math.cos(ph) + (still ? 0 : now.j0 + (now.j - now.j0) * acc), depth = -KX * ZS
    const o = ((mid * PER_DRAW) % STEPS + STEPS) % STEPS, a = Math.floor(o), goal = D.orbit[a][0] + (D.orbit[(a + 1) % STEPS][0] - D.orbit[a][0]) * (o - a)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(230 / 255, 234 / 255, 235 / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const at = i => G.cx[i] - depth * U + s * U, dx = G.W / 2 - depth * U
    if (!G.one) sprite(img.disc, dx, SMALL)
    side.forEach((q, i) => {   // soft shadow of the strips on the wall
      const x = at(i) + 1.06 * U, y = G.floor + .4 * U
      use(P.SHADE, { uL: Math.log2(px * .16) }); units(P.SHADE, 'uT'); bind(0, q.exp.t); rect(P.SHADE, x + EXP.x0 * U, y - EXP.y1 * U, x + EXP.x1 * U, y - EXP.y0 * U)
    })
    if (G.one) sprite(img.one, dx + s * U, ONE)
    else { sprite(img.yoke, dx + s * U, SMALL); sprite(img.pin, dx + s * U, SMALL, sway * Math.sin(ph) * U); sprite(img.rigL, at(0), RIG); sprite(img.rigR, at(1), RIG) }
    side.forEach((q, i) => {
      const x = at(i) - KX * (ZS + WID / 2) * U, y = G.floor + KY * (ZS + WID / 2) * U, w = [-x / U, (y - G.HH) / U, (G.W - x) / U, y / U]
      const ghost = (...A) => { use(P.GHOST, { uW: w, uPx: px, uX: goal, uPad: 3.5 * r, uA: A, uLine: 2 * r }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 2 * SEG + 2) }
      ghost(.16, 0)
      use(P.EXPOSE); units(P.EXPOSE, 'uT', 'uB'); bind(0, q.exp.t); bind(1, q.bld.t); rect(P.EXPOSE, x + EXP.x0 * U, y - EXP.y1 * U, x + EXP.x1 * U, y - EXP.y0 * U)
      ghost(0, 1)   // in front, so the target is never hidden
    })
    gl.disable(gl.BLEND)
    if (G.short) return
    side.forEach((q, i) => {
      use(P.PAPER, { uZ: [2 * G.half * r, (G.bottom - G.pt) * r], uTau: tau, uAdv: G.adv * r, uMid: G.half * r, uU: px, uAhead: G.ahead * r, uPx: r }); units(P.PAPER, 'uT', 'uG'); bind(0, q.pap.t); bind(1, track.t)
      rect(P.PAPER, G.cx[i] - G.half, G.pt, G.cx[i] + G.half, G.bottom)
    })
    // the shake: a 4 px bracket over both papers for exactly as long as it lasts. Skipped beats: one tick each on the left edge.
    const y = t => Math.min(G.bottom, G.now + (tau - t) * G.adv), [l, m] = [G.cx[0] + G.half, G.cx[1] - G.half]
    marks = marks.filter(e => {
      const y1 = y(e.a)
      if (e.kind === 'skip') { if (e.a <= tau && y1 < G.bottom - 1) for (const c of G.cx) fill(TICK, c - G.half, y1 - .75, c - G.half + 10, y1 + .75); return y1 < G.bottom }
      if (e.b !== null && e.b <= tau) return false
      if (e.a <= tau) { fill(INK, l - 4, G.now, l, y1); fill(INK, m, G.now, m + 4, y1); fill(INK, G.cx[0] - G.half, G.now - 2, G.cx[1] + G.half, G.now + 2) }
      return true
    })
  }

  // ---------- the story
  let sent = '', posed = false
  function say() {
    if (posed) return `Shaken ${SHAKE} beats`
    if (job) return ready ? 'Shake next' : 'Settling first'
    if (mode === 'chaos') return 'Both in chaos'
    if (mode === 'shake') return 'Shaking both'
    if (ready && D.sides.every(s => s.locked >= .95)) return 'Both on target'
    return rounds ? 'Shake over' : 'Both settling'
  }
  function tell() {
    const solving = mode === 'solve', s = { l: solving ? null : pct(D.sides[0].locked), r: solving ? null : pct(D.sides[1].locked), left: D.left, shaking: mode === 'shake', ready: ready || halted, say: say(), plan: job ? `then ${asked}` : mode === 'shake' ? asked : '', over }, j = JSON.stringify(s)
    if (j !== sent) { sent = j; onState(s) }
  }
  // Chaos and settling, solved before they are shown: the same solver and the same start, cut into short GPU jobs. The last beats are inked, so the paper starts full.
  function* solve(posing) {
    restart(); mode = 'solve'; tell()
    E.advance(Math.ceil(CHAOS * BEAT), [0, 1]); D.set(0, D.left); D.set(1, D.right); D.phase = 'gather'; mark = E.k; yield
    for (let b = (SOLVE[D.left] ?? 48) - INKED; b > 0; b -= CHUNK) { E.advance(Math.min(b, CHUNK) * BEAT, [0, 1]); yield }
    tail = snap(); now = { p: tail, c: tail, j: 0, j0: 0 }; k = (E.k - D.k0) / PER_DRAW   // the shown clock keeps the table's phase
    const run = function* (beats) { for (let n = beats * BEAT, i = 0; i < n; i++) { produce(1, false); ink(queue.shift(), i > n - 8); if (i % 96 === 95) yield } }
    yield* run(INKED); mode = 'catch'
    if (posing) { startShake(SHAKE); yield* run(SHAKE); posed = halted = true; acc = .99 }
    shown = k - 1.2; D.read(); nextRead = 0; dirty = true; tell()
  }
  const begin = () => { halted = posed = false; if (import.meta.env.DEV) window.SOLVING = performance.now(); const g = solve(still && !job); g.next(); solver = g; fences.forEach(f => gl.deleteSync(f)); fences = [] }
  function pump() {   // at most three short jobs wait on the GPU, so the page stays responsive
    while (fences.length && gl.getSyncParameter(fences[0], gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(fences.shift())
    while (solver && fences.length < 3) { if (solver.next().done) { solver = null; if (import.meta.env.DEV) window.SOLVED = performance.now() } else fences.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)) }
    gl.flush()
  }
  function direct(dt) {
    if (mode !== 'catch') return false
    if (!ready && ((D.sides[1].locked >= .995 && D.sides[0].locked >= (SETTLED[D.left] ?? .95)) || since() > 110)) { ready = true; rest = 0 }
    if (ready) {
      rest += dt
      if (job) { if (rest > REST.job) { startShake(job.beats, job.noise); job = null } }
      else if (!touched && rest > (opened ? REST.cycle : REST.open)) { opened = true; startShake(SHAKE) }
      return false
    }
    if (!touched && !still && rounds === 2 && since() > 3) { restart(); return false }   // after two shakes, once from the start: chaos, then the climb
    return since() > (rounds ? WATCH.after : WATCH.first)
  }
  let resized = false
  function frame(t) {
    const dt = last === null ? 0 : Math.min(.05, Math.max(0, (t - last) / 1000)); last = t
    if (dead) return
    if (resized) { resized = false; if (layout() && (posed || solver)) begin() }   // here, so the new size is drawn in the same frame
    if (solver) pump()
    if (!img) return blank()
    if (solver || (halted && !dirty)) return
    if (!halted) {
      const skipping = direct(dt)
      acc += dt * RATE * BEAT
      const n = Math.min(4, Math.floor(acc)); produce(n, skipping)
      const m = Math.min(n, queue.length); for (let i = 0; i < m; i++) ink(queue.shift())
      acc = Math.min(1, acc - m)
      if (t >= nextRead) { nextRead = t + 170; D.read() }
      if (still && ready && rounds && !job) halted = true
      tell()
    }
    const tau = Math.max(0, k - 1 + acc); draw(tau); shown = tau; dirty = false
  }

  layout(); begin()   // the page opens on settled strips (reduced motion: one finished picture, the end of the shake; it moves only when asked)
  if (import.meta.env.DEV) window.HERO = { D, get s() { return { k, mode, ready, since: since(), q: queue.length, G } } }   // for tests only
  return {
    frame, resize() { resized = true },
    destroy() { dead = true; D.destroy() },
    again() { touched = opened = true; job = null; halted = false; if (still) touched = false; restart() },
    setLeft(id) { D.left = id; this.again() },
    press() {
      if (mode === 'shake' && !halted) { touched = true; job = null; stopAt = Infinity; return }   // take over a shake that is already running
      if (posed) { E.advance(BEAT * 45, [0, 1]); tail = snap(); mode = 'catch'; ready = true; marks = [] }
      halted = posed = false; if (!ready) return
      touched = true; job = null; startShake(Infinity); tell()
    },
    release() { if (mode === 'shake' && stopAt === Infinity) { stopAt = Math.max(shook + 1, 2 * BEAT) } },   // a tap still gives 2 beats, enough to see
    once() { if (ready || halted) { this.shakeWith({}); asked = '' } },
    shakeWith({ noise = NOISE, beats = SHAKE, left }) {   // the visitor asked for this one shake: settle out of sight, then run it once
      touched = opened = true; job = { noise, beats }; asked = `${beats} ${beats > 1 ? 'beats' : 'beat'} at noise ${noise}`; const other = left && left !== D.left; if (other) D.left = left
      if (other || !ready || posed) { if (!solver || other || posed) begin() } else rest = 0
      halted = false; tell()
    },
  }
}
