import type { Pt } from "@motorprint/core";

export const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;

/**
 * The hand is one smooth solid built from the 21 tracked points, ray-marched per pixel and drawn as engraved lines:
 * dark lines on paper by day, lit lines on a dark hand by night. The lines close into fingerprint rings at both tips.
 */
export const FRAG = `#version 300 es
precision highp float;
out vec4 O;
uniform vec3 J[21];
uniform vec2 R, C;
uniform float S, night, touch, F;
uniform mat3 M;
uniform vec3 L, lineDay, paper, lineNight, body, glow;

float cap(vec3 p, vec3 a, vec3 b, float ra, float rb){
  vec3 pa=p-a, ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.);
  return length(pa-ba*h)-mix(ra,rb,h);
}
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*h*k*(1./6.); }
float finger(vec3 p,int i,float r){
  float d=cap(p,J[i],J[i+1],r*1.12,r*1.0);
  d=smin(d,cap(p,J[i+1],J[i+2],r*1.02,r*.9),.05);
  return smin(d,cap(p,J[i+2],J[i+3],r*.92,r*.76),.04);
}
float map(vec3 p){
  // palm: slim from front to back
  vec3 q=vec3(p.x,p.y,p.z*1.28);
  float d=cap(q,vec3(-.05,.12,0.),J[5]-vec3(.0,.05,.0),.25,.17);
  d=smin(d,cap(q,vec3(0.,.12,0.),J[9]-vec3(0.,.05,0.),.25,.17),.16);
  d=smin(d,cap(q,vec3(.08,.14,0.),J[13]-vec3(0.,.05,0.),.24,.165),.16);
  d=smin(d,cap(q,vec3(.14,.16,0.),J[17]-vec3(0.,.04,0.),.22,.15),.16);
  // wrist and forearm
  vec3 w=vec3(p.x,p.y,p.z*1.18);
  d=smin(d,cap(w,vec3(.02,.05,0.),vec3(.06,-.75,-.05),.235,.25),.22);
  d=smin(d,cap(w,vec3(.06,-.75,-.05),vec3(.14,-3.6,-.2),.25,.43),.3);
  // thumb and its base
  d=smin(d,cap(p,vec3(-.12,.2,.06),J[2],.23,.17),.2);
  float t=cap(p,J[2],J[3],.155,.125);
  t=smin(t,cap(p,J[3],J[4],.13,.1),.05);
  d=smin(d,t,.09);
  float f=finger(p,9,.13);
  f=smin(f,finger(p,13,.122),.025);
  f=smin(f,finger(p,17,.104),.025);
  d=smin(d,f,.13);
  return smin(d,finger(p,5,.127),.1);
}
vec3 nrm(vec3 p){
  vec2 e=vec2(1.,-1.)*.0015;
  return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
}
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*R)/R.y*S+C;
  vec3 ro=M*vec3(uv*.55,9.), rd=normalize(M*vec3(uv*.45,-9.));
  float t=6., d=0., near=1e3; bool hit=false;
  float px=S/R.y*1.1;
  for(int i=0;i<60;i++){
    vec3 p=ro+rd*t; d=map(p);
    near=min(near,d);
    if(d<.0016){hit=true;break;}
    t+=d*.94; if(t>12.5)break;
  }
  if(!hit){
    float a=clamp(1.-near/px,0.,1.)*.9;
    vec3 edge=mix(lineDay,mix(body,lineNight,.55),night);
    float d1=length(cross(rd,J[4]-ro)), d2=length(cross(rd,J[8]-ro));
    float g=(exp(-d1*5.5)+exp(-d2*5.5))*touch*.6;
    O=vec4(edge*a+glow*g*(1.-a),max(a,g*mix(.55,.9,night)*(1.-a)+a)); return;
  }
  vec3 p=ro+rd*t, n=nrm(p);
  vec3 l=normalize(M*L), v=-rd;
  float dif=dot(n,l), ao=clamp(map(p+n*.16)/.16,0.,1.)*.6+clamp(map(p+n*.4)/.4,0.,1.)*.4;
  float sh=1.; { float s=.06; for(int i=0;i<9;i++){ float h=map(p+l*s); sh=min(sh,7.*h/s); s+=clamp(h,.05,.25); } sh=clamp(sh,0.,1.); }
  float lum=clamp(dif*.62+.38,0.,1.)*mix(.55,1.,sh)*mix(.45,1.,ao);
  float rim=pow(1.-max(dot(n,v),0.),2.6);
  // engraved lines: slices across the hand that bend with its form
  float f=dot(p,vec3(.34,1.,.62))*F+.7*sin(p.x*4.2+p.y*2.1)+.5*sin(p.z*7.-p.y*3.);
  float d1=length(p-J[4]-vec3(.02,-.02,.05)), d2=length(p-J[8]-vec3(-.02,-.02,.05));
  float w1=smoothstep(.36,.2,d1), w2=smoothstep(.36,.2,d2);
  f=mix(f,d1*1.84*F,w1); f=mix(f,d2*1.84*F,w2*(1.-w1));
  float aa=clamp(fwidth(f)*1.1,.02,.5);
  float g=abs(fract(f)-.5)*2.;
  float wDay=clamp(1.06-lum*1.16,.05,.86), wNight=clamp(lum*.95-.12+rim*.35,.03,.9);
  float w=mix(wDay,wNight,night);
  float line=1.-smoothstep(w-aa,w+aa,g);
  line=mix(line,w,smoothstep(.3,.5,aa));
  float tips=max(w1,w2);
  vec3 day=mix(paper*(.93+.1*lum),mix(lineDay,glow,tips*.85),line);
  vec3 ngt=mix(body*(.55+.9*lum)+glow*rim*.16,mix(lineNight,glow*1.12,tips*.8)*(.42+.75*lum),line);
  vec3 c=mix(day,ngt,night);
  c=mix(c,mix(lineDay,lineNight*.9,night),smoothstep(.72,.96,1.-max(dot(n,v),0.))*mix(.75,.35,night));
  c+=glow*tips*touch*mix(.1,.35,night);
  O=vec4(c,1.);
}`;

type V3 = [number, number, number];
const mix = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const len = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Resting depth of each point: tracked points are nearly flat, a relaxed hand is not. Palm toward the viewer. */
const DEPTH = [0, 0.1, 0.2, 0.33, 0.4, 0, -0.1, 0.12, 0.38, 0, -0.02, 0.1, 0.26, 0, 0.02, 0.16, 0.32, 0, 0.06, 0.18, 0.3];

/** Any other movement: the tracked points as they are, with the depth the tracker reports. */
export function rawJoints(lm: Pt[], out: Float32Array): number {
  const s = Math.hypot(lm[9].x - lm[0].x, lm[9].y - lm[0].y) || 1;
  lm.forEach((p, i) => out.set([(p.x - lm[0].x) / s, -(p.y - lm[0].y) / s, (lm[0].z! - p.z!) / s * (i % 4 && i > 4 ? 1.7 : 1)], i * 3));
  return 9;
}

/** Tracked landmarks to hand space (wrist at 0, y up, palm length 1), with index finger and thumb bent like real joints. */
export function handJoints(lm: Pt[], out: Float32Array): number {
  const s = Math.hypot(lm[9].x - lm[0].x, lm[9].y - lm[0].y) || 1;
  const P: V3[] = lm.map((p, i) => [(p.x - lm[0].x) / s, -(p.y - lm[0].y) / s, DEPTH[i]]);
  // Relaxed fingers fan out a little and shorten as they curl.
  for (const [m, lean, k] of [[9, 0.03, 0.97], [13, 0.09, 0.95], [17, 0.15, 0.96]] as const)
    for (let j = 1; j < 4; j++) {
      P[m + j][0] += lean * j * 0.6;
      P[m + j][1] = P[m][1] + (P[m + j][1] - P[m][1]) * (k - 0.015 * j);
    }
  // Index: three bones of fixed length from knuckle to tip; the slack bows out to the back of the hand.
  const a = P[5];
  const b = P[8];
  const total = 0.99;
  const d = Math.min(len(a, b), total);
  const bow = 0.62 * Math.sqrt(Math.max(0, total * total - d * d));
  const n: V3 = [0.16, 0.5, -0.85];
  const lift = (p: V3, k: number): V3 => [p[0] + n[0] * bow * k, p[1] + n[1] * bow * k, p[2] + n[2] * bow * k];
  P[6] = lift(mix(a, b, 0.4), 1);
  P[7] = lift(mix(a, b, 0.76), 0.66);
  // Thumb: its last joint bows outward.
  const m = mix(P[2], P[4], 0.55);
  P[3] = [m[0] - 0.09, m[1] - 0.01, m[2] + 0.02];
  P.forEach((p, i) => out.set(p, i * 3));
  return len(P[4], P[8]);
}
