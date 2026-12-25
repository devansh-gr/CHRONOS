// GLSL ES 3.00. Every step uses the same RK4 as the Python engine: h = T/256, u held constant over a step,
// forcing phase taken from the integer step index so the stroboscopic section is exact.

export const QUAD_VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`

export const STEP_FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
uniform sampler2D uState;
uniform sampler2D uOrbit;        // L x 1: (x*, v*, k1, k2)
uniform sampler2DArray uHist;    // previous delay window, 4 steps per texel
uniform int uL;                  // orbit samples (256 * period)
uniform int uKo;                 // k mod L at the first step of this draw
uniform int uKp;                 // k mod 256
uniform int uSlot;               // k mod D (Pyragas delay D = 256 * period)
uniform uint uKn;                // k, for the noise hash
uniform int uMode;               // 0 none, 1 pyragas, 2 lqr, 3 sac, 4 hybrid (sac outside the Riccati ellipsoid, lqr inside)
uniform sampler2D uHyb;          // L x 2: row 0 (k1, k2, P11, P12), row 1 (P22) for the hybrid's LQR, P normalised
uniform float uR2in, uR2out;
uniform bool uHistReady;
uniform float uD, uA, uB, uG, uOmega, uH, uUmax, uSigma, uKp_gain, uTol;
uniform sampler2D uNet;          // actor weights, 345 x 1: W1 (64), b1 (8), W2 (256), b2 (8), W3 (8), b3. A texture, since phones may allow only 224 uniform vectors
vec4 net(int i) { return texelFetch(uNet, ivec2(i, 0), 0); }
layout(location = 0) out vec4 oState;
layout(location = 1) out vec4 oHist0;
layout(location = 2) out vec4 oHist1;

const float TAU = 6.283185307179586;

uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
float gauss(ivec2 p, uint k) {
  uvec3 r = pcg3d(uvec3(uint(p.x), uint(p.y), k));
  float u1 = max(float(r.x) / 4294967296.0, 1e-12), u2 = float(r.y) / 4294967296.0;
  return sqrt(-2.0 * log(u1)) * cos(TAU * u2);
}
float acc(float x, float v, float u, float phase) {
  return -uD * v - uA * x - uB * x * x * x + uG * cos(phase) + u;
}
float tanh_(float z) { float e = exp(-2.0 * abs(z)); return sign(z) * (1.0 - e) / (1.0 + e); }

float policy(vec4 o0, vec2 o1) {
  vec4 h1[8];
  for (int j = 0; j < 8; j++) {
    vec4 z;
    for (int c = 0; c < 4; c++) {
      int r = (j * 4 + c) * 2;
      z[c] = dot(net(r), o0) + dot(net(r + 1).xy, o1);
    }
    z += net(64 + j);
    h1[j] = vec4(tanh_(z.x), tanh_(z.y), tanh_(z.z), tanh_(z.w));
  }
  vec4 h2[8];
  for (int j = 0; j < 8; j++) {
    vec4 z;
    for (int c = 0; c < 4; c++) {
      int r = (j * 4 + c) * 8;
      float s = 0.0;
      for (int k = 0; k < 8; k++) s += dot(net(72 + r + k), h1[k]);
      z[c] = s;
    }
    z += net(328 + j);
    h2[j] = vec4(tanh_(z.x), tanh_(z.y), tanh_(z.z), tanh_(z.w));
  }
  float s = net(344).x;
  for (int k = 0; k < 8; k++) s += dot(net(336 + k), h2[k]);
  return uUmax * tanh_(s);
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 st = texelFetch(uState, p, 0);
  float x = st.r, v = st.g, cap = st.b, flag = st.a;   // flag: hybrid handoff state (1 = LQR)
  float u = 0.0, usac = 0.0;
  float hv[8];
  if (uMode == 3 || uMode == 4) {
    vec4 o = texelFetch(uOrbit, ivec2(uKo, 0), 0);
    float ph = TAU * float(uKp) / 256.0;
    usac = policy(vec4(x, v, sin(ph), cos(ph)), vec2(x - o.x, v - o.y));
    u = usac;
  }
  for (int i = 0; i < 8; i++) {
    int kp = (uKp + i) % 256;
    if (uMode == 4) {
      int j = (uKo + i) % uL;
      vec4 o = texelFetch(uOrbit, ivec2(j, 0), 0), h0 = texelFetch(uHyb, ivec2(j, 0), 0);
      float p22 = texelFetch(uHyb, ivec2(j, 1), 0).x;
      vec2 e = vec2(x - o.x, v - o.y);
      float lev = h0.z * e.x * e.x + 2.0 * h0.w * e.x * e.y + p22 * e.y * e.y;
      flag = (flag > 0.5 ? lev <= uR2out : lev <= uR2in) ? 1.0 : 0.0;
      u = flag > 0.5 ? clamp(-(h0.x * e.x + h0.y * e.y), -uUmax, uUmax) : usac;
    } else if (uMode == 2) {
      vec4 o = texelFetch(uOrbit, ivec2((uKo + i) % uL, 0), 0);
      u = clamp(-(o.z * (x - o.x) + o.w * (v - o.y)), -uUmax, uUmax);
    } else if (uMode == 1) {
      hv[i] = v;
      if (uHistReady) {
        int slot = uSlot + i;
        float vd = texelFetch(uHist, ivec3(p, slot / 4), 0)[slot % 4];
        u = clamp(uKp_gain * (vd - v), -uUmax, uUmax);
      } else u = 0.0;
    }
    float t0 = TAU * float(kp) / 256.0, th = TAU * (float(kp) + 0.5) / 256.0, t1 = TAU * (float(kp) + 1.0) / 256.0;
    float h = uH;
    float k1x = v,                 k1v = acc(x, v, u, t0);
    float k2x = v + 0.5 * h * k1v, k2v = acc(x + 0.5 * h * k1x, v + 0.5 * h * k1v, u, th);
    float k3x = v + 0.5 * h * k2v, k3v = acc(x + 0.5 * h * k2x, v + 0.5 * h * k2v, u, th);
    float k4x = v + h * k3v,       k4v = acc(x + h * k3x, v + h * k3v, u, t1);
    x += h / 6.0 * (k1x + 2.0 * k2x + 2.0 * k3x + k4x);
    v += h / 6.0 * (k1v + 2.0 * k2v + 2.0 * k3v + k4v);
    if (uSigma > 0.0) v += uSigma * sqrt(h) * gauss(p, uKn + uint(i));
    vec4 o = texelFetch(uOrbit, ivec2((uKo + i + 1) % uL, 0), 0);
    cap = length(vec2(x - o.x, v - o.y)) < uTol ? min(cap + 1.0, 1.0e7) : 0.0;
  }
  if (!(abs(x) < 50.0 && abs(v) < 50.0)) { x = 50.0; v = 50.0; cap = 0.0; }
  oState = vec4(x, v, cap, uMode == 4 ? flag : 0.0);
  oHist0 = vec4(hv[0], hv[1], hv[2], hv[3]);
  oHist1 = vec4(hv[4], hv[5], hv[6], hv[7]);
}`

export const POINTS_VS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uState;
uniform vec4 uView;     // x0, v0 (center) and sx, sv (clip units per phase unit)
uniform float uSize;
out float vCap;
out float vC;
void main() {
  ivec2 p = ivec2(gl_VertexID % 256, gl_VertexID / 256);
  vec4 s = texelFetch(uState, p, 0);
  vCap = s.b;
  vC = smoothstep(32.0, 256.0, s.b);
  gl_Position = vec4((s.r - uView.x) * uView.z, (s.g - uView.y) * uView.w, 0.0, 1.0);
  gl_PointSize = mix(uSize, uSize * 5.0, vC);   // captured states draw larger so the captured core reads at a glance
}`

// R: carbon (uncaptured), G: vermilion (captured, held >= 1 period), B: graphite ghost
export const POINTS_FS = `#version 300 es
precision highp float;
uniform float uWeight;
uniform bool uGhost;
uniform float uVermWeight;
in float vCap;
in float vC;
out vec4 o;
void main() {
  if (uGhost) { o = vec4(0.0, 0.0, uWeight, 0.0); return; }
  o = vec4((1.0 - vC) * uWeight, vC * uVermWeight, 0.0, 0.0);
}`

export const FADE_FS = `#version 300 es
precision highp float;
out vec4 o;
void main() { o = vec4(0.0); }`

const PALETTE = `
const vec3 PAPER = vec3(0.9020, 0.9176, 0.9216);   // --ground #E6EAEB
const vec3 HAIR  = vec3(0.7961, 0.8275, 0.8392);   // #CBD3D6
const vec3 OFF   = vec3(0.8510, 0.2275, 0.1686);   // --off #D93A2B, controlled and not on target
const vec3 ON    = vec3(0.0863, 0.2157, 0.6196);   // --on #16379E
const vec3 GHOST = vec3(0.5490, 0.6039, 0.6353);   // #8C9AA2, the uncontrolled copy
const vec3 LATE  = vec3(0.6275, 0.6902, 0.8627);   // #A0B0DC, on target only near the end
const vec3 NEVER = vec3(0.9529, 0.7843, 0.7373);   // #F3C8BC, a tint of --off
float hair(float q, float step_) {
  float d = abs(fract(q / step_ + 0.5) - 0.5) * step_;
  return 1.0 - smoothstep(0.0, fwidth(q) * 1.0, d);
}`

export const COMPOSITE_FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uAcc;
uniform vec4 uView;           // as POINTS_VS
uniform vec2 uRes;
uniform float uA, uB;
uniform vec3 uGain;           // carbon, vermilion, ghost ink gains
${PALETTE}
in vec2 vUv;
out vec4 o;
void main() {
  vec2 clip = vUv * 2.0 - 1.0;
  float x = clip.x / uView.z + uView.x, v = clip.y / uView.w + uView.y;
  vec3 c = PAPER;
  float g = max(hair(x, 0.5), hair(v, 0.5));
  float ax = max(1.0 - smoothstep(0.0, fwidth(x) * 1.2, abs(x)), 1.0 - smoothstep(0.0, fwidth(v) * 1.2, abs(v)));
  float E = 0.5 * v * v + 0.5 * uA * x * x + 0.25 * uB * x * x * x * x;
  float fe = fwidth(E);
  float e = hair(E, 0.25) * 0.5 * (1.0 - smoothstep(0.03, 0.09, fe));   // fade where contours crowd below a pixel
  c = mix(c, HAIR, max(max(g * 0.7, e), ax));
  vec4 a = texture(uAcc, vUv);
  c = mix(c, GHOST, 1.0 - exp(-uGain.z * a.b));
  c = mix(c, OFF, 1.0 - exp(-uGain.x * a.r));
  c = mix(c, ON, 1.0 - exp(-uGain.y * a.g));
  o = vec4(c, 1.0);
}`

// Basin of controllability: each texel of the 256x256 seed grid is one initial state on [-2, 2]^2.
export const BASIN_FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uLeft, uRight;
uniform vec4 uView;
uniform float uSplit;          // clip-space x of the divider; > 1 means single map
uniform float uElapsed;        // steps integrated
uniform float uHold;           // steps that a capture must be held
${PALETTE}
in vec2 vUv;
out vec4 o;
vec3 shade(vec4 s) {
  if (s.b < min(uHold, uElapsed) || s.b < 1.0) return NEVER;
  float tc = (uElapsed - s.b) / 256.0;                    // capture time in periods
  return mix(ON, LATE, smoothstep(0.0, 20.0, tc));
}
void main() {
  vec2 clip = vUv * 2.0 - 1.0;
  float x = clip.x / uView.z + uView.x, v = clip.y / uView.w + uView.y;
  vec3 c = PAPER;
  if (abs(x) < 2.0 && abs(v) < 2.0) {
    ivec2 q = clamp(ivec2((vec2(x, v) + 2.0) / 4.0 * 256.0), ivec2(0), ivec2(255));
    c = shade(clip.x < uSplit ? texelFetch(uLeft, q, 0) : texelFetch(uRight, q, 0));
  }
  float g = max(hair(x, 0.5), hair(v, 0.5));
  c = mix(c, HAIR, g * 0.35);
  o = vec4(c, 1.0);
}`
