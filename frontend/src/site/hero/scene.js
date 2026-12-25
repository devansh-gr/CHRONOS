import { Duel, COUNT, PER_DRAW, STEPS, pct } from '../duel.js'
import { SOURCES, H, KX, KY, BASE, TOP, ZS, WID, BINS, RING, ROWS, SEG, BLADES, PENS } from './shaders.js'
import rigL from './img/rigL.webp'
import rigR from './img/rigR.webp'
import disc from './img/disc.webp'
import yoke from './img/yoke.webp'
import pin from './img/pin.webp'

const BEAT = STEPS / PER_DRAW                               // solver draws per beat (32)
const RATE = 1.8                                            // beats per second, always. Waiting is shortened by skipping whole beats, never by a faster swing.
const CHAOS = 4.6, SHAKE = 7, NOISE = 0.01                  // beats before the pushes start, beats of the automatic shake, its strength
const WATCH = { first: 3.4, after: 9 }                      // beats shown at full length before any are skipped
const SETTLED = { sac: 0.985, robust: 0.95, lqr: 0.95 }     // held share that counts as settled on the left (the right always needs 99.5%)
const BLOCK = 6, SNAPS = 12, BUDGET = 7                     // while skipping: show 6 draws, skip 32, at most 7 solver draws a frame
const SWAY = 0.4 * 0.5 / 1.2 ** 2                           // true table travel is g/w^2 = 0.347; drawn at 40% so the strip stays readable
const JOLT = 7                                              // one strip's kicks over the last 24 steps, drawn this much larger as frame travel (labelled)
const EXP = { x0: -2.1, x1: 2.4, y0: BASE + 0.35, y1: TOP + 0.3 }   // window of the strip buffers, in the strip's front plane
const RIG = [-3, -.4, 5, 6.8], SMALL = [-1.8, -.4, 2.6, 2]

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
  Promise.all([rigL, rigR, disc, yoke, pin].map(async src => { const im = new Image(); im.src = src; await im.decode(); return im })).then(all => {
    if (dead) return
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    img = all.map(im => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
      return t
    })
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); dirty = true
  }).catch(() => { if (!dead) { dead = true; onFail() } })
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
    const r = canvas.width / W, phone = W < 760, y0 = root.getBoundingClientRect().top
    const top = (phone ? $('.hero-sides') : $('.hero-head')).getBoundingClientRect().bottom - y0 + (phone ? 4 : 20)
    const bottom = phone ? HH - $('.hero-act').offsetHeight : HH, paper = phone ? 150 : Math.max(226, HH * .275)
    const U = Math.min(phone ? W / 4 / 1.72 : W / 13.6, (bottom - paper - top) / 5.64)
    const off = phone ? W / 4 : 3.5 * U, floor = top + 5.64 * U, pt = floor + (phone ? 10 : 16), ahead = phone ? 34 : 46
    G = { W, HH, dpr: devicePixelRatio, r, U, phone, floor, pt, ahead, now: pt + ahead, cx: [W / 2 - off, W / 2 + off], half: phone ? W / 4 - 5 : 1.85 * U, bottom, adv: phone ? .8 : Math.max(.85, U / 100) }
    for (const s of side) {
      s.exp?.free(); s.bld?.free(); s.pap?.free()
      s.exp = half(Math.round((EXP.x1 - EXP.x0) * U * r), Math.round((EXP.y1 - EXP.y0) * U * r), gl.CLAMP_TO_EDGE, true); s.bld = half(s.exp.w, s.exp.h)
      s.pap = half(Math.round(2 * G.half * r), Math.round((bottom - G.now) * r) + 40, gl.REPEAT)
    }
    // the target path, one beat tall
    track?.free(); track = target(side[0].pap.w, Math.round(BEAT * G.adv * r), gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, gl.REPEAT); into(track)
    gl.bindVertexArray(vao); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.blendEquation(gl.MAX); bind(0, E.orbitTex)
    use(P.TRACK, { uS: [track.w, track.h], uHalf: 3.6 * r }); units(P.TRACK, 'uO')
    for (const o of [-track.h, 0, track.h]) { gl.uniform4f(P.TRACK.u.uP, track.w / 2, U * r, o, track.h); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 64) }
    gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND)
    for (const [k, v] of Object.entries({ now: G.now, pt, mid: G.cx[1] - G.cx[0] - 2 * G.half, pl: G.cx[0] - G.half, pr: G.cx[1] - G.half, pw: 2 * G.half })) root.style.setProperty('--' + k, v.toFixed(1) + 'px')
    return dirty = true
  }

  // ---------- time: the solver runs ahead into a short queue of snapshots, so whole beats can be skipped between shown draws without a dropped frame
  const tags = new Float64Array(RING)
  let slot, shown, k, acc, queue, tail, snapAt, skipLeft, made, now, mode, mark, first, rest, ready, shook, stopAt, rounds, last = null, nextRead = 0
  let touched = false, halted = false, job = null, marks = []
  const snap = () => { snapAt = (snapAt + 1) % SNAPS; side.forEach((s, i) => { const e = E.ens[i]; gl.bindFramebuffer(gl.READ_FRAMEBUFFER, e.fbo[e.cur]); gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, D.tex(i), 0); bind(0, s.snap[snapAt].t); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, 256, 256) }); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); return snapAt }
  const since = () => (E.k - mark) / STEPS
  function restart() {
    D.restart(); slot = shown = k = acc = snapAt = skipLeft = made = rest = rounds = 0; tags.fill(-1); queue = []; mode = 'chaos'; mark = E.k; first = true; ready = false
    marks.forEach(m => m.el?.forEach(e => e.remove())); marks = []; tail = snap(); now = { p: tail, c: tail, j: 0, j0: 0 }
    side.forEach(s => { into(s.pap); into(s.ring) }); dirty = true; posed = false; tell()
  }
  function startShake(beats, noise = NOISE) { D.noise = noise; D.shake(true, false); mode = 'shake'; shook = 0; stopAt = beats * BEAT; ready = false; marks.push({ kind: 'shake', a: k + queue.length, b: null }) }
  function stopShake() { D.shake(false, false); mode = 'catch'; first = false; mark = E.k; rest = 0; rounds++; marks.at(-1).b = k + queue.length }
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
      if (skipping && ++made % BLOCK === 0) skipLeft = BEAT
    }
  }
  // Draws one queued step into the density ring and onto the paper.
  function ink(q) {
    now = q; k++; const sub = 3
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
  let seam = 0
  const rect = (p, x0, y0, x1, y1) => { gl.uniform4f(p.u.uR, x0 / G.W, 1 - y1 / G.HH, x1 / G.W, 1 - y0 / G.HH); quad() }   // css px, y down
  const sprite = (t, ox, box, dy = 0) => { use(P.SPRITE, { uK: [seam, G.phone ? .8 * G.U * G.r : 0] }); units(P.SPRITE, 'uT'); bind(0, t); rect(P.SPRITE, ox + box[0] * G.U, G.floor - box[3] * G.U + dy, ox + box[2] * G.U, G.floor - box[1] * G.U + dy) }
  const fill = (c, x0, y0, x1, y1) => { use(P.FILL, { uC: c }); rect(P.FILL, x0, y0, x1, y1) }
  const INK = [.078, .133, .176, 1]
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
    const c = seam = Math.round((G.W / 2 + s * U) * r), clip = i => { if (!G.phone) return; gl.enable(gl.SCISSOR_TEST); i ? gl.scissor(c, 0, canvas.width, canvas.height) : gl.scissor(0, 0, c, canvas.height) }   // phone: the two frames meet as one beam
    if (!G.phone) sprite(img[2], dx, SMALL)
    side.forEach((q, i) => {   // soft shadow of the strips on the wall
      const x = at(i) + 1.06 * U, y = G.floor + .4 * U
      use(P.SHADE, { uL: Math.log2(px * .16) }); units(P.SHADE, 'uT'); bind(0, q.exp.t); rect(P.SHADE, x + EXP.x0 * U, y - EXP.y1 * U, x + EXP.x1 * U, y - EXP.y0 * U)
    })
    if (!G.phone) { sprite(img[3], dx + s * U, SMALL); sprite(img[4], dx + s * U, SMALL, sway * Math.sin(ph) * U) }
    side.forEach((q, i) => { clip(i); sprite(img[i], at(i), RIG) }); gl.disable(gl.SCISSOR_TEST)
    side.forEach((q, i) => {
      const x = at(i) - KX * (ZS + WID / 2) * U, y = G.floor + KY * (ZS + WID / 2) * U, w = [-x / U, (y - G.HH) / U, (G.W - x) / U, y / U]
      const ghost = (...A) => { use(P.GHOST, { uW: w, uPx: px, uX: goal, uPad: 2.5 * r, uA: A, uLine: 1.5 * r }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 2 * SEG + 2) }
      ghost(.16, .75)
      use(P.EXPOSE); units(P.EXPOSE, 'uT', 'uB'); bind(0, q.exp.t); bind(1, q.bld.t); rect(P.EXPOSE, x + EXP.x0 * U, y - EXP.y1 * U, x + EXP.x1 * U, y - EXP.y0 * U)
      ghost(0, .6)
    })
    gl.disable(gl.BLEND)
    side.forEach((q, i) => {
      use(P.PAPER, { uZ: [2 * G.half * r, (G.bottom - G.pt) * r], uTau: tau, uAdv: G.adv * r, uMid: G.half * r, uU: px, uAhead: G.ahead * r, uPx: r }); units(P.PAPER, 'uT', 'uG'); bind(0, q.pap.t); bind(1, track.t)
      rect(P.PAPER, G.cx[i] - G.half, G.pt, G.cx[i] + G.half, G.bottom)
    })
    // the shake: a 4 px bar across both papers while it lasts, and its length left on the inner edge of each
    const y = t => Math.min(G.bottom, G.now + (tau - t) * G.adv), [l, m] = [G.cx[0] + G.half, G.cx[1] - G.half]
    marks = marks.filter(e => {
      const y1 = y(e.a), y0 = y(Math.min(tau, e.b ?? tau))
      if (y0 >= G.bottom) { e.el?.forEach(z => z.remove()); return false }
      if (e.a > tau) return true
      if (e.kind === 'shake') { fill(INK, l - 4, y0, l, y1); fill(INK, m, y0, m + 4, y1); if (e.b === null || e.b > tau) fill(INK, G.cx[0] - G.half, G.now - 2, G.cx[1] + G.half, G.now + 2) }
      else {
        e.el ??= [...root.querySelectorAll('.hero-paper')].map(p => { const z = document.createElement('span'); z.innerHTML = '<i>beats skipped</i>'; p.append(z); return z })
        e.el.forEach(z => { z.style.transform = `translateY(${(y0 - G.now).toFixed(1)}px)`; z.style.height = `${(y1 - y0).toFixed(1)}px` })
      }
      return true
    })
  }

  // ---------- the story
  let sent = ''
  function tell() {
    const s = { l: pct(D.sides[0].locked), r: pct(D.sides[1].locked), left: D.left, shaking: mode === 'shake', ready: ready || halted, posed }, j = JSON.stringify(s)
    if (j !== sent) { sent = j; onState(s) }
  }
  function direct(dt) {
    if (mode !== 'catch') return false
    if (!ready && ((D.sides[1].locked >= .995 && D.sides[0].locked >= (SETTLED[D.left] ?? .95)) || since() > 110)) { ready = true; rest = 0 }
    if (ready) {
      rest += dt
      if (job && rest > 1) { startShake(job.beats, job.noise); job = null } else if (!job && !touched && rest > (rounds ? 5 : 1.1)) startShake(SHAKE)
      return false
    }
    return since() > (first ? WATCH.first : WATCH.after)
  }
  let wasSkipping = false, resized = false
  function frame(t) {
    const dt = last === null ? 0 : Math.min(.05, Math.max(0, (t - last) / 1000)); last = t
    if (dead) return
    if (resized) { resized = false; if (layout() && halted) pose() }   // here, so the new size is drawn in the same frame
    if (!img) return blank()
    if (halted && !dirty) return
    if (!halted) {
      const skipping = direct(dt)
      if (skipping !== wasSkipping) { if (skipping) marks.push({ kind: 'skip', a: k + queue.length, b: null }); else marks.forEach(m => { if (m.kind === 'skip') m.b ??= k + queue.length }); wasSkipping = skipping }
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

  let posed = false
  function pose() {   // reduced motion: one finished picture, the end of the shake. It moves only when asked.
    restart(); const run = n => { for (let i = 0; i < n; i++) { produce(1, false); ink(queue.shift()) } }
    run(Math.ceil(CHAOS * BEAT)); E.advance(BEAT * 52, [0, 1]); tail = snap(); startShake(SHAKE); run(SHAKE * BEAT); acc = .99; shown = k - 1.2; D.read(); halted = posed = true; tell()
  }
  layout(); still ? pose() : restart()
  if (import.meta.env.DEV) window.HERO = { D, get s() { return { k, mode, ready, since: since(), q: queue.length, G } } }   // for tests only
  return {
    frame, resize() { resized = true },
    destroy() { dead = true; marks.forEach(m => m.el?.forEach(e => e.remove())); D.destroy() },
    again() { touched = true; job = null; halted = false; if (still) touched = false; restart() },
    setLeft(id) { D.left = id; this.again() },
    press() {
      if (mode === 'shake' && !halted) { touched = true; job = null; stopAt = Infinity; return }   // take over a shake that is already running
      if (halted) { halted = posed = false; E.advance(BEAT * 45, [0, 1]); tail = snap(); mode = 'catch'; ready = true }
      if (!ready) return
      touched = true; job = null; startShake(Infinity); tell()
    },
    release() { if (mode === 'shake' && stopAt === Infinity) { stopAt = Math.max(shook + 1, 2 * BEAT) } },   // a tap still gives 2 beats, enough to see
    shakeWith({ noise = NOISE, beats = SHAKE, left }) { touched = true; job = { noise, beats }; halted = posed = false; if (mode === 'shake') stopShake(); if (left && left !== D.left) { D.left = left; restart() } else rest = 0 },
  }
}
