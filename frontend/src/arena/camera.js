// Column-major 4x4 helpers.
export function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s } return o }
export function invert(m) {
  const a = Array.from({ length: 4 }, (_, r) => [...Array.from({ length: 4 }, (_, c) => m[c * 4 + r]), ...Array.from({ length: 4 }, (_, c) => +(c === r))])
  for (let i = 0; i < 4; i++) {
    let p = i; for (let r = i + 1; r < 4; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r
    ;[a[i], a[p]] = [a[p], a[i]]
    const d = a[i][i]; for (let c = 0; c < 8; c++) a[i][c] /= d
    for (let r = 0; r < 4; r++) if (r !== i) { const f = a[r][i]; for (let c = 0; c < 8; c++) a[r][c] -= f * a[i][c] }
  }
  const o = new Float32Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = a[r][c + 4]; return o
}
// tilt: 0 = straight down, PI/2 = edge on. The camera looks at the origin from the -Y side.
export function camera(aspect, tilt = 0.75, dist = 3.1, fov = 0.62) {
  const eye = [0, -dist * Math.sin(tilt), dist * Math.cos(tilt)]
  const f = eye.map(v => -v / dist), r = [1, 0, 0]
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const view = new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, eye), -dot(u, eye), dot(f, eye), 1])
  const s = 1 / Math.tan(fov / 2), n = 0.05, z = 20
  const proj = new Float32Array([s / aspect, 0, 0, 0, 0, s, 0, 0, 0, 0, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0])
  const vp = mul(proj, view)
  return { vp, inv: invert(vp), eye }
}
export function project(vp, X, Y, Z = 0) {
  const c = i => vp[i] * X + vp[4 + i] * Y + vp[8 + i] * Z + vp[12 + i], w = c(3)
  return [c(0) / w, c(1) / w]   // clip space
}
