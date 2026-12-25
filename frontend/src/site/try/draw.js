// The front view of one rig: frame, clamp, strip, two magnets, and the paper running down behind the strip.
import { N, LOCK, FREE } from './game.js'
const C = Object.fromEntries(['paper', 'ink', 'soft', 'hair', 'on', 'on-tint', 'off', 'magnet'].map(k => [k, `--${k}`]))
const lerp = (a, b, t) => a + (b - a) * t

export class Rig {
  constructor(canvas, orbit) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.orbit = orbit; this.turn = orbit.reduce((b, p, i) => p[0] > orbit[b][0] ? i : b, 0)
    const s = getComputedStyle(document.documentElement); this.col = {}; for (const k in C) this.col[k] = s.getPropertyValue(C[k]).trim()
    this.resize()
  }
  resize() {
    const W = this.c.clientWidth, H = this.c.clientHeight, r = Math.min(2, devicePixelRatio || 1), phone = W < 560
    this.c.width = W * r; this.c.height = H * r
    const post = phone ? 0 : 34, U = Math.min((W - (phone ? 0 : 142)) / 3.5, 172), half = 1.75 * U
    const cx = phone ? 1.6 * U : W - 118 - half, arm = phone ? 22 : 34, base = H - (phone ? 76 : 84)
    this.m = { W, H, r, phone, U, L: phone ? 0 : cx - half, half, cx, arm, base, post, top: arm + (phone ? 20 : 30), tip: lerp(arm, base, phone ? .60 : .60), pitch: phone ? 168 : 224, push: .5 * U }
    this.c.parentElement.style.setProperty('--mid', this.m.L + half + 'px'); this.c.parentElement.style.setProperty('--half', half + 'px')
  }
  metal(x, y, w, h, across) {
    const g = this.g, f = across ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y, 0, y + h)
    f.addColorStop(0, '#D3D9DB'); f.addColorStop(.12, '#C2C9CC'); f.addColorStop(.8, '#ADB6BA'); f.addColorStop(1, '#929DA2'); g.fillStyle = f; g.fillRect(x, y, w, h)
  }
  // t: the Try. frac: how far between the last two steps. ghost: the visitor's last try, or null.
  draw(t, frac, ghost, names) {
    const { g, m, col, orbit } = this, { cx, U, L, half, tip, pitch } = m, hist = t.hist, last = hist.at(-1), prev = hist.at(-2)
    const now = last.k - 1 + frac, X = x => cx + U * x, Y = k => tip + (now - k) / N * pitch, R = L + 2 * half
    g.setTransform(m.r, 0, 0, m.r, 0, 0); g.clearRect(0, 0, m.W, m.H); g.lineCap = 'butt'; g.lineJoin = 'round'
    g.font = `500 ${m.phone ? 15 : 16}px 'Familjen Grotesk', Arial, sans-serif`
    const say = (words, x, y, c = col.soft, align = 'left', halo = true) => { g.textAlign = align; if (halo) { g.strokeStyle = col.paper; g.lineWidth = 5; g.strokeText(words, x, y) } g.fillStyle = c; g.fillText(words, x, y) }
    // frame behind the paper
    if (!m.phone) this.metal(R + 34, 0, m.post, m.base, true)
    g.fillStyle = col.paper; g.fillRect(L, m.arm - 4, 2 * half, m.base - m.arm + 8)
    g.save(); g.beginPath(); g.rect(L, m.arm, 2 * half, m.base - m.arm); g.clip()
    const k0 = Math.floor(now - (m.base - tip) / pitch * N) - 8, k1 = Math.ceil(now + (tip - m.arm) / pitch * N) + 8
    // the two magnets, behind the paper
    g.fillStyle = col.hair; for (const s of [-1, 1]) g.fillRect(X(s) - .27 * U, tip + .09 * U, .54 * U, .17 * U)
    // the target: a band as wide as the limit, where the strip has to be at each moment
    const band = (a, b) => { g.beginPath(); for (let k = a; k <= b; k += 2) g.lineTo(X(orbit[(k % N + N) % N][0] - LOCK), Y(k)); for (let k = b; k >= a; k -= 2) g.lineTo(X(orbit[(k % N + N) % N][0] + LOCK), Y(k)); g.closePath() }
    g.fillStyle = g.strokeStyle = col['on-tint']; g.lineWidth = 4; band(k0, k1); g.fill(); g.stroke()
    // one rule a beat
    g.strokeStyle = col.hair; g.lineWidth = 1; g.beginPath(); const words = []
    for (let n = Math.ceil(k0 / N); n * N <= k1; n++) if (n * N !== FREE) {
      const y = Math.round(Y(n * N)) + .5, b = n - FREE / N; g.moveTo(L, y); g.lineTo(R, y)
      if (b > 0) words.push([b === 1 ? '1 beat' : `${b} beats`, L + 12, y - 8, col.soft, 'left', false])
    }
    g.stroke()
    const mark = (k, text, c, dx = 12) => {
      const y = Y(k); if (y < m.arm || y > m.base + 24) return
      g.fillStyle = c; g.fillRect(L, y - 1, 2 * half, 2); words.push([text, L + dx, y - 8, c])
    }
    mark(FREE, names.takes, col.ink); if (t.lost) mark(t.lost, 'off target', col.ink, m.phone ? 84 : 96)
    for (const w of words) if (w[2] > m.arm + 16) say(...w)
    // pushes left on the paper, one line every 8 steps, same scale as the arrow
    const from = Math.max(0, hist.length - 1 - (last.k - k0))
    g.strokeStyle = col.hair; g.lineWidth = 1; g.beginPath()
    for (let i = from; i < hist.length - 1; i++) { const h = hist[i]; if (h.k % 8 === 0 && Math.abs(h.u) > .01) { g.moveTo(X(h.x), Y(h.k)); g.lineTo(X(h.x) + h.u * m.push, Y(h.k)) } }
    g.stroke()
    if (ghost) {
      g.strokeStyle = col.soft; g.lineWidth = 1.5; g.beginPath(); let e = null
      for (const h of ghost) if (h.k >= Math.max(k0, FREE) && h.k <= now) { g.lineTo(X(h.x), Y(h.k)); e = h }
      g.stroke(); if (e) { const y = Y(e.k); g.fillStyle = col.soft; g.beginPath(); g.arc(X(e.x), y, 4, 0, 7); g.fill(); if (now - e.k > 3 || Math.abs(e.x - last.x) > .1) say('you', X(e.x), y + 22, col.ink, 'center') }
    }
    // the strip's own trace: blue while held, red once it is off
    const x = lerp(prev.x, last.x, frac), tint = last.on ? col.on : col.off
    g.lineWidth = 2.5; let on = null
    for (let i = from; i < hist.length - 1; i++) {
      const h = hist[i], y = Y(h.k)
      if (h.on !== on) { if (on !== null) { g.lineTo(X(h.x), y); g.stroke() } on = h.on; g.strokeStyle = on ? col.on : col.off; g.beginPath() }
      g.lineTo(X(h.x), y)
    }
    g.lineTo(X(x), tip); g.stroke()
    // the paper comes out from under the arm and runs into the base
    for (const [y, h] of [[m.arm, 18], [m.base, -10]]) { const f = g.createLinearGradient(0, y, 0, y + h); f.addColorStop(0, 'rgba(20,34,45,.22)'); f.addColorStop(1, 'rgba(20,34,45,0)'); g.fillStyle = f; g.fillRect(L, Math.min(y, y + h), 2 * half, Math.abs(h)) }
    g.restore()
    // arm, clamp, base
    this.metal(m.phone ? 0 : L - 24, 0, m.phone ? m.W : 2 * half + 58 + m.post, m.arm)
    this.metal(m.phone ? 0 : L - 24, m.base, (m.phone ? m.W : R + 34 + m.post + 16) - (m.phone ? 0 : L - 24), m.H - m.base)
    g.fillStyle = col.magnet; g.fillRect(cx - .17 * U, m.arm, .34 * U, m.top - m.arm); g.fillStyle = '#28323A'; g.fillRect(cx - 5, m.arm, 10, m.top - m.arm)
    g.fillStyle = '#C2C9CC'; g.fillRect(cx - .17 * U - 16, m.arm + 6, 16, m.top - m.arm - 12)      // two jaws and the screw that closes them
    // the strip: clamped at the top, bent by the position of its end
    const strip = (w, c) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let i = 0; i <= 32; i++) { const s = i / 32; g.lineTo(X(x * s * s * (3 - s) / 2), lerp(m.top, tip, s)) } g.stroke() }
    strip(m.phone ? 6 : 8, tint)
    // the push
    const u = last.u * m.push
    if (Math.abs(u) > 2) {
      const d = Math.sign(u), x0 = X(x) + 7 * d, x1 = x0 + u, hd = Math.min(12, Math.abs(u))
      g.strokeStyle = g.fillStyle = col.ink; g.lineWidth = 4; g.beginPath(); g.moveTo(x0, tip); g.lineTo(x1 - d * hd * .8, tip); g.stroke()
      g.beginPath(); g.moveTo(x1, tip); g.lineTo(x1 - d * hd, tip - 7); g.lineTo(x1 - d * hd, tip + 7); g.fill()
    }
    // direct labels
    say('magnet', X(-1), tip + .26 * U + 20, col.soft, 'center')
    g.save(); g.beginPath(); g.rect(L, m.arm, 2 * half, tip - m.arm); g.clip(); g.textAlign = 'left'      // beside the outer turn of the path, as it comes down
    for (let k = Math.ceil((now - this.turn) / N) * N + this.turn; k < k1; k += N) g.fillText('target', X(orbit[this.turn][0] + LOCK) + 6, Y(k) + 5)
    g.restore()
  }
}
