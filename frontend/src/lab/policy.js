// CPU copies of the GPU control laws, used only to draw the force field overlay.
const tanh = Math.tanh

export function sacForce(w, umax, x, v, phase, xs, vs) {
  const o = [x, v, Math.sin(phase), Math.cos(phase), x - xs, v - vs]
  const h1 = w.W1.map((row, j) => tanh(row.reduce((s, wi, i) => s + wi * o[i], w.b1[j])))
  const h2 = w.W2.map((row, j) => tanh(row.reduce((s, wi, i) => s + wi * h1[i], w.b2[j])))
  return umax * tanh(w.W3[0].reduce((s, wi, i) => s + wi * h2[i], w.b3[0]))
}

export function lqrForce(orb, umax, k, x, v) {
  const i = k % orb.samples.length
  const [xs, vs] = orb.samples[i], [k1, k2] = orb.lqr_K[i]
  return Math.max(-umax, Math.min(umax, -(k1 * (x - xs) + k2 * (v - vs))))
}
