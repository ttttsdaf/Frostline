import * as THREE from 'three';
import {createInertia} from './flock/inertia.js';
import {SimplexNoise} from 'three/addons/math/SimplexNoise.js';

// The three silhouettes share one population of grains. Each is sampled from
// a hand-built surface, including its back, so the camera can fly over it.
// 256² remains the lightweight path. The denser field is built only on
// larger displays and keeps an integral number of grains per sort leaf.
const compact=new URLSearchParams(globalThis.location?.search).get('grains')==='lite' ||
  globalThis.matchMedia?.('(max-width: 700px)').matches;
const N=compact ? 256**2 : 384**2;
const tau = Math.PI * 2;
const { sin, cos, sqrt, pow } = Math;

function carving() {
  const faces = [];
  let area = 0;
  function triangle(a, b, c, tone, density) {
    const ux=b[0]-a[0], uy=b[1]-a[1], uz=b[2]-a[2];
    const vx=c[0]-a[0], vy=c[1]-a[1], vz=c[2]-a[2];
    const x=uy*vz-uz*vy, y=uz*vx-ux*vz, z=ux*vy-uy*vx;
    const d=sqrt(x*x+y*y+z*z);
    if (d<1e-9) return;
    area += d * density;
    faces.push({a,b,c,x:x/d,y:y/d,z:z/d,tone,end:area});
  }
  function patch(uCount,vCount,at,tone=1,density=1) {
    let prev;
    for (let j=0;j<=vCount;j++) {
      const row=[];
      for (let i=0;i<=uCount;i++) {
        const p=at(i/uCount,j/vCount);
        if (i && j) {
          const t=typeof tone==='function'?tone(p,(i-.5)/uCount,(j-.5)/vCount):tone;
          triangle(prev[i-1],prev[i],p,t,density);
          triangle(prev[i-1],p,row[i-1],t,density);
        }
        row.push(p);
      }
      prev=row;
    }
  }
  function oval([x,y,z],[rx,ry,rz],tone=1,roll=0,detail=24,density=1) {
    const s=sin(roll), c=cos(roll);
    patch(detail,detail/2,(u,v)=>{
      const k=sin(Math.PI*v), X=rx*k*cos(u*tau),Y=-ry*cos(v*Math.PI);
      return [x+X*c-Y*s,y+Y*c+X*s,z-rz*k*sin(u*tau)];
    },tone,density);
  }
  // Each section runs from root to tip. The two radii are measured
  // perpendicular to the projected span, then along the viewing axis.
  function sweep(rows,tone=1,steps=16,density=1) {
    patch(steps,rows.length-1,(u,v)=>{
      const i=Math.round(v*(rows.length-1)), [x,y,z,w,d]=rows[i];
      const a=rows[Math.max(0,i-1)], b=rows[Math.min(i+1,rows.length-1)];
      const dx=b[0]-a[0], dy=b[1]-a[1], r=w*cos(tau*u)/Math.hypot(dx,dy);
      return [x+dy*r,y-dx*r,z-d*sin(tau*u)];
    },tone,density);
  }
  const line=(a,b,r,tone=.7)=>sweep([[...a,r,r],[...b,r,r]],tone,6,1.35);
  function finish(seed,stride) {
    function random() {
      seed = (Math.imul(1664525,seed)+1013904223)>>>0;
      return seed/4294967296;
    }
    const pos=new Float32Array(N*3), surface=new Float32Array(N*4);
    let face=0;
    for (let i=0;i<N;i++) {
      const target=(i+random())*area/N;
      while (faces[face].end<target) face++;
      const {a,b,c,x,y,z,tone}=faces[face];
      const k=sqrt(random()),u=1-k,v=k*random(),w=k-v;
      // Odd multipliers coprime to N decorrelate the three sets of faces.
      const j=i*stride%N;
      // Keep small features inset. Wind carries the loose outer layer in
      // the vertex shader, independently of the size of each grain.
      const scatter=(random()-.5)*.028 + pow(random(),45)*.045;
      pos[3*j]=u*a[0]+v*b[0]+w*c[0]+x*scatter;
      pos[3*j+1]=u*a[1]+v*b[1]+w*c[1]+y*scatter;
      pos[3*j+2]=u*a[2]+v*b[2]+w*c[2]+z*scatter;
      surface[4*j]=x; surface[4*j+1]=y; surface[4*j+2]=z;
      surface[4*j+3]=tone;
    }
    shade(pos,surface);
    return {pos,surface};
  }
  return {oval,sweep,patch,line,finish};
}

// Orthographic depth from a high starboard light. A soft footprint prevents
// sparse feathers, whiskers and rigging from casting single-pixel holes.
function shade(pos,surface) {
  const size=192, depths=new Float32Array(size*size).fill(-10);
  const texels=new Int32Array(N), heights=new Float32Array(N);
  for (let i=0;i<N;i++) {
    const x=pos[3*i],y=pos[3*i+1],z=pos[3*i+2];
    const a=Math.round(96+28*(.8*x-.6*z));
    const b=Math.round(96+28*(.707*y-.424*x-.566*z));
    const h=.424*x+.707*y+.566*z;
    const j=texels[i]=a+b*size;
    heights[i]=h;
    if (h>depths[j]) depths[j]=h;
  }
  for (let i=0;i<N;i++) {
    let shadow=0;
    for (let y=-1;y<=1;y++) for (let x=-1;x<=1;x++) {
      shadow+=Math.min(1,Math.max(0,(depths[texels[i]+y*size+x]-heights[i]-.055)*8));
    }
    surface[4*i+3]*=1-.61*shadow/9;
  }
}

function tern() {
  const {oval,sweep,finish}=carving();
  // The head turns to starboard, and the two wings are at different
  // elevations. Double rows of overlapping primaries end in swept tips.
  sweep([[0,-1.02,-.28,0,0],[0,-.81,-.21,.15,.14],[0,-.45,-.08,.29,.23],
    [0,.03,.03,.39,.32],[.025,.26,.1,.36,.33],[.045,.51,.18,.293,.29],
    [.081,.72,.256,.235,.224],[.107,.95,.302,.13,.145]],1.14,32);
  oval([.119,.935,.286],[.335,.32,.31],p=>p[1]>.947+.19*(p[0]-.119) ? .101 : 1.35,.03,36,1.24);
  oval([.264,.914,.554],[.056,.055,.043],.017,0,14,2);
  oval([.284,.933,.593],[.014,.014,.011],1.84,0,8,3);
  sweep([[.339,.940,.344,.088,.092],[.484,.927,.37,.072,.07],
    [.763,.909,.396,.034,.04],[1.012,.892,.43,.003,.004]],.205,14,1.75);
  for (const s of [-1,1]) {
    const up=-s*.168;
    sweep([[s*.14,-.037,.024,.217,.15],[s*.49,.052,.012,.298,.165],
      [s*.81,.213+up*.4,-.04,.336,.135],[s*1.15,.388+up*.5,-.061,.294,.104],
      [s*1.5,.637+up*.6,-.092,.257,.08],[s*1.81,.955+up,-.15,.143,.036],
      [s*2.27,1.318+up,-.22,0,0]],1.017,22);
    for(let k=0;k<10;k++) {
      const t=k/9;
      const x=.49+1.08*t, y=.04+.586*t+up*t;
      const tipX=.58+1.86*t,tipY=-.566+.655*t+1.4*pow(t,3)+up;
      const color=k<6 ? .88-.035*k : .42+.08*(k-6);
      sweep([[s*x,y,-.074,.105,.053],[s*(x*.53+tipX*.47),y*.53+tipY*.47,-.145,.137,.042],
        [s*(x*.2+tipX*.8),y*.2+tipY*.8,-.21,.071,.026],[s*tipX,tipY,-.27,.005,.004]],color,10);
    }
    for (let j=0;j<3;j++) {
      const k=j/2;
      sweep([[s*.065,-.62,-.14,.112,.072],[s*(.09+.14*k),-1,-.25,.096,.05],
        [s*(.15+.56*k),-1.22-.48*k,-.37,.005,.006]],1-.17*k,10);
    }
  }
  return finish(171,16807);
}

function seal() {
  const {sweep,oval,line,finish}=carving();
  // Curved seal pup, foreflippers swept along the belly and hind flippers
  // peeled apart. The coat darkens over the back.
  sweep([[-1.18,-1.19,-.18,.069,.085],[-.83,-1.33,-.17,.199,.25],[-.4,-1.35,-.16,.32,.36],
    [.1,-1.23,-.112,.47,.49],[.41,-.93,-.04,.61,.59],[.54,-.54,.015,.71,.68],
    [.53,-.18,.03,.746,.73],[.43,.19,.036,.666,.63],[.25,.57,.01,.52,.51],
    [.125,.86,0,.48,.49],[.07,1.08,.04,.34,.32]],p=>.83-.18*p[0]+.14*p[2],36);
  oval([.045,1.026,.09],[.672,.623,.631],p=>.91-.13*p[0],.23,42);
  for (const s of [-1,1]) {
    const x=-.066+.283*s, y=1.112+s*.033;
    const z=.095+.632*sqrt(1-((x-.045)/.672)**2-((y-1.026)/.623)**2);
    oval([x,y,z],[.09,.097,.063],.022,0,18,1.4);
    oval([x+.016,y+.028,z+.064],[.021,.022,.011],1.92,0,10,2.3);
    oval([-.09+.134*s,.901+.015*s,.676+s*.022],[.197,.146,.119],1.27,.105*s);
    for(let j=0;j<3;j++) line([-.09+.179*s,.906-.026*j,.776+.024*s],
      [-.103+(.476-j*.01)*s,.963-.091*j,.836+.026*s],.004,.96);
  }
  oval([-.098,1.01,.774],[.11,.067,.055],.05,.07,16,1.8);
  line([-.098,.975,.796],[-.098,.858,.787],.012,.31);
  sweep([[.765,.23,.414,.112,.092],[.708,.076,.628,.194,.147],[.589,-.213,.808,.214,.139],
    [.337,-.472,.803,.179,.099],[.194,-.701,.674,.028,.031]],.615,18);
  sweep([[-.132,.282,-.08,.109,.081],[-.37,.056,-.09,.21,.128],
    [-.694,-.078,-.157,.139,.099],[-.965,-.106,-.21,.007,.01]],.72);
  for (const s of [-1,1]) {
    sweep([[-.865,-1.30,-.138,.084,.085],[-1.138,-1.174,-.112+.18*s,.17,.136],
      [-1.36-.126*s,-.932+.102*s,-.086+.275*s,.14,.092],[-1.463-.12*s,-.667+.173*s,-.082+.351*s,.018,.019]],.61);
  }
  return finish(523,12011);
}

function cutter() {
  const {patch,sweep,line,oval,finish}=carving();
  // Planked hull with a stepped sheer, a bowsprit, two sewn sails and
  // separate standing rigging. Wind pushes the canvas towards the viewer.
  sweep([[-1.61,-1.042,0,.012,.018],[-1.38,-1.263,0,.199,.31],[-.79,-1.386,0,.266,.462],
    [.012,-1.424,0,.28,.51],[.91,-1.353,0,.264,.41],[1.52,-1.182,0,.161,.195],
    [1.883,-.877,0,.013,.014]],(p,u)=>u>.17&&u<.22||u>.78&&u<.83 ? 1.25 : .51,28);
  line([-1.613,-1.033,0],[.017,-1.119,0],.039);
  line([.017,-1.119,0],[1.58,-.99,0],.041);
  line([1.126,-1.116,0],[2.16,-.808,0],.026);
  line([.118,-1.18,0],[.061,1.78,0],.038,.56);
  line([.118,-.821,0],[-1.68,-.721,0],.029,.59);
  line([.073,1.61,0],[2.07,-.827,0],.009,.75);
  line([.073,1.61,-.11],[-1.51,-1.05,-.11],.01,.72);
  for(const s of [-1,1]) {
    patch(30,36,(u,v)=>{
      if(s===-1) u=1-u;
      const k=1-v, width=s===1?1.51:1.47;
      const x=.113-.056*v+s*(.089+width*k*u+(s===1?-.05:.194)*sin(v*Math.PI)*u);
      const y=-.718+(s===1?2.03:2.26)*v+k*(.093*u-.085*sin(Math.PI*u));
      const z=.037+.44*sin(u*Math.PI)*pow(k,.69)+.127*k*u+.012*sin(v*38);
      return [x,y,z];
    },(p,u,v)=>u<.055||u>.96||v<.04 ? .69 : (s===1 ? .90 : 1.16),1.4);
  }
  patch(13,5,(u,v)=>[.065-u*.63,1.778-.21*v*(1-u)+.047*sin(u*5.8),.091*sin(u*7)],.47,2);
  for(let i=0;i<5;i++) {
    const x=-.699+.347*i;
    oval([x,-1.347,.508-(x>0?.104:.06)*x*x],[.066,.066,.041],.061,0,12,1.6);
  }
  return finish(915,28513);
}

// Pair grains in equal-population sections of the three surfaces. The four
// counting passes happen only once. Nearby fragments then travel together
// instead of the whole object melting into independent straight-line paths.
function transport() {
  const bins=new Uint32Array(1024), key=new Uint16Array(N);
  let from;
  return function align({pos,surface}) {
    let order=new Uint32Array(N), work=new Uint32Array(N);
    for(let i=0;i<N;i++) order[i]=i;
    function sort(axis,block,n) {
      for(let i=0;i<N;i++) key[i]=(pos[3*i+axis]+3)*(n/6);
      for(let start=0;start<N;start+=block) {
        bins.fill(0,0,n);
        for(let i=start;i<start+block;i++) bins[key[order[i]]]++;
        let begin=start;
        for(let i=0;i<n;i++) {
          const count=bins[i];
          bins[i]=begin;
          begin+=count;
        }
        for(let i=start;i<start+block;i++) {
          const j=order[i];
          work[bins[key[j]]++]=j;
        }
      }
      [work,order]=[order,work];
    }
    sort(0,N,1024);
    sort(1,N/4,512);
    sort(0,N/64,256);
    sort(2,N/2048,64);
    if(!from){
      from=order;
      return {pos,surface};
    }
    const points=new Float32Array(pos.length), skin=new Float32Array(surface.length);
    for(let i=0;i<N;i++) {
      const a=order[i],b=from[i];
      for(let k=0;k<3;k++) points[3*b+k]=pos[3*a+k];
      for(let k=0;k<4;k++) skin[4*b+k]=surface[4*a+k];
    }
    return {pos:points,surface:skin};
  };
}

// A swept point excites a short-lived dipole. Its centre stays near the
// contact after the pointer moves away. The four overlapping strokes give
// a bounded trail with a fixed amount of state and no simulation FBO.
function stream() {
  const interval=.47, duration=interval*4;
  const centres=Array.from({length:4},()=>new THREE.Vector4());
  const speeds=centres.map(()=>new THREE.Vector2());
  const pulses=centres.map(()=>({x:0,y:0,cx:0,cy:0,age:2,mass:0}));
  let head=0, touching=false, x=0, y=0;
  function tick(dt,pointer,reduced,aspect) {
    if(reduced) {
      for(const p of pulses) p.age=2;
      touching=false;
    }
    if(!dt && !reduced) return;
    for(const p of pulses) p.age+=dt;
    if(pointer?.active&&!reduced) {
      const size=Math.min(1,aspect/.86);
      const u=pointer.x*aspect/size, v=pointer.y/size;
      const dx=touching?u-x:.09, dy=touching?v-y:-.16;
      x=u;y=v;touching=true;
      const r=Math.hypot(dx,dy);
      const influence=1-THREE.MathUtils.smoothstep(Math.hypot(u,v),.49,.80);
      if(r>0 && influence>0) {
        if(pulses[head].age>=interval) {
          head=(head+1)%4;
          const p=pulses[head];
          p.age=p.mass=p.x=p.y=0;
        }
        const p=pulses[head];
        const amount=Math.min(.24,r)*influence;
        p.mass+=amount;
        // Weight by swept distance. The leading grains travel a little
        // farther, so the centre stays just behind the end of the stroke.
        const part=amount/p.mass, advance=part*(2-part);
        p.cx+=(u-p.cx)*advance;
        p.cy+=(v-p.cy)*advance;
        p.x+=dx*(amount/r); p.y+=dy*(amount/r);
      }
    } else touching=false;
    for(let i=0;i<4;i++) {
      const p=pulses[i], a=p.age, c=centres[i], speed=speeds[i];
      if(a>=duration){
        c.z=c.w=speed.x=speed.y=0;
        continue;
      }
      const rise=1-Math.exp(-6.45*a)*(1+6.45*a);
      const m=1-THREE.MathUtils.smoothstep(a,.76,duration);
      const gain=.58*rise*m/(.38+Math.hypot(p.x,p.y));
      const angle=a*(.92+.94*a)-.34;
      const s=sin(angle), k=cos(angle);
      const u=gain*(k*p.x+s*p.y), v=gain*(k*p.y-s*p.x);
      // Central wakes can travel with the snow. At a wing tip keep
      // the recirculating flow attached to the point of contact.
      const carry=.79*(1-THREE.MathUtils.smoothstep(Math.hypot(p.cx,p.cy),.12,.43));
      c.x=p.cx+carry*u;
      c.y=p.cy+carry*v;
      // Limit coalesced touch events before integrating the light response.
      const inv=1/Math.max(dt,1/240);
      const ease=1-Math.exp(-4.3*dt);
      speed.x+=ease*(THREE.MathUtils.clamp((u-c.z)*inv,-2,2)-speed.x);
      speed.y+=ease*(THREE.MathUtils.clamp((v-c.w)*inv,-2,2)-speed.y);
      c.z=u;c.w=v;
    }
  }
  return {centres,speeds,tick};
}

// A material-space volume sampled as the surface is advected. Build once,
// not once per grain per frame. The cell size is independent of camera zoom.
function makeDriftVolume() {
  const n=32, values=new Uint8Array(n*n*n*4);
  let seed=10993;
  const field=new SimplexNoise({random:()=> (seed=Math.imul(16807,seed)>>>0)/4294967296});
  let i=0;
  for(let z=0;z<n;z++)for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    for(let c=0;c<4;c++){
      const v=field.noise3d(x*.165+c*14.83,y*.165-c*7.13,z*.165+c*4.26);
      values[i++]=Math.round(255*THREE.MathUtils.clamp(.5+.5*v,0,1));
    }
  }
  const tex=new THREE.Data3DTexture(values,n,n,n);
  tex.minFilter=tex.magFilter=THREE.LinearFilter;
  tex.wrapS=tex.wrapT=tex.wrapR=THREE.MirroredRepeatWrapping;
  tex.needsUpdate=true;
  return tex;
}

const vertexShader = /* glsl */`
attribute vec3 sealShape;
attribute vec3 boatShape;
attribute vec4 ternSurface;
attribute vec4 sealSurface;
attribute vec4 boatSurface;
uniform vec3 weights;
uniform vec4 wake[4];
uniform vec2 viewportSize;
uniform float clockTime;
uniform float motion;
uniform float sizeCorrection;
uniform vec3 gather;
uniform float bodyAngle;
varying vec3 colorIce;
varying float seed;

#ifdef FLOCK_STREAM
uniform vec4 strokes[4];
uniform vec2 currents[4];
uniform mat4 standView;
#ifdef FLOCK_INERTIA
uniform sampler2D grainOffset,grainSpeed;
#endif
uniform vec4 glass;
uniform float onStand;
uniform highp sampler3D driftVolume;
uniform vec3 priorWeights;
uniform float priorTime;
uniform float sampleRate;

// A pair of transverse waves per axis. Each component is independent
// of its own coordinate. Displace the matched grains along the field,
// with a slightly wider wake for the grains at the windblown surface.
vec3 drift(vec3 p, float flow, vec3 r, float t) {
  vec3 phase=2.6*p.yzx-1.6*p.zxy+t*vec3(-2.94,2.38,-3.58);
  vec3 waves=sin(phase)+.22*cos(2.35*phase+.81);
  float loose=r.z*r.z;
  p+=flow*(.36*waves+(.12+.60*loose*loose)*(r-.5));
  float a=flow*(.79+.49*p.y+.18*waves.y);
  p.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*p.xz;
  return p;
}
#endif

void main(){
  // Keep the full integer index. Large float hashes produced visible
  // diagonal bands during a slow rotation of tightly packed grains.
  uvec3 id=uvec3(gl_VertexID)*uvec3(747796405u,2891336453u,277803737u)+uvec3(3u,57u,259u);
  id=(id^(id>>16u))*uvec3(2246822519u,3266489917u,2654435761u);
  vec3 r=vec3(id^(id>>13u))*(1./4294967296.);
  seed=r.x;
  // Vary the handoff per grain without resetting the field on reversal.
  #ifdef FLOCK_STREAM
  vec3 delay=.83+.34*r;
  vec3 q=weights*delay;
  #else
  vec3 q=weights*(.45+r);
  #endif
  q/=dot(q,vec3(1.0));
  float flow=clamp(2.*(1.-dot(weights,weights)),0.,1.);
  vec3 p=position*q.x+sealShape*q.y+boatShape*q.z;
  vec4 skin=ternSurface*q.x+sealSurface*q.y+boatSurface*q.z;
  vec3 n=normalize(normalMatrix*skin.xyz+vec3(.00001));
  float t=clockTime;
  #ifdef FLOCK_STREAM
  float emission=0.;
  if(flow>.0001) {
    p=drift(p,flow,r,t);
    // Re-evaluate just the moving surface, without camera or pointer
    // motion. Sample distance in world units per second, not per frame.
    vec3 last=priorWeights*delay;
    last/=dot(last,vec3(1.));
    vec3 prev=position*last.x+sealShape*last.y+boatShape*last.z;
    float oldFlow=clamp(2.*(1.-dot(priorWeights,priorWeights)),0.,1.);
    float speed=length(p-drift(prev,oldFlow,r,priorTime))*sampleRate;
    // A surface rolling back into place catches a last band of light.
    // A high speed alone at the tip of a departing wing stays subdued.
    float catching=smoothstep(.02,1.75,(oldFlow-flow)*sampleRate);
    float energy=speed*(.11+.89*smoothstep(.28,1.,flow)+.38*catching);
    emission=smoothstep(1.85,5.25,energy*(.69+.31*r.x));
  }
  #endif
  // A narrow, travelling band of wind catches only the outer grains.
  // Keep the face, mast and rigging readable between gusts.
  float phase=t*1.53+dot(p,vec3(-2.3,3.6,1.2));
  float gust=smoothstep(-.45,.97,sin(phase+.43*sin(p.x*5.+t)));
  float mask=mix(1.,.17,q.x*smoothstep(.46,.82,p.y)*(1.-smoothstep(.85,1.5,abs(p.x))));
  float loose=motion*mask*pow(r.z,7.)*(.11+.89*gust);
  float lift=loose*(.6+.4*sin(t*2.75+seed*51.));
  p+=skin.xyz*(.003*sin(phase+r.x*58.)*motion+lift*.112);
  p+=lift*vec3(.236+.065*sin(phase),.092*sin(phase+seed*9.),.12*cos(p.x*5.+t));
  #ifndef FLOCK_STREAM
  if(flow>.0001){
    vec3 arc=vec3(sin(2.3*p.y+t*2.1),cos(2.*p.x+t*1.54),sin(p.x*3.-t*1.95));
    p+=flow*((r-.5)*vec3(1.4,1.55,1.27)+.54*arc);
    float swirl=flow*(1.05+p.y*.87+.3*r.x);
    p.xz=mat2(cos(swirl),sin(swirl),-sin(swirl),cos(swirl))*p.xz;
  }
  #endif

  #ifdef FLOCK_STREAM
  if(onStand>.0001 && flow<.99) {
    // A compact region gives way together. Scatter its boundary, then
    // let each grain return to its own rotating surface, even on the back.
    vec3 materialPoint=.18*p+vec3(.24,.39,.51)+t*vec3(.059,-.107,.079);
    vec4 cell=texture(driftVolume,materialPoint)*2.-1.;
    float breakUp=smoothstep(.32,.78,abs(cell.w)+.073*(r.z-.5));
    float release=onStand*breakUp*(1.-flow)*(.94-.52*(1.-mask));
    float edge=4.*breakUp*(1.-breakUp);
    vec3 slump=.33*cell.xyz+cell.w*.27*skin.xyz;
    slump.y-=.21+.13*cell.y;
    p+=release*(slump+(.15+.29*edge)*(r-.5));
    n=normalize(n+release*(.97*cell.xyz+.34*(r-.5)));
    emission+=release*.34*edge*smoothstep(.43,.89,r.z);
  }
  #endif
  // The travelling nucleus is the actual population of the sculpture.
  // Fold to the same grains on backtracking. The wing tips unfurl last.
  float fold=gather.x;
  float streamLight=0., vapour=0., passageDepth=0.;
  if(fold>.0001){
    // Stable, independent launch coordinates. Keep the same grains when
    // scrubbing backwards, even after changing the sculpture on the stand.
    uvec3 bits=uvec3(gl_VertexID)*uvec3(73717u,19349663u,83492791u)+uvec3(31u,89u,139u);
    bits=(bits^(bits>>16u))*uvec3(2246822519u,3266489917u,2654435761u);
    vec3 spawn=vec3(bits^(bits>>13u))*(1./4294967296.);
    float a=6.283185*spawn.x+.8*t;
    float z=2.*spawn.y-1., h=sqrt(max(0.,1.-z*z));
    float rho=.91*pow(spawn.z,.53)+.17*pow(spawn.z,15.);
    vec3 puff=vec3(cos(a)*h,z,sin(a)*h)*rho;
    float crest=.245*sin(3.*a-1.68*t+1.8*z)+.12*sin(5.*a+1.35*t-2.4*z);
    puff*=1.+crest*h*h;
    // Turn a billow back on itself, then peel off smaller rolling wisps.
    // Both scales sample our existing volume, independently of the pointer.
    vec3 air=.156*sin(3.8*puff.yzx+vec3(.86,-1.03,.52)*t);
    #ifdef FLOCK_STREAM
      vec3 axis=vec3(.097,-.115,.081)*t;
      vec4 curlA=texture(driftVolume,puff*.112+axis+.3)*2.-1.;
      vec4 curlB=texture(driftVolume,(puff+.33*curlA.xyz)*.29-axis)*2.-1.;
      air+=.34*curlA.xyz+.057*curlB.xyz;
    #endif
    puff+=air*(.27+.96*rho);
    float spin=.39*sin(2.61*puff.y+t*1.23)+1.28*rho;
    puff.xz=mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*puff.xz;
    passageDepth=-modelViewMatrix[3].z/max(1.,.86*viewportSize.y/viewportSize.x);
    float flight=smoothstep(9.,33.,passageDepth);
    float scale=.766+.664*flight;
    puff*=scale;
    float wing=smoothstep(.45,2.33,max(abs(p.x),abs(p.y)));
    float lag=.18*r.y+.095*(1.-wing);
    vapour=smoothstep(.035+lag,.68+lag,fold);
    float arc=sin(vapour*3.14159);
    // Keep the free snow in the tunnel frame while the last traces
    // of the rotating figure are still folding up in the foreground.
    puff.xz=mat2(cos(bodyAngle),sin(bodyAngle),-sin(bodyAngle),cos(bodyAngle))*puff.xz;
    p=mix(p,puff,vapour)+arc*(.48*air+.58*(r-.5));
    float wind=arc*(.52+.56*r.y);
    p.xz=mat2(cos(wind),sin(wind),-sin(wind),cos(wind))*p.xz;
    streamLight=(.57+.96*length(air))*(1.-.46*smoothstep(.86,1.37,length(puff)/scale));
    // Thin, luminous spray still moves as the dense underlayer comes to rest.
    streamLight+=arc*arc*(.06+1.6*pow(r.x,5.));
    float density=mix(1.,.049+.88*gather.y*gather.y,flight);
    density*=smoothstep(.043,.073,gather.y);
    if(r.z>=density){
      gl_Position=vec4(2.,2.,2.,1.);
      gl_PointSize=1.;
      return;
    }
  }
  vec4 view=modelViewMatrix*vec4(p,1.);
  vec4 clip=projectionMatrix*view;
  vec2 aspect=vec2(viewportSize.x/viewportSize.y,1.);
  vec2 here=aspect*clip.xy/max(.01,clip.w);
  vec2 wind=vec2(0.);
  float curl=0.;
  #ifdef FLOCK_STREAM
  float strength=.27+1.12*r.z;
  #ifdef FLOCK_INERTIA
  if(onStand>.001){
    ivec2 grid=textureSize(grainOffset,0);
    ivec2 cell=ivec2(gl_VertexID%grid.x,gl_VertexID/grid.x);
    vec4 state=texelFetch(grainOffset,cell,0);
    vec4 speed=texelFetch(grainSpeed,cell,0);
    mat3 back=transpose(mat3(standView));
    vec3 base=back*(view.xyz-standView[3].xyz);
    vec3 grain=base+state.xyz;
    float energy=length(speed.xyz);
    float path=length(state.xyz);
    float working=onStand*smoothstep(.072,.50,speed.w);
    float hot=working*smoothstep(.12,1.41,path)*(.57+.57*smoothstep(.51,4.3,energy));
    // Local reflection from the moving surface, independent of the jet.
    float contact=1.-smoothstep(.0,.233,length(here-wake[0].xy*aspect)/min(1.,aspect.x/.86));
    curl=contact*wake[0].z*onStand;
    // Scatter the faster ice but allow a few sheltered grains to read
    // through the jet. The brightest part travels away from the brush.
    emission=max(emission,hot*(.29+1.16*smoothstep(.25,.83,r.z)));
    n=normalize(n+working*1.48*(r-.5));
  #else
  float reach=min(1.,aspect.x/.86);
  float energy2=0.;
  for(int k=0;k<4;k++){
    // Analytic curl of a compact 2D dipole. The leading tongue follows
    // the stroke, the flanks fold back without a hard circular edge.
    vec4 stroke=strokes[k];
    vec2 current=currents[k];
    if(dot(stroke.zw,stroke.zw)+dot(current,current)<.0000001)continue;
    vec2 d=(here/reach-stroke.xy)/.71;
    float b=max(0.,1.-dot(d,d));
    vec2 tangent=vec2(d.y,-d.x);
    wind+=b*b*(b*stroke.zw-6.*tangent*dot(tangent,stroke.zw));
    // Opposing strokes can cancel displacement while both scatter light.
    vec2 speed=b*b*((.68+.32*b)*current-1.92*tangent*dot(tangent,current));
    energy2+=dot(speed,speed);
  }
  // The small pressure at the cursor persists while held. The stroke
  // itself loses energy, even if the cursor never leaves the viewport.
  vec2 d=(here-wake[0].xy*aspect)/reach;
  curl=(1.-smoothstep(.01,.344,length(d)))*wake[0].z;
  // The packed underlayer moves less, especially at the faces. The
  // mobile skin can shear past it instead of stretching the entire head.
  float face=(q.x+q.y)*smoothstep(.04,.88,p.y)*(1.-smoothstep(.49,.91,abs(p.x)));
  float slip=1.-.81*face;
  vec2 pressure=(d+vec2(-d.y,d.x)*wake[0].w+.07*(r.xy-.5))*curl;
  float speed=sqrt(energy2);
  emission=max(emission,smoothstep(.19,.62,speed*(.83+.31*r.y))*slip);
  vec2 offset=(wind*strength+pressure+.17*min(speed,1.)*(r.xy-.5))*slip;
  if(onStand>.001){
    // Convert the visible drag to metres at this grain's depth, then
    // slide along the tapered glass in dais space. The eye can move.
    mat3 back=transpose(mat3(standView));
    vec3 base=back*(view.xyz-standView[3].xyz);
    vec3 force=back*vec3(offset*(reach*clip.w/projectionMatrix[1][1]),
                         .31*(r.z-.5)*min(speed,1.));
    vec3 grain=base+force;
  #endif
    float radius=length(grain.xz);
    float edge=mix(glass.x,glass.y,clamp((grain.y-glass.z)/glass.w,0.,1.))-.033;
    // Ease the resting feather tips into the clearance instead of
    // flattening a gust against the glass. A swept jet can still hit it.
    float margin=.32*(1.-smoothstep(.02,.38,length(grain-base)));
    float bend=radius-edge+margin;
    if(margin>0. && bend>0.){
      grain.xz*=1.-bend*bend/(radius*(bend+margin));
      radius=length(grain.xz);
    }
    if(radius>edge){
      vec2 radial=grain.xz/radius;
      float excess=radius-edge;
      #ifdef FLOCK_INERTIA
      grain.xz=edge*radial;
      #else
      float slide=dot(force.xz,vec2(-radial.y,radial.x));
      float angle=excess*(.4*slide+.32*(r.x-.5));
      grain.y-=excess*(.28+.33*r.y);
      // The rim is not a clipping plane. Pressure folds into the
      // tangent and a thin recirculating band just inside the wall.
      grain.xz=(edge-.092*r.y*smoothstep(0.,.38,excess))*
                (mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*radial);
      emission=max(emission,.72*smoothstep(0.,.50,excess)*min(1.,speed*3.));
      #endif
    }
    grain.y=clamp(grain.y,-1.84,glass.z+glass.w-.06);
    clip=projectionMatrix*standView*vec4(mix(base,grain,onStand),1.);
  }
  #else
  for(int k=0;k<4;k++){
    vec2 d=here-wake[k].xy*aspect;
    float local=1.-smoothstep(.014,.328,length(d));
    float force=local*wake[k].z;
    vec2 heading=normalize(d+.022*(r.xy-.5)+.00001);
    wind+=(heading+.78*vec2(-heading.y,heading.x)*wake[k].w)*force;
    curl+=force;
  }
  float strength=(.11+.89*r.z)*(.61+.39*sin(seed*39.+t*3.));
  clip.xy+=wind*strength*.31/aspect*clip.w;
  clip.z-=.007*curl*strength;
  #endif
  gl_Position=clip;
  float scale=length(modelMatrix[0].xyz);
  float diameter=dot(q,vec3(.031,.036,.030))*(.69+.58*r.y);
  diameter*=sizeCorrection*(1.-.36*lift);
  #ifdef FINE_GRAIN
    diameter*=.661;
  #endif
  diameter*=1.-.41*vapour;
  gl_PointSize=clamp(diameter*scale*.5*viewportSize.y*projectionMatrix[1][1]/max(.1,clip.w),1.,28.);

  // The ceiling ring grazes the crest, while a broad side light passes
  // through the windblown edges. Both are evaluated in camera space.
  float light=dot(n,normalize(vec3(.71,.78,.33)));
  float scatter=pow(clamp(.36+.64*light,0.,1.),2.);
  float edge=pow(1.-abs(n.z),2.15)*smoothstep(-.22,.85,n.x+n.y);
  float salt=.67+.52*r.z+pow(r.x,25.)*.54;
  float ceiling=pow(max(0.,dot(n,normalize(vec3(.17,.93,.27)))),6.);
  vec3 ice=vec3(.052,.067,.113)+vec3(.87,1.05,1.38)*scatter;
  ice+=vec3(.31,.41,.58)*edge+vec3(.44,.59,.83)*ceiling;
  colorIce=ice*(skin.w*salt)+vec3(.012,.016,.027);
  if(fold>.0001){
    // Dim silver snow in the first arch, a white centre in the second,
    // then cooler shafts across the cloud as the dais comes into focus.
    float ignition=smoothstep(.29,1.,gather.y);
    vec3 lightFog=vec3(.43,.485,.603)*(.86+.28*r.x);
    vec3 hot=mix(vec3(.32,1.74,5.95),vec3(10.7,15.8,21.3),smoothstep(10.1,17.8,passageDepth));
    float spark=ignition*ignition*gather.z*(1.-.9*smoothstep(31.5,36.8,passageDepth));
    colorIce=mix(colorIce,lightFog,vapour)+hot*streamLight*spark;
    colorIce+=vec3(1.7,3.1,4.6)*streamLight*
      sin(vapour*3.14159)*smoothstep(.7,.99,r.x);
  }
  colorIce+=vec3(.19,.28,.45)*(flow+curl*strength+lift)*(.45+loose);
  #ifdef FLOCK_STREAM
  // A narrow hot core surrounded by cooler, slower grains. This is
  // scene-linear, before AgX on both the direct and offscreen routes.
  colorIce+=vec3(5.9,8.7,11.8)*emission*emission*(.58+.76*r.z);
  #endif
}
`;

const fragmentShader = /* glsl */`
varying vec3 colorIce;
varying float seed;
void main(){
  vec2 d=gl_PointCoord*2.-1.;
  d.y=-d.y;
  float a=seed*6.28318;
  vec2 q=abs(mat2(cos(a),sin(a),-sin(a),cos(a))*d);
  float cut=max(q.y,.866*q.x+.5*q.y);
  if(cut>.91) discard;
  float face=.42+.23*sign(d.y+.55*d.x)+.34*sign(d.x-.2*d.y);
  float frost=.83+.43*face-.19*smoothstep(.73,.91,cut);
  float glint=smoothstep(.926,.996,seed)*step(.71,face);
  gl_FragColor=vec4(colorIce*(frost+.85*glint),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createFlock(renderer=null) {
  const moving=new URLSearchParams(globalThis.location?.search).get('flock')!=='off';
  const group=new THREE.Group();
  group.name='Snow atlas';
  const geometry=new THREE.BufferGeometry();
  const align=moving ? transport() : null;
  for(const [make,key,surface] of [[tern,'position','ternSurface'],[seal,'sealShape','sealSurface'],[cutter,'boatShape','boatSurface']]){
    const data=moving ? align(make()) : make();
    geometry.setAttribute(key,new THREE.BufferAttribute(data.pos,3));
    geometry.setAttribute(surface,new THREE.BufferAttribute(data.surface,4));
  }
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(),4.8);
  const weights=new THREE.Vector3(1,0,0);
  const departing=weights.clone();
  const crossing=weights.clone(), prior=weights.clone();
  const target=new THREE.Vector3();
  const viewportSize=new THREE.Vector2(1280,720);
  const viewport=new THREE.Vector4();
  const wake=Array.from({length:4},()=>new THREE.Vector4(0,0,0,1));
  const pulse=stream();
  const uniforms={
    wake:{value:wake},weights:{value:weights},viewportSize:{value:viewportSize},
    clockTime:{value:0},motion:{value:1},sizeCorrection:{value:1},
    gather:{value:new THREE.Vector3(0,1,0)},bodyAngle:{value:0},
    priorWeights:{value:prior},priorTime:{value:0},sampleRate:{value:0},
    strokes:{value:pulse.centres},currents:{value:pulse.speeds},
    standView:{value:new THREE.Matrix4()},glass:{value:new THREE.Vector4()},
    onStand:{value:0},driftVolume:{value:moving?makeDriftVolume():null},
  };
  const defines=moving ? {FLOCK_STREAM:1} : {};
  if(!compact)defines.FINE_GRAIN=1;
  const compute=moving && renderer && new URLSearchParams(globalThis.location?.search).get('inertia')!=='off'
    ? createInertia(renderer,geometry,uniforms) : null;
  if(compute) {
    Object.assign(uniforms,compute.state);
    defines.FLOCK_INERTIA=1;
  }
  const material=new THREE.ShaderMaterial({uniforms,defines,vertexShader,fragmentShader});
  const cloud=new THREE.Points(geometry,material);
  cloud.onBeforeRender=(renderer,scene,camera)=>{
    if(group.parent)uniforms.standView.value.multiplyMatrices(camera.matrixWorldInverse,group.parent.matrixWorld);
    renderer.getCurrentViewport(viewport);
    viewportSize.set(viewport.z,viewport.w);
    const small = Math.min(viewport.z,viewport.w)<560*renderer.getPixelRatio();
    geometry.setDrawRange(0,small?N*5/8:N);
    uniforms.sizeCorrection.value=small?1.24:1;
  };
  group.add(cloud);
  let direction=1,turn=0,roll=0,rotation=0;
  function update(time,delta,pointer,reduced,index=0,stand=1) {
    const dt=Math.min(.12,Math.max(0,delta||0)), t=reduced?0:time;
    index=index===1||index===2?index:0;
    target.set(+(index===0),+(index===1),+(index===2));
    if(moving && !reduced) {
      // The closed form of three equal low-pass stages preserves both
      // velocity and acceleration on interruption, at any refresh rate.
      const h=dt*6.5, a=Math.exp(-h), b=h*a, c=.5*h*b;
      prior.copy(weights);
      weights.multiplyScalar(a).addScaledVector(crossing,b).addScaledVector(departing,c)
        .addScaledVector(target,Math.max(0,1-a-b-c));
      crossing.multiplyScalar(a).addScaledVector(departing,b).addScaledVector(target,Math.max(0,1-a-b));
      departing.lerp(target,1-a);
      const twist=prior.x*(weights.y-weights.z)+prior.y*(weights.z-weights.x)+prior.z*(weights.x-weights.y);
      roll=roll*Math.exp(-2.7*dt)+1.46*twist;
    } else {
      const blend=reduced?1:1-Math.exp(-dt*7.85);
      departing.lerp(target,blend);
      weights.lerp(departing,blend);
      crossing.copy(weights);prior.copy(weights);
      roll=0;
    }
    if(weights.distanceToSquared(target)<1e-7 && departing.distanceToSquared(target)<1e-7) {
      weights.copy(target);
      departing.copy(target);
      crossing.copy(target);
    }
    const elapsed=t-uniforms.clockTime.value;
    uniforms.priorTime.value=elapsed>=0 && elapsed<=dt+.0001 ? uniforms.clockTime.value : t-dt;
    uniforms.sampleRate.value=!reduced && dt>0 ? 1/dt : 0;
    uniforms.clockTime.value=t;
    uniforms.motion.value=reduced?0:1;
    const landing=reduced?0:stand;
    uniforms.onStand.value=landing;
    const folded=uniforms.gather.value.x>=.99999;
    if(reduced || folded)rotation=0;
    else rotation=(rotation+.75*dt*landing)%tau;
    const active=pointer?.active && landing>.05;
    if(moving&&!compute) pulse.tick(dt,pointer,!landing || elapsed>.25 || elapsed<0,viewportSize.x/viewportSize.y);
    const entering=active && wake[0].z<.001;
    if(active && !entering && Math.abs(pointer.x-wake[0].x)>.005) direction=Math.sign(pointer.x-wake[0].x);
    for (let i=0;i<4;i++) {
      const w=wake[i];
      if(entering) w.set(pointer.x,pointer.y,0,direction);
      if(active) {
        w.x=THREE.MathUtils.damp(w.x,pointer.x,i?10/i:39,dt);
        w.y=THREE.MathUtils.damp(w.y,pointer.y,i?10/i:39,dt);
        w.w=THREE.MathUtils.damp(w.w,direction,17/(1+i),dt);
      }
      w.z=!landing?0:THREE.MathUtils.damp(w.z,active ? .59*Math.exp(-i*.47) : 0,active?25/(i+1):8,dt);
    }
    turn=reduced||folded?0:THREE.MathUtils.damp(turn,active?pointer.x*.105:0,3.8,dt);
    const yaw=rotation-.13*sin(2*rotation);
    cloud.rotation.set(.059*sin(.74*t),yaw+turn+roll,.044*sin(.69*t)-.14*roll);
    uniforms.bodyAngle.value=cloud.rotation.y;
    cloud.position.y=.061*sin(1.12*t);
  }
  function dispose(){
    group.remove(cloud);
    compute?.dispose();
    uniforms.driftVolume.value?.dispose();
    material.dispose();
    geometry.dispose();
  }
  return {group,update,advect:compute?.step,dispose};
}

