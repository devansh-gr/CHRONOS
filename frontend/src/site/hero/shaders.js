// Geometry in units of x, shared with bake/bake.cpp. Proportions follow the 2014 rebuild of the Moon-Holmes rig (Tam and Holmes).
export const KX = 0.40, KY = 0.30, L = 3.6, BASE = 0.26, GAP = 0.72, TOP = BASE + GAP + L, ZS = -0.8, WID = 0.356
export const BINS = 512, XR = 2.0, RING = 64, ROWS = 512, SEG = 26, BLADES = 220, PENS = 1024
const f = v => v.toFixed(4), COUNT = 65536

export const H = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n'
const QUAD = H + 'uniform vec4 uR; out vec2 q; void main(){ q=vec2(gl_VertexID&1,gl_VertexID>>1); vec2 p=mix(uR.xy,uR.zw,q); gl_Position=vec4(p*2.-1.,0,1); }'
const COL = 'const vec3 ON=vec3(.086,.216,.620), OFF=vec3(.851,.227,.169), MAG=vec3(.227,.267,.294), PAPER=vec3(.969,.976,.976);\n'
const HELD = 'const float HOLD=1280.;\n'   // 5 beats of 256 steps inside the target

// End-loaded cantilever, slope zero at the clamp; the tip rises so the strip keeps its length. c runs across the strip, pad widens it (in x at the tip, and in px).
const CURVE = `vec2 p=vec2(x*s*s*(3.-s)*.5, ${f(TOP)}-(s*${f(L)}-x*x/${f(2 * L)}*s*s*s*(3.-2.25*s+.45*s*s)));
  float th=x/${f(L)}*(3.*s-1.5*s*s); vec2 T=normalize(vec2(th,-1.)), W=vec2(${f(WID * KX)},${f(WID * KY)}); float w=abs(T.x*W.y-T.y*W.x)*uPx;`
const PLACE = 'gl_Position=vec4((p-uW.xy)/(uW.zw-uW.xy)*2.-1.,0,1);'

export const SOURCES = {
  // All 65,536 tips into 512 position bins, held and not held counted apart (spread over many rows: half floats count exactly, and no pixel is hit 65,536 times), then summed into one row of a ring.
  SPLAT: [H + HELD + `uniform sampler2D uA,uB; uniform float uF; out vec4 o;
void main(){ ivec2 t=ivec2(gl_VertexID&255,gl_VertexID>>8); vec4 n=texelFetch(uB,t,0); float x=mix(texelFetch(uA,t,0).x,n.x,uF);
  float b=clamp((x/${f(XR)}*.5+.5)*${BINS}.,0.,${BINS - 1}.99), r=fract(b); o=n.z>=HOLD?vec4(0,0,1,r):vec4(1,r,0,0); gl_PointSize=1.;
  gl_Position=vec4((floor(b)+.5)/${BINS}.*2.-1.,(float(gl_VertexID&${ROWS - 1})+.5)/${ROWS}.*2.-1.,0,1); }`, 'in vec4 o; out vec4 c; void main(){ c=o; }'],
  SUM: [QUAD, `uniform sampler2D uH; out vec4 c; void main(){ vec4 s=vec4(0); for(int i=0;i<${ROWS};i++) s+=texelFetch(uH,ivec2(int(gl_FragCoord.x),i),0); c=s/${COUNT}.; }`],
  // One steel strip per occupied bin and class, weighted by how many states are there. Writes (not held, held, shade, place across the strip).
  STRIP: [H + `uniform sampler2D uD; uniform int uRow,uN; uniform vec4 uW; uniform float uPx; out float vS,vD,vT,vE; flat out float vG,vH;
void main(){ int b=gl_InstanceID>>1; bool on=(gl_InstanceID&1)==1; vec2 h=vec2(0); for(int i=0;i<uN;i++){ vec4 r=texelFetch(uD,ivec2(b,(uRow-i+${RING})%${RING}),0); h+=on?r.zw:r.xy; }
  if(h.x<=0.){ gl_Position=vec4(2,2,2,1); return; }
  float x=((float(b)+h.y/h.x)/${BINS}.*2.-1.)*${f(XR)}; vG=h.x/float(uN); vH=on?1.:0.;
  float s=float(gl_VertexID>>1)/${SEG}., c=float(gl_VertexID&1); ${CURVE} float e=1./w; c=mix(-e,1.+e,c); vD=c*w; vE=w; p+=W*c; vS=s; vT=th; ${PLACE} }`,
  `in float vS,vD,vT,vE; flat in float vG,vH; uniform float uEdge; out vec4 o;
void main(){ float a=clamp(vD+.5,0.,1.)*clamp(vE-vD+.5,0.,1.), r=vT*2.2+vS*.55;             // r: where this bit of the bend points in the studio
  float sh=mix(.72,1.03,smoothstep(-.6,1.1,r))+.42*exp(-pow((r-.45)/.20,2.))+.22*exp(-pow((r+.55)/.22,2.));
  sh=mix(1.85,sh,smoothstep(uEdge-.5,uEdge+.5,vD));                                        // cut front edge of the strip
  o=vec4(1.-vH,vH,sh,clamp(vD/vE,0.,1.))*a*vG; }`],
  // The same states as separate strips, so a fan reads as many strips and not as cloth. Every 297th state. Equal weight each, red or blue by its own state.
  BLADE: [H + HELD + `uniform sampler2D uA,uB; uniform float uF,uPx; uniform vec4 uW; out float vD,vE,vS; flat out float vH;
void main(){ int id=gl_InstanceID*${Math.floor(COUNT / BLADES)}+3; ivec2 t=ivec2(id&255,id>>8); vec4 n=texelFetch(uB,t,0); float x=mix(texelFetch(uA,t,0).x,n.x,uF); vH=n.z>=HOLD?1.:0.;
  float s=float(gl_VertexID>>1)/${SEG}., c=float(gl_VertexID&1); ${CURVE} float e=1./w; c=mix(-e,1.+e,c); vD=c*w; vE=w; p+=W*c; vS=s; ${PLACE} }`,
  COL + `in float vD,vE,vS; flat in float vH; uniform float uEdge; out vec4 o;
void main(){ float a=clamp(vD+.5,0.,1.)*clamp(vE-vD+.5,0.,1.), n=1.-smoothstep(uEdge-.5,uEdge+.5,vD), f=smoothstep(vE-uEdge*.8-.5,vE-uEdge*.8+.5,vD); vec3 b=vH>.5?ON:OFF;
  vec4 c=vec4(b,1.)*.30; c=mix(c,vec4(b*.72,1.)*.72,f); c=mix(c,vec4(mix(b,vec3(1),.72),1.)*.75,n); o=c*a*smoothstep(0.,.25,vS); }`],
  // The target: the strip exactly on the orbit, widened by the 0.05 limit on each side at the tip.
  GHOST: [H + `uniform vec4 uW; uniform float uPx,uX,uPad; out float vC,vE,vY;
void main(){ float x=uX, s=float(gl_VertexID>>1)/${SEG}.*1.012, c=float(gl_VertexID&1); ${CURVE} float k=c*2.-1., g=.05*s*s*(3.-s)*.5+uPad/uPx; p+=W*c; p.x+=k*g; vE=w+2.*g*uPx; vC=c*vE; vY=(1.012-s)*${f(L)}*uPx; ${PLACE} }`,
  COL + `in float vC,vE,vY; uniform vec2 uA; uniform float uLine; out vec4 o; void main(){ float e=min(min(vC,vE-vC),vY), l=1.-smoothstep(uLine-.5,uLine+.5,e), h=(1.-smoothstep(uLine*1.6-.5,uLine*1.6+.5,e))*(1.-l)*.7*uA.y; float a=max(mix(uA.x,uA.y,l),h)*clamp(e+.5,0.,1.); o=vec4(mix(mix(MAG,vec3(.078,.133,.176),uA.y),PAPER,h>.0&&l<.5?1.:0.)*a,a); }`],
  // Chart recorder: every tip draws its own line, x across and time down. Red channel not held, green channel held.
  PEN: [H + HELD + `uniform sampler2D uA,uB; uniform vec4 uP; uniform vec2 uS; out float vD; flat out float vH;
void main(){ int id=gl_InstanceID*${COUNT / PENS}+7; ivec2 t=ivec2(id&255,id>>8); vec4 e=texelFetch(uB,t,0); vH=e.z>=HOLD?1.:0.; vec2 a=vec2(uP.x+texelFetch(uA,t,0).x*uP.y,uP.z), b=vec2(uP.x+e.x*uP.y,uP.z+uP.w);
  vec2 d=normalize(b-a), n=vec2(-d.y,d.x); float k=float(gl_VertexID&1)*2.-1.; vD=k*3.4; vec2 p=((gl_VertexID>>1)==0?a:b)+n*k*3.4; gl_Position=vec4(p/uS*2.-1.,0,1); }`,
  `in float vD; flat in float vH; uniform float uT; out vec4 o; void main(){ o=vec4(1.-vH,vH,0,0)*clamp(uT+.5-abs(vD),0.,1.)/${PENS}.; }`],
  // One beat of the target path, as a repeating tile for the paper.
  TRACK: [H + `uniform sampler2D uO; uniform vec4 uP; uniform vec2 uS; uniform float uHalf; out vec2 vP; flat out vec2 vA,vB;
void main(){ int i=gl_InstanceID; vec2 a=vec2(uP.x+texelFetch(uO,ivec2((i*4)&255,0),0).x*uP.y,uP.z+float(i)/64.*uP.w), b=vec2(uP.x+texelFetch(uO,ivec2((i*4+4)&255,0),0).x*uP.y,uP.z+float(i+1)/64.*uP.w);
  vec2 d=normalize(b-a), n=vec2(-d.y,d.x); float R=uHalf+2.; vP=((gl_VertexID>>1)==0?a-d*R:b+d*R)+n*(float(gl_VertexID&1)*2.-1.)*R; vA=a; vB=b; gl_Position=vec4(vP/uS*2.-1.,0,1); }`,
  `in vec2 vP; flat in vec2 vA,vB; uniform float uHalf; out vec4 o; void main(){ vec2 d=vB-vA; float h=clamp(dot(vP-vA,d)/dot(d,d),0.,1.); o=vec4(clamp(uHalf+.5-length(vP-vA-d*h),0.,1.)); }`],
  SPRITE: [QUAD, `in vec2 q; uniform sampler2D uT; out vec4 o; void main(){ vec2 e=smoothstep(vec2(0),vec2(.14,.06),q)*smoothstep(vec2(0),vec2(.30,.30),1.-q); o=texture(uT,vec2(q.x,1.-q.y)); o*=o.a>.97?1.:e.x*e.y; }`],
  SHADE: [QUAD, `in vec2 q; uniform sampler2D uT; uniform float uL; out vec4 o; void main(){ float a=0.; for(int i=0;i<16;i++){ float r=sqrt((float(i)+.5)/16.)*.10, g=float(i)*2.39996; vec2 h=textureLod(uT,q+r*vec2(cos(g),sin(g)),uL).rg; a+=h.r+h.g; } a/=16.; o=vec4(0,0,0,.12*(1.-exp(-9.*a))*smoothstep(0.,.15,q.y)*smoothstep(1.,.62,q.y)); }`],
  // Where held and not-held strips hang in the same place they lie side by side, blue taking the held share of the width: no mixed colour, and 5% held looks 5% blue.
  EXPOSE: [QUAD, COL + `in vec2 q; uniform sampler2D uT,uB; out vec4 o; void main(){ vec4 c=texture(uT,q), b=texture(uB,q); float t=c.r+c.g, a=1.-exp(-9.*t); vec4 m=vec4(0);
  if(t>0.){ float w=fwidth(c.a/t)+1e-4, on=c.g/t, k=on>.995?1.:on<.005?0.:smoothstep(-w,w,on-c.a/t), sh=c.b/t; vec3 u=mix(OFF,ON,k); u=mix(u*min(sh,1.),vec3(.95,.96,.97),clamp(sh-1.,0.,1.)); m=vec4(u*a,a); }
  b*=1.-.95*smoothstep(.55,.95,a); o=b+m*(1.-b.a); }`],
  PAPER: [QUAD, COL + `in vec2 q; uniform sampler2D uT,uG; uniform vec2 uZ; uniform float uTau,uAdv,uMid,uU,uAhead,uPx; out vec4 o;
void main(){ float d=(1.-q.y)*uZ.y-uAhead, x=(q.x*uZ.x-uMid)/uU, tau=uTau-d/uAdv; vec3 c=PAPER;
  c=mix(c,MAG,.30*(1.-smoothstep(.5*uPx-.5,.5*uPx+.5,min(abs(x-1.),abs(x+1.))*uU)));             // the two magnets
  c=mix(c,MAG,.20*(1.-smoothstep(.5*uPx-.5,.5*uPx+.5,abs(fract(tau/32.+.5)-.5)*32.*uAdv)));        // one rule per beat
  c=mix(c,MAG,.27*texture(uG,vec2(q.x,tau/32.)).r);                                              // the target path
  if(d>0.&&tau>0.){ vec2 h=texture(uT,vec2(q.x,tau*uAdv/float(textureSize(uT,0).y))).rg; float t=h.r+h.g, ink=log(1.+3000.*t)/log(3001.);
    if(t>0.){ float on=h.g/t, k=on>.995?1.:on<.005?0.:step(fract((q.x*uZ.x+d)/(5.*uPx)),on); c=mix(c,mix(OFF,ON,k),smoothstep(0.,.62,ink)); } }
  c=mix(c,MAG,1.-smoothstep(.75*uPx-.5,.75*uPx+.5,abs(d)));                                      // now: where the pens touch
  o=vec4(c,1); }`],
  FILL: [QUAD, 'uniform vec4 uC; out vec4 o; void main(){ o=uC; }'],
}
