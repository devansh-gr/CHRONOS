// Path tracer that bakes the rig (not the strip) in oblique parallel projection, so x on screen is x in the equation.
// usage: bake SPRITE(rigL|rigR|rigP|disc|yoke|pin) PX_PER_UNIT SPP OUT.pam     background = premultiplied alpha, shadows = black alpha
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <thread>
#include <atomic>
#include <vector>
#include <algorithm>
using namespace std;
struct V{float x,y,z;};
static V operator+(V a,V b){return{a.x+b.x,a.y+b.y,a.z+b.z};} static V operator-(V a,V b){return{a.x-b.x,a.y-b.y,a.z-b.z};}
static V operator*(V a,float s){return{a.x*s,a.y*s,a.z*s};} static V operator*(V a,V b){return{a.x*b.x,a.y*b.y,a.z*b.z};}
static float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;} static V norm(V a){return a*(1/sqrtf(dot(a,a)));}
static V cross(V a,V b){return{a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
static float cl(float v,float a,float b){return v<a?a:v>b?b:v;} static float ss(float a,float b,float x){x=cl((x-a)/(b-a),0,1);return x*x*(3-2*x);}
struct R{unsigned s;float operator()(){s^=s<<13;s^=s>>17;s^=s<<5;return (s>>8)*(1.f/16777216);}};
const float KX=.40f,KY=.30f,L=3.6f,ZS=-.8f,BASE=.26f,GAP=.72f;    // must match scene.js
const float PC=1.95f;   // phone frame: strips this far left and right of the post
const float WALL=-5.2f,CYC=2.f;
enum{BG,ALU,BLACK,MAG,STEEL,BASEM,FACE};
static float box(V p,V c,V h,float r){V q={fabsf(p.x-c.x)-h.x+r,fabsf(p.y-c.y)-h.y+r,fabsf(p.z-c.z)-h.z+r};
  V m={max(q.x,0.f),max(q.y,0.f),max(q.z,0.f)};return sqrtf(dot(m,m))+min(max(q.x,max(q.y,q.z)),0.f)-r;}
static float cyl(float a,float b,float h,float R_,float H,float r){float dx=hypotf(a,b)-R_+r,dy=fabsf(h)-H+r;return min(max(dx,dy),0.f)+hypotf(max(dx,0.f),max(dy,0.f))-r;}
static float r2(float x,float y,float cx,float cy,float hx,float hy,float r){float qx=fabsf(x-cx)-hx+r,qy=fabsf(y-cy)-hy+r;return hypotf(max(qx,0.f),max(qy,0.f))+min(max(qx,qy),0.f)-r;}
static int SP; static float MIR=1;
static float map(V p,int&m){
  float d=1e9;auto add=[&](float e,int k){if(e<d){d=e;m=k;}};
  if(SP==0){ p.x*=MIR;
    add(box(p,{.32f,BASE/2,-.8f},{2.27f,BASE/2,.8f},.035f),BASEM);
    float top=BASE+GAP+L;
    // C frame cut from one plate: post, arm, filleted inner corner
    float a=r2(p.x,p.y,2.3f,(BASE+top+.60f)/2,.14f,(top+.60f-BASE)/2,.06f),b=r2(p.x,p.y,1.02f,top+.46f,1.42f,.14f,.06f);
    float k=.42f,h=max(k-fabsf(a-b),0.f)/k,e=min(a,b)-h*h*k*.25f; float ez=fabsf(p.z-ZS)-.24f;
    e=min(max(e,ez),0.f)+hypotf(max(e+.02f,0.f),max(ez+.02f,0.f))-(e>-.02f||ez>-.02f?.02f:0);
    add(e,ALU);
    add(box(p,{2.3f,BASE+.05f,ZS},{.24f,.05f,.40f},.02f),ALU);
    for(float z:{-.46f,-1.14f}) add(cyl(p.x-2.3f,p.z-z,p.y-BASE-.13f,.065f,.05f,.012f),BLACK);
    // clamp jaws either side of the strip, thumb screw
    add(box(p,{-.165f*1,top+.16f,ZS},{.15f,.17f,.3f},.02f),BLACK); add(box(p,{.165f,top+.16f,ZS},{.15f,.17f,.3f},.02f),BLACK);
    add(cyl(p.y-top-.16f,p.z-ZS,p.x+.36f,.045f,.12f,.01f),STEEL);
    float an=atan2f(p.y-top-.16f,p.z-ZS); add((cyl(p.y-top-.16f,p.z-ZS,p.x+.53f,.135f+.006f*sinf(an*28),.075f,.02f))*.8f,STEEL);
    for(float x:{-1.f,1.f}) add(cyl(p.x-x,p.z-ZS,p.y-BASE-.125f,.5f,.125f,.03f),MAG);
    // hub where the drive rod meets the post
    add(cyl(p.y-.95f,p.z-ZS,p.x-2.47f,.11f,.05f,.015f),BLACK);
  }else if(SP==4){ // phone: both strips on one T frame, strips at x = +-PC
    add(box(p,{0,BASE/2,-.8f},{PC+1.58f,BASE/2,.8f},.035f),BASEM);
    float top=BASE+GAP+L;
    float a=r2(p.x,p.y,0,(BASE+top+.60f)/2,.16f,(top+.60f-BASE)/2,.06f),b=r2(p.x,p.y,0,top+.46f,PC+.42f,.14f,.06f);
    float k=.42f,h=max(k-fabsf(a-b),0.f)/k,e=min(a,b)-h*h*k*.25f; float ez=fabsf(p.z-ZS)-.24f;
    e=min(max(e,ez),0.f)+hypotf(max(e+.02f,0.f),max(ez+.02f,0.f))-(e>-.02f||ez>-.02f?.02f:0);
    add(e,ALU);
    add(box(p,{0,BASE+.05f,ZS},{.26f,.05f,.40f},.02f),ALU);
    for(float z:{-.46f,-1.14f}) add(cyl(p.x,p.z-z,p.y-BASE-.13f,.065f,.05f,.012f),BLACK);
    for(float g:{-1.f,1.f}){ float x=(p.x-g*PC)*g; V q={x,p.y,p.z};   // clamps, thumb screws outward
      add(box(q,{-.165f,top+.16f,ZS},{.15f,.17f,.3f},.02f),BLACK); add(box(q,{.165f,top+.16f,ZS},{.15f,.17f,.3f},.02f),BLACK);
      add(cyl(p.y-top-.16f,p.z-ZS,x-.36f,.045f,.12f,.01f),STEEL);
      float an=atan2f(p.y-top-.16f,p.z-ZS); add((cyl(p.y-top-.16f,p.z-ZS,x-.53f,.135f+.006f*sinf(an*28),.075f,.02f))*.8f,STEEL);
      for(float m:{-1.f,1.f}) add(cyl(x-m,p.z-ZS,p.y-BASE-.125f,.5f,.125f,.03f),MAG); }
  }else if(SP==1){ // motor stand and disc
    add(box(p,{0,.05f,-1.25f},{.62f,.05f,.42f},.02f),ALU);
    add(box(p,{0,.5f,-1.4f},{.3f,.5f,.16f},.05f),ALU);
    add(cyl(p.x,p.y-.95f,p.z+1.4f,.42f,.22f,.05f),ALU);
    add(cyl(p.x,p.y-.95f,p.z+1.06f,.5f,.06f,.02f),FACE);
  }else if(SP==2){ // yoke: slotted plate on the two rods
    float o=r2(p.x,p.y,0,.95f,.17f,.40f,.09f),i=r2(p.x,p.y,0,.95f,.062f,.27f,.062f),e=max(max(o,-i),fabsf(p.z-ZS)-.045f);
    add(e,ALU);
    add(cyl(p.y-.95f,p.z-ZS,fabsf(p.x)-.65f,.05f,.51f,.01f),STEEL);
  }else add(cyl(p.x,p.y-.95f,p.z-ZS,.058f,.10f,.015f),MAG);
  return d;}
static float bgd(V p){ // floor sweeping up into the wall
  float a=p.y,b=p.z-WALL; if(a<CYC&&b<CYC) return CYC-hypotf(CYC-a,CYC-b); return min(a,b);}
static V bgn(V p){float a=p.y,b=p.z-WALL; if(a<CYC&&b<CYC)return norm({0,CYC-a,CYC-b}); return a<b?V{0,1,0}:V{0,0,1};}
static V BC={.86f,.88f,.885f};
static const V KC=norm({-.46f,.86f,.60f}); static V KU=norm(cross({0,1,0},KC)),KV=cross(KC,KU);
static V env(V o,V d,bool key){ d=norm(d+V{o.x,o.y-3.f,o.z}*.11f);  // finite studio: reflections slide along flat faces

  float t=.42f+.35f*ss(-.2f,1,d.y); V c={t,t*1.01f,t*1.03f};
  c=c*(1.5f-1.15f*ss(.55f,.8f,d.z)*ss(.12f,-.62f,d.y));                       // dark card in front, gives metal an edge
  c=c+V{1,1,1}*(1.5f*ss(.62f,.72f,d.x)*ss(-.1f,.1f,d.z));                 // strip light, right
  if(key){float k=dot(d,KC);if(k>0){float u=dot(d,KU)/k,v=dot(d,KV)/k;c=c+V{1,.99f,.97f}*(5.5f*ss(.40f,.34f,fabsf(u))*ss(.52f,.45f,fabsf(v)));}}
  return c;}
static bool march(V o,V d,float tmax,V&p,int&m,bool&bg,bool first){
  float t=0;for(int i=0;i<220&&t<tmax;i++){p=o+d*t;int k=0;float e=map(p,k),b=bgd(p); if(!first&&d.z>0&&p.z>.45f)b=1;   // the bench ends in front of the rig
   
    if(e<.0006f){m=k;bg=false;return true;} if(b<.0006f){m=BG;bg=true;return true;} t+=max(min(e,b)*.92f,.0004f);} return false;}
static bool occ(V o,V d){float t=0;for(int i=0;i<160&&t<9;i++){int k;float e=map(o+d*t,k);if(e<.0006f)return true;t+=max(e*.95f,.001f);}return false;}
static V nrm(V p){int k;float e=.0008f;return norm({map({p.x+e,p.y,p.z},k)-map({p.x-e,p.y,p.z},k),map({p.x,p.y+e,p.z},k)-map({p.x,p.y-e,p.z},k),map({p.x,p.y,p.z+e},k)-map({p.x,p.y,p.z-e},k)});}
static void basis(V n,V&t,V&b){t=fabsf(n.y)<.9f?norm(cross({0,1,0},n)):norm(cross({1,0,0},n));b=cross(n,t);}
static V cosd(V n,R&r){float u=r(),a=6.2831853f*r(),s=sqrtf(u);V t,b;basis(n,t,b);return norm(t*(s*cosf(a))+b*(s*sinf(a))+n*sqrtf(max(0.f,1-u)));}
static V keyd(R&r){return norm(KC+KU*((r()*2-1)*.37f)+KV*((r()*2-1)*.48f));}
const float KE=1.15f;
static float bglight(V p,V n,R&r,float&ref){ // irradiance on the backdrop, with and without the rig
  V k=keyd(r),d=cosd(n,r);float a=max(0.f,dot(k,n))*KE,e=.55f;V o=p+n*.004f;ref=a+e;return (a>0&&!occ(o,k)?a:0)+(occ(o,d)?e*.22f:e);}
static V trace(V o,V d,R&r,float&T){
  V thr={1,1,1},L_={0,0,0};T=0;bool spec=true;
  for(int b=0;b<5;b++){V p;int m=0;bool bg;
    if(!march(o,d,30,p,m,bg,b==0)){L_=L_+thr*env(o,d,spec);return L_;}
    if(bg){float ref,l=bglight(p,bgn(p),r,ref);if(b==0){T=l;return{ref,0,0};} L_=L_+thr*BC*(l/ref);return L_;}
    V n=nrm(p);if(dot(n,d)>0)n=n*-1;V q=p+n*.003f;
    V al;float metal=0,ro=.3f,f0=.04f;
    switch(m){case ALU:al={.80f,.81f,.82f};metal=1;ro=.30f;break;case BASEM:al={.62f,.645f,.66f};metal=1;ro=.34f;break;
      case STEEL:al={.70f,.70f,.70f};metal=1;ro=.16f;break;case FACE:al={.74f,.74f,.74f};metal=1;ro=.22f;break;
      case BLACK:al={.035f,.038f,.045f};ro=.28f;break;default:al={.045f,.060f,.072f};ro=.26f;}
    if(m==ALU||m==BASEM){float g=(sinf(p.x*911+p.y*733)*43758.5f);g-=floorf(g);n=norm(n+V{(g-.5f)*.02f,0,0});}
    if(m==FACE&&n.z>.9f){V rd=norm({p.x,p.y-.95f,.0001f});n=norm(n+rd*((r()-.5f)*.5f));} // turned face: anisotropic radial spread
    float c=max(0.f,-dot(d,n)),fr=f0+(1-f0)*powf(1-c,5);if(m==MAG)fr*=.5f;
    if(metal>0||r()<(fr=max(fr,.04f),fr*2>1?1:fr*2)){
      if(!(metal>0))thr=thr*(fr/min(1.f,fr*2));else thr=thr*(al+(V{1,1,1}-al)*powf(1-c,5));
      float u=r(),a2=ro*ro;a2*=a2;float ct=sqrtf((1-u)/(1+(a2-1)*u)),st=sqrtf(max(0.f,1-ct*ct)),ph=6.2831853f*r();V t,bb;basis(n,t,bb);
      V h=norm(t*(st*cosf(ph))+bb*(st*sinf(ph))+n*ct);d=norm(d-h*(2*dot(d,h)));if(dot(d,n)<=0)return L_;spec=true;
    }else{
      thr=thr*al*(1/(1-min(1.f,fr*2)));V k=keyd(r);float a=dot(k,n);if(a>0&&!occ(q,k))L_=L_+thr*V{1,.99f,.97f}*(a*KE*1.15f);
      d=cosd(n,r);spec=false;}
    o=q;}
  return L_;}
int main(int c,char**v){
  SP=!strcmp(v[1],"rigP")?4:!strncmp(v[1],"rig",3)?0:!strcmp(v[1],"disc")?1:!strcmp(v[1],"yoke")?2:3;MIR=!strcmp(v[1],"rigR")?-1:1;
  float S=atof(v[2]);int spp=atoi(v[3]);
  float x0,x1,y0,y1; if(SP==0){x0=-3.f;x1=5.f;y0=-.4f;y1=6.8f;}else if(SP==4){x0=-4.6f;x1=6.f;y0=-.4f;y1=6.8f;}else{x0=-1.8f;x1=2.6f;y0=-.4f;y1=2.f;}
  int W=lroundf((x1-x0)*S),H=lroundf((y1-y0)*S);vector<unsigned char>im(W*H*4);atomic<int>row{0};
  auto work=[&]{for(int j;(j=row++)<H;)for(int i=0;i<W;i++){R r{(unsigned)(j*W+i)*2654435761u+12345u|1u};for(int q=0;q<4;q++)r();
    V sum={0,0,0};float cov=0,tl=0,tr=0;
    for(int s=0;s<spp;s++){float X=x0+(i+r())/S,Y=y1-(j+r())/S;V d=norm({-KX,-KY,-1});V o=V{X,Y,0}-d*2.2f; // image plane at z=0
      float T;V l=trace(o,d,r,T);
      if(T>0){tl+=T;tr+=l.x;}else{cov++;l={min(l.x,6.f),min(l.y,6.f),min(l.z,6.f)};sum=sum+l;}}
    float a=cov/spp,t=tr>0?min(1.f,tl/tr):1; float A=1-(1-a)*t; 
    auto tm=[](float x){x*=.92f;return powf(cl(x*(1+x/9.f)/(1+x*.62f)*1.12f,0,1),1/2.2f);};
    V col=cov>0?sum*(1/cov):V{0,0,0};float k=A>0?a/A:0; unsigned char*o=&im[(j*W+i)*4];
    auto dt=[&](float x){return (unsigned char)cl(x*255+r(),0,255);};
    o[0]=dt(tm(col.x)*k);o[1]=dt(tm(col.y)*k);o[2]=dt(tm(col.z)*k);o[3]=dt(A);}};
  vector<thread>th;for(int i=0;i<9;i++)th.emplace_back(work);for(auto&t:th)t.join();
  FILE*f=fopen(v[4],"wb");fprintf(f,"P7\nWIDTH %d\nHEIGHT %d\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n",W,H);fwrite(im.data(),1,im.size(),f);fclose(f);printf("%dx%d\n",W,H);}
