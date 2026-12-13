import {buildFrostField,makeArcIce,lightArcVeil} from './portal-ice.js';
import {ringPose,nucleus,flightStation,runout} from './passage-track.js';
import {veil,makeVortex,makeCurtain} from './luminous.js';
import * as T from 'three';

import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createExhibits } from './exhibits.js';
import { createFlock } from './flock.js';

const smooth=(x,a,b)=>T.MathUtils.smoothstep(x,a,b);
const pi=Math.PI;
const voyager=new URLSearchParams(globalThis.location?.search).get('voyage')!=='off';
function mesh(parent,geo,mat){
  const obj=new T.Mesh(geo,mat);
  parent.add(obj);
  return obj;
}
// Faint out-of-focus readings sit behind the specimens and travel
// with the chamber. Render them once, independently of the live labels.
function frostReadings(){
  if(typeof document==='undefined')return null;
  const paper=document.createElement('canvas');
  paper.width=896;paper.height=576;
  const ctx=paper.getContext('2d');
  ctx.font='bold 17px Consolas,monospace';
  ctx.fillStyle='white';
  for(const [x,y,s,t,blur] of [
    [81,86,'N  78° 13′   //  01','E 015° 38′',2.9],
    [574,150,'Δ  0.01736 °','WIND   NW',2.2],
    [119,355,'WIND  031  /  05','-12.80°C   ±  0.06',2.5],
    [627,422,'66° 34′ N    025° 51′ E','+ 01.736',2.6],
    [282,522,'//  UT   07.23','± 0.009°',3.5]
  ]){
    ctx.filter='blur('+blur+'px)';
    ctx.fillText(s,x,y);ctx.fillText(t,x,y+20);
  }
  const tex=new T.CanvasTexture(paper);
  tex.wrapT=T.RepeatWrapping;
  return tex;
}
function makeSky(root){
  const sky=mesh(root,new T.SphereGeometry(80,32,18), new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false,
    uniforms:{clock:{value:0},light:{value:0},course:{value:0},readings:{value:frostReadings()}},
    vertexShader:`varying vec3 ray;
    void main(){ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 ray;
    uniform float clock,light,course;
    uniform sampler2D readings;
    float hash(vec2 v){vec3 a=fract(v.xyx*vec3(.113,.127,.097)); a+=dot(a,a.yzx+19.19);return fract((a.x+a.z)*a.y);}
    float n(vec2 p){
      vec2 f=fract(p);f=f*f*(3.-2.*f);vec2 q=floor(p);
      return mix(mix(hash(q),hash(q+vec2(1.,0.)),f.x),mix(hash(q+vec2(0.,1.)),hash(q+1.),f.x),f.y);
    }
    void main(){
      vec3 d=normalize(ray);vec2 p=d.xy*vec2(3.6,5.)-clock*vec2(.026,.016);
      float m=n(p)+.52*n(2.4*p+3.3)+.21*n(5.3*p)+.075*n(15.*p);
      float l=pow(max(0.,dot(d,normalize(vec3(.61,.36,-1.)))),12.);
      vec3 c=mix(vec3(.047,.067,.107),vec3(.55,.64,.84),.36+.54*d.y+.50*(m-.82));
      c+=l*vec3(.41,.43,.46)*(1.+light*2.)-.04*light;
      ${voyager?`
      // At the exhibits the camera is inside a bank of snow. The
      // horizon is diffuse, then the direct light returns on descent.
      float reach=smoothstep(2.43,3.92,course);
      float wall=n(d.xy*vec2(1.66,1.8)+vec2(.047*clock,.57-.54*course));
      float haze=.474+.28*(wall-.5)+.071*(m-.82)+.032*d.y;
      float west=exp(-2.76*dot(d.xy-vec2(-.48,.12),d.xy-vec2(-.48,.12)));
      float shade=smoothstep(1.88,2.46,course);
      haze+=(.21*west-.104)*(1.-shade)-.1*shade+.07*shade*d.y;
      vec3 basin=haze*vec3(.82,.914,1.16);
      vec3 skyline=.6*basin+vec3(.158,.172,.21)*(.91+d.y)+l*vec3(1.43,1.58,2.20);
      // Deeper, slightly violet lee sides flank the diffuse middle.
      vec2 windowXY=d.xy/max(.25,-d.z);
      float cool=n(windowXY*vec2(2.5,1.2)+vec2(.018*clock,-course*.6));
      basin+=vec3(.35,.36,.31)*(.57-cool)-.037;
      basin=max(basin,vec3(.106,.125,.19));
      c=mix(basin+.136*l,skyline,reach);
      // Beyond the last opening the eye looks across the lower bank.
      // Let its dark foot meet the platform and draw in the high sky.
      float hall=smoothstep(3.41,4.11,course);
      vec2 label=windowXY*vec2(.465,.793)+vec2(.367,.62)+.019*vec2(sin(.23*clock),cos(.19*clock));
      float lettering=texture2D(readings,label).a;
      vec3 bay=skyline*(.79+.31*smoothstep(.03,.44,d.y));
      bay=mix(bay,vec3(.384,.419,.503),.32*smoothstep(.13,.31,-d.y));
      bay+=vec3(.48,.52,.61)*lettering;
      c=mix(c,bay,hall);
      vec2 coords=windowXY*vec2(.568,.833)+vec2(.495,.50-.58*(course-1.));
      coords+=.018*vec2(sin(clock*.26),cos(clock*.35));
      float faint=texture2D(readings,coords).a;
      c+=faint*vec3(.43,.45,.55)*(1.-smoothstep(1.77,2.36,course));
      c+=.019*(hash(gl_FragCoord.xy)-.5);`:'c+=.039*(hash(gl_FragCoord.xy)-.5);'}

      gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }));
  sky.renderOrder=-20;
  return sky;
}
function makeDust(root){
  let seed=102;
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const a=new Float32Array(3600*3);
  for(let i=0;i<a.length;i+=3){a[i]=rand()*34-17;a[i+1]=rand()*22-11;a[i+2]=rand()*24-17;}
  const dust=new T.Points(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(a,3)),
    new T.PointsMaterial({color:0xeaf5ff,size:.022,transparent:true,opacity:.62,depthWrite:false}));
  if(voyager){
    // Keep flakes passing near the camera soft even when the point
    // sprite covers several pixels. Fade them out before the near plane.
    dust.material.onBeforeCompile=shader=>{
      shader.vertexShader='varying float dustFade;\n'+shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\ndustFade=smoothstep(.65,2.65,-mvPosition.z);');
      shader.fragmentShader='varying float dustFade;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',
        'diffuseColor.a*=dustFade*(1.-smoothstep(.06,.5,length(gl_PointCoord-.5)));\n#include <opaque_fragment>');
    };
    dust.material.customProgramCacheKey=()=> 'thaw-dust';
  }
  root.add(dust);
  return dust;
}
const voussoirs=[
  [64,38,56,34,86,36,46],
  [47,146,28,33,45,61],
  [54,26,90,39,41,42,68],
];
function gate(r,i,stone,linear,frostField){
  const circle=new T.Group();
  const slices=voyager?voussoirs[i]:Array(6+i%3).fill(360/(6+i%3));
  const rock=stone.clone(), beam={value:0};
  rock.customProgramCacheKey=()=> 'frost-sky-cut';
  rock.onBeforeCompile=shader=>{
    stone.onBeforeCompile(shader);
    shader.uniforms.beam=beam;
    shader.fragmentShader='uniform float beam;\n'+shader.fragmentShader;
  };
  const glow=new T.MeshBasicMaterial({color:new T.Color(2.3,3.2,5),transparent:true,depthWrite:false});
  const arcs=[];
  let azimuth=0;
  for(let j=0;j<slices.length;j++){
    const span=slices[j]*pi/180;
    // A regularly subdivided volume keeps vertices across the entire arch, including the broad flats.
    const width=r*span-.038;
    const geo=new T.BoxGeometry(width,.89,.88,Math.max(28,Math.ceil(40*span)),12,12);
    const p=geo.attributes.position, normal=geo.attributes.normal;
    const inner=new T.Vector3(width/2-.114,.445-.114,.44-.114);
    const v=new T.Vector3(), core=new T.Vector3(), dir=new T.Vector3();
    for(let k=0;k<p.count;k++){
      v.fromBufferAttribute(p,k);
      core.copy(v).clampScalar(-10,10);
      for(const axis of ['x','y','z'])core[axis]=T.MathUtils.clamp(v[axis],-inner[axis],inner[axis]);
      dir.subVectors(v,core).normalize();
      v.copy(core).addScaledVector(dir,.114);
      const a=v.x/r, rad=v.y+r, sin=Math.sin(a), cos=Math.cos(a);
      const nick=.009*Math.sin(v.x*13+v.z*8+j)*Math.sin(v.x*5+v.y*15+i);
      p.setXYZ(k,sin*rad,cos*rad-r,v.z+nick);
      normal.setXYZ(k,dir.x*cos+dir.y*sin,dir.y*cos-dir.x*sin,dir.z);
    }
    const pivot=new T.Group();
    const arc=mesh(pivot,geo,rock);
    const rim=mesh(pivot,new T.TorusGeometry(r-.443,.066,6,48,span-.023),glow);
    rim.rotation.z=pi/2-span/2+.011;
    rim.position.set(0,-r,.25);
    arc.position.y=r;
    const part=new T.Group();
    part.rotation.z=azimuth+span/2;
    part.userData.angle=span;
    azimuth+=span;
    part.add(pivot);circle.add(part);
    arcs.push({pivot,arc,rim,j,span});
  }
  const glowHalo=veil(r-.504,true);
  lightArcVeil(glowHalo,frostField,linear);
  circle.add(glowHalo);
  glowHalo.position.z=.457;
  const pose={};
  return {circle,pose,update(s,t){
    if(voyager){
      const close=pose.closed,open=1-close;
      const current=pose.power;
      // More light on the last two cuts as the joint meets its neighbour.
      beam.value=current*(linear?1:.45);
      glow.opacity=(linear?.66:.45)*current;
      glowHalo.material.uniforms.gain.value=(linear?3.28:1.13)*current;
      glowHalo.material.uniforms.t.value=t;
      glowHalo.visible=current>.0005;
      circle.rotation.z=.24+i*.78+t*.035+open*(i%2?-1.24:.82);
      circle.rotation.y=(i%2?-.43:.35)*open+.032*Math.sin(t*.47+i);
      for(const {pivot,arc,rim,j,span} of arcs){
        const phase=i*4.61+j*2.38;
        // The long sweep is a carrier. The smaller keystones turn on
        // their own axes before the last inward movement.
        const end=Math.min(1,1.06/span);
        const hinge=smooth(open,.07,1)*end*end;
        const spread=open*(.81+.33*Math.sin(phase+.3))*(.67+.33*end+.17*(1-smooth(span,.46,.74)))+.18*Math.sin(open*pi);
        pivot.position.set(.06*hinge*Math.sin(phase),r+spread,open*Math.sin(phase)*1.64);
        arc.position.y=0;
        pivot.rotation.x=hinge*Math.cos(phase+.3)*1.02;
        pivot.rotation.z=hinge*Math.sin(phase+.21)*.38;
        pivot.rotation.y=hinge*Math.sin(phase)*.58;
        rim.visible=current>.002;
      }
      return;
    }
    const close=smooth(s,1.78+i*.24,2.38+i*.245),open=1-close;
    circle.rotation.z=.6*i+t*.035+open*.84;
    circle.rotation.y=(i%2?-.58:.48)*open+.04*Math.sin(t*.47+i);
    glow.opacity=(linear ? .52 : .34)*close*close;
    glowHalo.material.uniforms.gain.value=(linear ? 2.45 : .89)*close*close;
    glowHalo.material.uniforms.t.value=t;
    for(const {pivot,arc,rim,j} of arcs){
      pivot.position.set(0,r+(j%3)*.57*open,open*Math.sin(6*i+1.38*j)*2.4);
      arc.position.y=0;
      pivot.rotation.x=open*Math.sin(j*4.2)*1.24;
      pivot.rotation.z=open*Math.cos(j*2.8)*.95;
      rim.visible=close>.02;
    }
  }};
}
function makeFloor(stone){
  const mat=stone.clone();
  mat.color.setHex(0x656b7e);
  mat.transparent=true;
  mat.normalScale.set(.53,.53);
  mat.onBeforeCompile=shader=>{
    stone.onBeforeCompile(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      float radius=length(localIce.xz);
      float fissures=.12*exp(-17.*abs(radius-1.19))+.065*exp(-26.*abs(radius-2.19));
      float grout=.78*exp(-5.*abs(radius-5.88))+.53*exp(-8.*abs(radius-2.12));
      float innerLip=exp(-26.*abs(radius-2.85));
      float score=exp(-56.*abs(radius-1.20))+.60*exp(-66.*abs(radius-2.86));
      float shade=exp(-6.4*abs(radius-2.16))*smoothstep(2.07,2.15,radius);
      float flake=smoothstep(.12,.33,abs(cuts)+.46*abs(grit));
      outgoingLight*=(1.-fissures-grout*.75-.30*innerLip-.49*shade)*(.94+.28*flake);
      outgoingLight+=vec3(.08,.117,.18)*score;
      outgoingLight+=vec3(.21,.34,.53)*grout;
      float veil=smoothstep(5.42,9.80,radius)*(.90+.20*frost);
      float shelfRim=exp(-3.33*abs(radius-5.84));
      outgoingLight+=vec3(.54,.71,1.22)*shelfRim;
      vec3 haze=vec3(.24,.29,.405)+vec3(.14,.14,.16)*smoothstep(-3.,8.,localIce.x);
      outgoingLight=mix(outgoingLight,haze,clamp(veil,0.,1.));
      diffuseColor.a*=1.-smoothstep(6.6,10.2,radius);
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey=()=> 'dais';
  return mat;
}
function dais(rock){
  const base=new T.Group();
  const light=new T.MeshBasicMaterial({color:new T.Color(1.9,2.7,4.5)});
  const pieces=[],rims=[];
  for(let i=0;i<7;i++){
    const r=[2.12,2.86,3.85,4.18,5.9,7.1,10.3][i],y=-2.48-[0,.153,.184,.301,.34,.644,.692][i];
    const g=new T.CylinderGeometry(r-.025,r,.32,128,1);
    if(i===4)rims.push(new T.RingGeometry(r-.245,r+.015,160).rotateX(-pi/2).translate(0,y+.171,0));
    if(i===4||i===0)rims.push(new T.CylinderGeometry(r+.008,r+.01,i?.308:.045,128,1,true).translate(0,y+(i?.004:.046),0));
    pieces.push(g.translate(0,y,0));
  }
  mesh(base,mergeGeometries(pieces),rock);
  light.transparent=true;
  mesh(base,mergeGeometries(rims),light);
  const crown=mesh(base,new T.TorusGeometry(2.65,.074,10,128),light.clone());
  crown.material.transparent=true;
  crown.material.depthWrite=false;
  crown.name='crown';
  crown.position.y=3.57;
  crown.rotation.x=pi/2;
  const aura=veil(2.65);
  aura.material.uniforms.gain.value=1.8;
  aura.position.z=.035;
  crown.add(aura);
  const shadow=mesh(base,new T.PlaneGeometry(4.9,4.9),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{contact:{value:new T.Vector2()}},vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v;uniform vec2 contact;
    void main(){
      vec2 uv=v-.5;
      // A diffuse penumbra under the tern. The seal and cutter rest
      // directly on the snow, with tighter occlusion beneath the keel.
      float sky=.46*exp(-17.*dot(uv,uv));
      vec2 q=(uv+vec2(.014,.018))*vec2(4.8,10.5);
      float seal=contact.x*exp(-dot(q,q));
      q=uv*vec2(4.,15.);
      float keel=contact.y*exp(-dot(q,q));
      float occlusion=1.-(1.-sky)*(1.-.82*(seal+keel));
      gl_FragColor=vec4(.047,.068,.117,occlusion);
    }`
  }));
  shadow.name='Ground contact';
  shadow.renderOrder=2;
  shadow.rotation.x=-pi/2;
  shadow.position.y=-2.31;
  return base;
}
export function createPassage(textures,linear=false,renderer=null){
  const group=new T.Group(), sky=makeSky(group),dust=makeDust(group);
  // Suspended snow shares the arches' travel, so the nearby grains
  // slip past the eye faster than the distant nucleus. Span the whole
  // tunnel in depth without displacing the gallery sky.
  const snow=dust.geometry.getAttribute('position');
  const flakes=new Float32Array(snow.count*3);
  for(let i=0;i<snow.count;i++){
    flakes[i*3]=snow.getY(i)*.62;
    flakes[i*3+1]=snow.getX(i)*.29;
    flakes[i*3+2]=snow.getZ(i)*2.45-12;
  }
  const stream=new T.Points(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(flakes,3)),dust.material.clone());
  stream.material.onBeforeCompile=dust.material.onBeforeCompile;
  stream.material.customProgramCacheKey=dust.material.customProgramCacheKey;
  stream.material.size=.029;
  stream.frustumCulled=false;
  group.add(stream);
  const gallery=createExhibits(), flock=createFlock(renderer);
  const stone=new T.MeshStandardMaterial({color:0x78859e,roughness:.48,normalMap:textures.snow008Nor,
    normalScale:new T.Vector2(.36,.36),metalness:.17});
  stone.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 localIce;\n'+shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlocalIce=position;');
    shader.fragmentShader='varying vec3 localIce;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 uvRock = localIce.xz*.26 + localIce.y*vec2(.04,.26);
      float frost = texture2D(normalMap, uvRock).r - .5;
      float cuts = texture2D(normalMap, uvRock*3.5).g - .5;
      float grit = texture2D(normalMap, uvRock*11.).g - .5;
      float edge = 1.-smoothstep(.0,.13,abs(localIce.z-.4));
      diffuseColor.rgb *= .88 + .96*frost + .42*cuts + .23*grit + .11*edge;
    `);
  };
  const iceRing=makeArcIce(stone), frostField=buildFrostField();
  const gates=(voyager?[0,1,2]:[0,1,2,3]).map(i=>gate(3.15,i,iceRing,linear,frostField));
  const deck=dais(makeFloor(stone)), crown=deck.getObjectByName('crown'), core={};
  const vortex=voyager?null:makeVortex();
  if(vortex)group.add(vortex);
  const curtain=makeCurtain();
  const contact=deck.getObjectByName('Ground contact');
  const cloud=flock.group.children[0];
  const mass=cloud.material.uniforms.weights.value;
  if(voyager){
    // Centre pad at local y = -1.865. Keep the ceiling independent.
    for(const mesh of deck.children)if(mesh!==crown)mesh.position.y+=.455;
  }
  const glass=curtain.geometry.parameters;
  cloud.material.uniforms.glass.value.set(glass.radiusBottom,glass.radiusTop,
    curtain.position.y-.5*glass.height,glass.height);
  const field=new T.Group();field.add(deck,flock.group,curtain);
  group.add(field,...gallery.objects,...gates.map(g=>g.circle));
  const edge=new T.DirectionalLight('#c2dfff',2.4);
  edge.position.set(-5,2,-6);
  group.add(edge);
  let focus=0, membrane=0, linearRings=false;
  const marks=[[-.64,1.18,.55],[1.24,.54,.19],[-1.12,-.74,.31],[.34,-.86,.42],[.13,1.8,.25],[-.92,-1.46,.09]];
  const points=Array.from({length:marks.length+1},()=>new T.Vector3());
  const probe=new T.Raycaster(), point=new T.Vector2();
  const shells=gallery.objects.map(o=>o.getObjectByName('Refracting ice'));
  function hitPlate(index,camera,x,y){
    const shell=shells[index];
    if(!shell || !gallery.objects[index].visible)return false;
    probe.setFromCamera(point.set(x,y),camera);
    return probe.intersectObject(shell,false).length>0;
  }
  function projectPlate(index,camera){
    const ice=gallery.objects[index].children[0];
    ice.updateWorldMatrix(true,false);
    for(let i=0;i<marks.length;i++)points[i].fromArray(marks[i]).applyMatrix4(ice.matrixWorld).project(camera);
    points[marks.length].setFromMatrixPosition(gallery.objects[index].matrixWorld).project(camera);
    return points;
  }
  function frame(s,t,dt,pointer,reduced,camera,pose,detail,index){
    if(voyager)s=flightStation(s);
    const portrait=Math.max(1,.86/camera.aspect);
    // In a tall viewport the block occupies much less of the image height.
    // Let the next specimen enter before the first one has entirely left.
    const tall=smooth(portrait,1,1.89);
    // Keep optical depth stable as the vertical camera pulls back.
    const flightFog=smooth(s,1.68,2.09)*(1-smooth(s,3.48,3.98));
    if(group.parent?.fog)group.parent.fog.density=.016*T.MathUtils.lerp(1,1/portrait,flightFog);
    const mist=smooth(s,1.58,2.36);
    const fly=smooth(s,1.99,3.65);
    const land=voyager?smooth(s,3.46,4.23):smooth(s,3.29,4.06);
    const near=voyager?smooth(s,3.08,3.51):smooth(s,2.96,3.46);
    const rise=smooth(s,4.35,4.95);
    focus=T.MathUtils.lerp(focus,Number(detail),reduced?1:1-Math.exp(-dt*5));
    camera.clearViewOffset();
    camera.fov=43;
    const z=8.4*portrait;
    // No tracking in the portal. Translation and the waist of the snow
    // cloud belong to the moving camera until the platform is visible.
    const stand=voyager?smooth(s,3.52,3.79):land;
    const tracking=reduced?0:1-smooth(s,1.7,2.0)+stand;
    const framing=smooth(land,.23,.99)*(1-rise);
    const parallax=reduced ? 0 : framing*(1-.85*tall);
    const cx=tracking*(pose.hoverYaw*3+(pose.chamberYaw||0)*.84);
    camera.position.set(cx,.12+tracking*pose.hoverPitch*2,z-focus*1.65);
    camera.lookAt(9.85*parallax*pose.hoverYaw,.075*framing+parallax*pose.hoverPitch*5.36,0);
    camera.updateProjectionMatrix();camera.updateMatrixWorld();
    sky.position.copy(camera.position);
    sky.material.uniforms.clock.value=t;
    sky.material.uniforms.light.value=mist;
    sky.material.uniforms.course.value=s;
    dust.position.set(Math.sin(.2*t)*2,Math.cos(.21*t)*1.7,2*Math.sin(t*.13));
    dust.rotation.z=t*.019;
    stream.visible=voyager && !reduced && s>2.04 && s<3.72;
    if(stream.visible){
      const distance=runout(s);
      const gain=smooth(s,2.04,2.43)*(1-smooth(s,3.38,3.72));
      stream.position.set(0,0,z-8+distance);
      stream.material.opacity=.56*gain;
    }
    for(let i=0;i<2;i++){
      const o=gallery.objects[i],local=s-(i?1.55:1);
      // Keep the specimen readable at either resting edge. Use the
      // original flight beyond the gap, including the approach to gate 1.
      const between=i ? local<0 : local>0;
      const span=Math.abs(local);
      const track=voyager && !reduced
        ? Math.sign(local)*(2.90-2.15*tall)*smooth(span,between?.15:.06,.315) : 0;
      const speed=between ? 7.5+4.3*smooth(span,.15,.31) : 11.8;
      o.position.y=(local*speed+track+(i?-.132:.392)*tall)*portrait;
      if(voyager && !reduced){
        // Bring the following block out of depth, already turning.
        // At rest preserve the measured screen footprint and pick ray.
        const leaving=smooth(Math.abs(local),.06,.42);
        o.position.z=-leaving*(local<0?3.35:1.64)*portrait;
        o.position.x=leaving*(i?-1:1)*.94;
      }else o.position.z=o.position.x=0;
      o.rotation.y=local*(voyager&&!reduced?3.33:1.75)+(pose.chamberYaw||0);
      o.rotation.x=(pose.chamberPitch||0);
      o.visible=Math.abs(o.position.y)<8.75*portrait;
    }
    if(s<2.04)gallery.update(t,pointer,reduced);
    linearRings=linear && s>2.04 && s<3.53;
    membrane=0;
    for(const [i,g] of gates.entries()){
      const pos=g.circle.position;
      if(voyager){
        const step=ringPose(i,s,portrait,g.pose);
        pos.set(step.x,step.y,z-step.depth);
        g.circle.visible=s>1.56&&step.depth>-.97;
        if(g.circle.visible){
          g.update(s,t);
          if(!reduced)membrane=Math.max(membrane,step.frost*.70);
        }
        continue;
      }
      pos.set(Math.sin(i*3.8)*(i===3?.14:.68),(-1+smooth(s,1.65,2.19))*10*portrait,
        z-13-i*6.6+fly*35-(i===3?2.58*(1-smooth(s,3.07,3.48)):0));
      g.circle.visible=s>1.6 && pos.z<z+3;
      if(g.circle.visible){
        g.update(s,t);
        // Fade each film just before crossing its actual plane.
        const depth=z-pos.z;
        if(!reduced)membrane=Math.max(membrane,
          smooth(s,2.28,2.53)*smooth(depth,.58,3.21)*(1-smooth(depth,4.,7.8)));
      }
    }
    if(vortex)vortex.visible=s>2.12&&s<3.58;
    if(vortex?.visible){
      const u=vortex.material.uniforms;
      vortex.position.z=z-35+near*(35-z+.3);
      vortex.scale.setScalar(2.5-1.06*near);
      u.clock.value=t;
      u.open.value=smooth(s,3.38,3.64);
      u.power.value=smooth(s,2.36,2.70)*(1-smooth(s,3.19,3.58))*(linear ? 2.08-1.74*near : .55-.42*near);
    }
    field.visible=s>(voyager?2.242:2.98);
    if(field.visible){
      const approach=voyager?smooth(s,3.08,3.48):1;
      deck.visible=approach>.002;
      if(voyager) {
        nucleus(s,portrait,core);
        deck.position.y=-13.7*(1-approach);
        deck.children[0].material.opacity=approach;
        deck.children[1].material.opacity=approach;
        cloud.material.uniforms.gather.value.set(core.fold,core.condense,core.spark);
      }
      curtain.visible=land>.76;
      crown.visible=land>.65;
      // The widening torus used to cut through the lens while turning
      // across the horizon. Keep the whole lamp, including its veil,
      // inside the orbit. Let the eye pass the lamp before it appears.
      const aperture=voyager?smooth(land,.78,.965):smooth(land,.65,.94);
      crown.material.opacity=aperture*.43;
      crown.children[0].material.uniforms.gain.value=aperture*1.02;
      curtain.material.uniforms.clock.value=t;
      curtain.material.uniforms.power.value=smooth(land,.76,1)*(1-rise);
      crown.scale.setScalar(1+(voyager?1.7:6)*(1-land));
      crown.visible=aperture>.0001;
      const emerge=voyager?1:smooth(s,3.16,3.54);
      flock.group.scale.setScalar(.001+.999*emerge);
      flock.group.visible=emerge>.005;
      field.scale.setScalar(voyager?1:.001+.999*smooth(s,2.98,3.30));
      crown.children[0].material.uniforms.t.value=t;
      const axial=voyager?z-core.distance:-(1-near)*32;
      field.position.set(0,(voyager?2.0:1.7)*rise,axial-z*rise*(voyager?.40:.82));
      field.rotation.x=1.55-1.574*land;
      field.rotation.y=.34*(1-land);
      const hand=stand>0 && s<4.43 && !(pointer?.contact && (pose.retreat||pose.roof)) ? pointer : null;
      flock.update(t,dt,hand,reduced,index,stand);
      flock.group.rotation.y=.36*(1-land)+(reduced?0:cx*.23);
      if(voyager){
        const planted=mass.y+mass.z;
        // Remove free-flight heave and most pitch while the sculpture
        // rests on the dais. Keep horizontal rotation and the surface wake.
        cloud.position.y=mass.x*cloud.position.y-.182*mass.y-.138*mass.z;
        cloud.rotation.x*=1-.91*planted;
        cloud.rotation.z*=1-.9*planted;
        field.position.y-=.19*land-.152*framing;
        field.position.z+=framing*(.96-.85*tall);
        contact.material.uniforms.contact.value.set(mass.y,mass.z);
        contact.rotation.z=flock.group.rotation.y+cloud.rotation.y;
        contact.material.visible=core.fold<.45;
      }
      flock.advect?.(cloud,camera,hand,dt);
    }
  }
  function projectStand(camera){
    return field.localToWorld(points[0].set(0,.46,0)).project(camera);
  }
  return {group,frame,projectPlate,hitPlate,projectStand,get membrane(){return membrane;},get linearRings(){return linearRings;},dispose(){
    frostField.dispose();
    gallery.dispose();flock.dispose();
    sky.material.uniforms.readings.value?.dispose();
    group.traverse(o=>{o.geometry?.dispose();if(!Array.isArray(o.material))o.material?.dispose();});
  }};
}

