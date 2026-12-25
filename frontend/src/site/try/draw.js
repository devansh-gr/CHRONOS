// One rig, seen like the hero's: its baked photograph in three slices, so that the post can be longer and leave room for the paper behind it.
import photo from '../hero/img/rigL.webp'
import { N, LOCK, FREE, SHAKE, RUN } from './game.js'
const PX = 150, X0 = 498, ARM = 178, CUT = 400, POST = 820, FOOT = 868, SEAT = 905, FLOOR = 1018, CLAMP = 297   // the photograph: pixels per unit, x = 0, and rows from the top
const JOLT = 7, WX = 0.142, WY = 0.107                  // kicks of the last 24 steps drawn this much larger as frame travel, like the hero; the strip's width in this view
const lerp = (a, b, t) => a + (b - a) * t, ss = (a, b, v) => { v = Math.max(0, Math.min(1, (v - a) / (b - a))); return v * v * (3 - 2 * v) }
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))

// The photograph carries a faint wall shadow made for the hero's wall. Here only the shadow on the table stays, faded out before the edges.
function cut(im) {
  const c = document.createElement('canvas'), W = c.width = im.naturalWidth, H = c.height = im.naturalHeight, g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0)
  const px = g.getImageData(0, 0, W, H), d = px.data
  for (let y = 0; y < H; y++) for (let x = 0, i = y * W * 4 + 3; x < W; x++, i += 4) if (d[i] && d[i] < 250) {
    const keep = Math.max(0, (d[i] - 90) / 165) * 255, floor = d[i] * ss(860, 930, y) * ss(1080, 1010, y) * ss(20, 160, x) * ss(990, 936, x); d[i] = Math.max(keep, floor)
  }
  g.putImageData(px, 0, 0); return c
}

export class Rig {
  constructor(canvas, orbit, ready) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.orbit = orbit; this.turn = orbit.reduce((b, p, i) => p[0] > orbit[b][0] ? i : b, 0)
    const s = getComputedStyle(document.documentElement); this.col = {}; for (const k of ['paper', 'ink', 'soft', 'hair', 'on', 'off']) this.col[k] = s.getPropertyValue(`--${k}`).trim()
    const im = new Image(); im.src = photo; im.decode().then(() => { this.photo = cut(im); ready() }, () => {})
    this.resize()
  }
  resize() {
    const W = this.c.clientWidth, H = this.c.clientHeight, r = Math.min(2, devicePixelRatio || 1), phone = W < 600      // phone: too narrow for the whole rig, so show the part around the paper
    this.c.width = W * r; this.c.height = H * r
    const base = H - 76, trace = H < 560 ? 116 : 186, crop = phone ? 34 : 0, U = phone ? W / 3.9 : Math.min(W / 5.6, (base - trace) / 3.95), z = U / PX
    const cx = phone ? 1.75 * U : W - 3.3 * U, top = y => (y - ARM) * z - crop, foot = y => base - (FLOOR - y) * z
    this.m = { W, r, phone, U, z, cx, top, foot, L: phone ? 0 : cx - 1.8 * U, R: phone ? W : cx + Math.max(1.86 * U, 1.4 * U + 58), y0: top(215), y1: foot(SEAT), tip: foot(SEAT) - trace, pitch: H < 560 ? 150 : 204, push: .6 * U, clamp: top(CLAMP) }
    const st = this.c.parentElement.style; st.setProperty('--mid', (phone ? W / 2 : cx + .1 * U) + 'px'); st.setProperty('--rail', (phone ? W - 24 : Math.min(420, 3.6 * U)) + 'px')
  }
  // t: the Try. frac: how far between the last two steps. ghost: the visitor's last try, or null.
  draw(t, frac, ghost, takes, still) {
    const { g, m, col, orbit } = this, { cx, U, L, R, tip, pitch, y0, y1 } = m, hist = t.hist, last = hist.at(-1), prev = hist.at(-2)
    const now = last.k - 1 + frac, X = x => cx + U * x, Y = k => tip + (now - k) / N * pitch, w = R - L, at = k => orbit[(k % N + N) % N][0]
    g.setTransform(m.r, 0, 0, m.r, 0, 0); g.clearRect(0, 0, m.W, this.c.height); g.lineCap = 'butt'; g.lineJoin = 'round'
    g.font = `500 ${m.phone ? 15 : 16}px 'Familjen Grotesk', Arial, sans-serif`
    const say = (words, x, y, c = col.soft, align = 'left') => { if (y < Math.max(y0 + 26, m.top(262) + 18) || y > y1 - 10) return; g.textAlign = align; g.strokeStyle = col.paper; g.lineWidth = 5; g.strokeText(words, x, y); g.fillStyle = c; g.fillText(words, x, y) }
    let jolt = 0; if (!still) for (let i = Math.max(0, hist.length - 24); i < hist.length; i++) jolt += hist[i].kick
    jolt *= JOLT * U

    // ---- the paper, hanging behind the rig
    g.fillStyle = col.paper; g.fillRect(L, y0, w, y1 - y0 + 8); g.save(); g.beginPath(); g.rect(L, y0, w, y1 - y0 + 8); g.clip()
    const k0 = Math.floor(now - (y1 + 8 - tip) / pitch * N) - 8, k1 = Math.ceil(now + (tip - y0) / pitch * N) + 8, words = []
    // the target: a band as wide as the limit, where the strip has to be at each moment
    g.beginPath(); for (let k = k0; k <= k1; k += 2) g.lineTo(X(at(k) - LOCK), Y(k)); for (let k = k1; k >= k0; k -= 2) g.lineTo(X(at(k) + LOCK), Y(k)); g.closePath()
    g.strokeStyle = col.soft; g.lineWidth = 3; g.stroke(); g.fillStyle = '#D3D8DA'; g.fill()          // half of the line is covered by the fill: 1.5 px outside the band
    g.strokeStyle = '#D0D6D8'; g.lineWidth = 1; g.beginPath()                                    // one rule a beat
    for (let n = Math.ceil(k0 / N); n * N <= k1; n++) { const y = Math.round(Y(n * N)) + .5, b = n - FREE / N; g.moveTo(L, y); g.lineTo(R, y); if (b > 0 && b <= RUN) words.push([b === 1 ? '1 beat' : `${b} beats`, L + 14, y - 8]) }
    g.stroke()
    const mark = (k, text, h, dx) => { const y = Y(k); if (y > y0 && y < y1 + 24) { g.fillStyle = col.ink; g.fillRect(L, y - h / 2, w, h); words.push([text, L + dx, y - 9, col.ink]) } }
    const late = m.phone ? 82 : 92
    mark(FREE, takes, 2, 14); mark(SHAKE, 'shake starts', 4, late); if (t.lost) mark(t.lost, 'off target', 2, Math.abs(t.lost - SHAKE) < 40 ? late + 104 : late)
    if (SHAKE < k1) { g.fillStyle = col.ink; g.fillRect(L, y0, 4, Math.min(y1 + 8, Y(SHAKE)) - y0) }   // the edge is marked for as long as it shakes
    if (y0 < tip) for (let k = Math.ceil((now - this.turn) / N) * N + this.turn; k < k1; k += N) if (Y(k) < tip - 6) say('target', X(at(this.turn) + LOCK) + 6, Y(k) + 5)
    // pushes left on the paper, one line every 8 steps, same scale as the arrow
    const from = Math.max(0, hist.length - 1 - (last.k - k0))
    g.strokeStyle = col.soft; g.globalAlpha = .5; g.lineWidth = 1; g.beginPath()
    for (let i = from; i < hist.length - 1; i++) { const h = hist[i]; if (h.k % 8 === 0 && Math.abs(h.u) > .01) { g.moveTo(X(h.x), Y(h.k)); g.lineTo(X(h.x) + h.u * m.push, Y(h.k)) } }
    g.stroke(); g.globalAlpha = 1
    const x = lerp(prev.x, last.x, frac), tint = last.on ? col.on : col.off
    if (ghost) {
      g.strokeStyle = col.ink; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.beginPath(); let e = null
      for (const h of ghost) if (h.k >= Math.max(k0, FREE) && h.k <= now) { g.lineTo(X(h.x), Y(h.k)); e = h }
      g.stroke(); g.setLineDash([]); if (e && (now - e.k > 3 || Math.abs(e.x - x) > .1)) { g.fillStyle = col.ink; g.beginPath(); g.arc(X(e.x), Y(e.k), 4, 0, 7); g.fill(); say('you', X(e.x), Y(e.k) + 22, col.ink, 'center') }
    }
    // the strip's own trace: blue while held, red once it is off
    g.lineWidth = 3; let on = null
    for (let i = from; i < hist.length - 1; i++) {
      const h = hist[i], y = Y(h.k)
      if (h.on !== on) { if (on !== null) { g.lineTo(X(h.x), y); g.stroke() } on = h.on; g.strokeStyle = on ? col.on : col.off; g.beginPath() }
      g.lineTo(X(h.x), y)
    }
    g.lineTo(X(x), tip); g.stroke()
    g.fillStyle = col.ink; g.fillRect(L, tip - .75, w, 1.5)                                       // now: where the pen touches
    const crossed = q => [tip, t.lost ? Y(t.lost) : -99].some(y => Math.abs(y - q[2] + 6) < 10)
    for (const q of words) if (q[3] || !crossed(q)) say(...q)      // no beat label where the pen line or the off target line would cross it

    // ---- the strip, bent like a clamped beam pushed at its end, and its soft shadow on the paper
    const end = tip - 14, S = 72, line = []
    for (let i = 0; i <= S; i++) { const s = i / S, f = s * s * (3 - s) / 2; line.push([X(x * f) + jolt * (1 - f), lerp(m.clamp, end, s), x / 3.6 * (3 * s - 1.5 * s * s) * 2.2 + s * .55]) }
    const hx = WX * U / 2, hy = WY * U / 2
    g.save(); g.shadowColor = 'rgba(20,34,45,.20)'; g.shadowBlur = .16 * U * m.r; g.shadowOffsetX = (4000 + .30 * U) * m.r; g.shadowOffsetY = .06 * U * m.r; g.fillStyle = '#000'
    g.beginPath(); for (const p of line) g.lineTo(p[0] - hx - 4000, p[1] + hy); for (const p of line.toReversed()) g.lineTo(p[0] + hx - 4000, p[1] - hy); g.fill(); g.restore()
    { const f = g.createLinearGradient(0, y0, 0, y0 + 46); f.addColorStop(0, 'rgba(20,34,45,.30)'); f.addColorStop(.45, 'rgba(20,34,45,.10)'); f.addColorStop(1, 'rgba(20,34,45,0)'); g.fillStyle = f; g.fillRect(L, y0, w, 46) }
    { const f = g.createLinearGradient(0, y1 - 26, 0, y1 + 6); f.addColorStop(0, 'rgba(20,34,45,0)'); f.addColorStop(1, 'rgba(20,34,45,.20)'); g.fillStyle = f; g.fillRect(L, y1 - 26, w, 34) }
    g.restore()
    if (this.photo) {
      const p = this.photo, dx = cx - X0 * m.z + jolt, dw = 1200 * m.z, part = (a, b, ya, yb) => g.drawImage(p, 0, a, 1200, b - a, dx, ya, dw, yb - ya)
      part(CUT, POST, m.top(CUT) - .5, m.foot(FOOT) + .5); part(150, CUT, m.top(150), m.top(CUT)); part(FOOT, 1080, m.foot(FOOT), m.foot(1080))
    }
    const c = rgb(tint), quad = (a, b, u0, u1) => { g.beginPath(); g.moveTo(a[0] + hx * u0, a[1] - hy * u0); g.lineTo(a[0] + hx * u1, a[1] - hy * u1); g.lineTo(b[0] + hx * u1, b[1] - hy * u1); g.lineTo(b[0] + hx * u0, b[1] - hy * u0); g.closePath() }
    for (let i = 0; i < S; i++) {                                                                 // same studio light as the hero's strip
      const q = line[i][2], sh = lerp(.72, 1.03, ss(-.6, 1.1, q)) + .42 * Math.exp(-(((q - .45) / .2) ** 2)) + .22 * Math.exp(-(((q + .55) / .22) ** 2))
      g.fillStyle = g.strokeStyle = `rgb(${c.map(v => Math.round(lerp(v * Math.min(sh, 1), 243, Math.max(0, sh - 1)))).join()})`; g.lineWidth = .7; quad(line[i], line[i + 1], -1, 1); g.fill(); g.stroke()
    }
    g.strokeStyle = 'rgba(243,246,249,.9)'; g.lineWidth = Math.max(1.2, U * .014); g.beginPath(); for (const p of line) g.lineTo(p[0] - hx, p[1] + hy); g.stroke()   // cut front edge
    g.strokeStyle = col.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(X(x), end); g.lineTo(X(x), tip); g.stroke()                                                      // the pen
    // the push
    const u = last.u * m.push
    if (Math.abs(u) > 4) {
      const d = Math.sign(u), y = end - 10, a = line[S - 3][0] + (hx + 8) * d, b = a + u, hd = Math.min(12, Math.abs(u))
      g.lineJoin = 'miter'; g.strokeStyle = col.paper; g.fillStyle = col.ink; g.lineWidth = 3
      g.beginPath(); g.moveTo(a, y - 2); g.lineTo(b - d * hd, y - 2); g.lineTo(b - d * hd, y - 7); g.lineTo(b, y); g.lineTo(b - d * hd, y + 7); g.lineTo(b - d * hd, y + 2); g.lineTo(a, y + 2); g.closePath(); g.stroke(); g.fill()
    }
  }
}
