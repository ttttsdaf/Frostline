const curve=t=>t*(1.32-.32*t*t);
import {courseBlock} from './courses.js';
import * as T from 'three';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
const {sin,cos,PI,min,max,hypot,abs}=Math;
const {smoothstep:S,lerp:L}=T.MathUtils;
const world=new T.Vector3(),p=new T.Vector3();
// Coordinates along the intrados, starting at the right foot.
const spring=1.14, radius=.89, end=Math.PI*radius;
const bounds=[-1.30,-.402,.264,1.02,1.69,end-.235,end+.39,end+1.30];
function voussoir(mesh,i,wear,refit){
  const joints=refit?[-1.30,-.409,.407,1.116,1.732,end-.395,end+.409,end+1.30]:bounds;
  const box=new T.BoxGeometry(2,2,2,18,22,28);
  const g=box, a=g.attributes.position, rgb=[],edges=[];
  const inverse=mesh.matrixWorld.clone().invert();
  const seed=4.26*i;
  const half=(joints[i+1]-joints[i])/2-.003;
  const mid=(joints[i+1]+joints[i])/2;
  for(let n=0;n<a.count;n++){
    const x=curve(a.getX(n)),y=curve(a.getY(n)),z=curve(a.getZ(n));
    const r=(refit ? .042 : .036)+wear*(.012*sin(6*z+4*y+seed)+.007*sin(14*x-9*y+seed)+.004*sin(16*z+13*y));
    const dx=x*.336,dy=y*half,dz=z*.81;
    p.set(dx,dy,dz);
    world.set(.336-r,half-r,.81-r);
    p.clamp(world.clone().negate(),world);
    world.set(dx,dy,dz).sub(p).normalize();
    const corner=1-max(abs(world.x),abs(world.y),abs(world.z));
    const chip=wear*S(corner,0,.21)*(.006+.015*S(sin(13*z+9*x+seed)*cos(11*y-7*z),.32,1));
    p.addScaledVector(world,r-chip);
    const l=p.z/1.62+.5;
    const rough=wear*(.004*sin(15*p.y+3*p.x+seed)*cos(13*p.z-seed)+.002*cos(24*p.y+33*p.z+7*p.x));
    const arc=mid+p.y+.013*sin(6*p.z+mid)*wear+.018*p.x;
    const angle=Math.max(0,Math.min(PI,arc/radius));
    const rad=radius+p.x*(refit ? .923 : 1)+rough+.012*sin(6*arc+2*l)*wear;
    const u=.12+(refit ? .24 : .16)*l+rad*cos(angle)+wear*.012*sin(4*arc-3*l);
    const h=spring+rad*sin(angle)+min(arc,0)-max(arc-end,0);
    const back=Math.sqrt(max(.1,(refit?2.774:2.728)**2-u*u));
    const lip=(refit?4.155:4.182)+.018*u+.014*cos(4*arc)*wear+rough;
    const w=L(back,lip,l);
    const height=h*(.97+.03*l)+.008*sin(w*6+u*2)*wear;
    world.set(-.196+.887*u+.462*w,height,.285-.462*u+.887*w).applyMatrix4(inverse);
    a.setXYZ(n,world.x,world.y,world.z);
    const occlusion=.34+.62*max(S(x,.84,1),S(z,.87,1));
    edges.push(half-abs(p.y),.336-p.x,.81-p.z);
    rgb.push(occlusion,.55,occlusion*.63);
    const uv=g.attributes.uv;
    uv.setXY(n,uv.getX(n)*.53,uv.getY(n)*.76);
  }
  g.setAttribute('edgeData',new T.Float32BufferAttribute(edges,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  return refit ? patina(mesh,g) : smooth(g);
}
// Weld only positions for normal calculation. Keep UV islands independent.
function smooth(g){
  const h=new T.BufferGeometry();
  h.setAttribute('position',g.attributes.position);
  h.setIndex(g.index);
  const tmp=mergeVertices(h,.0001);
  tmp.computeVertexNormals();
  const n=tmp.attributes.normal, idx=tmp.index;
  const dst=g.attributes.normal||new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
  for(let j=0;j<idx.count;j++)dst.copyAt(g.index.getX(j),n,idx.getX(j));
  g.setAttribute('normal',dst);
  g.deleteAttribute('tangent');
  g.computeBoundingBox();g.computeBoundingSphere();
  return g;
}
function shoulder(m){
  const g=m.geometry, a=g.attributes.position;
  const inv=m.matrixWorld.clone().invert();
  const layer=m.name.includes('cap')?5:+m.name[7];
  const offset=[.047,.119,.099,.177,.107,.0][layer];
  for(let j=0;j<a.count;j++){
    p.fromBufferAttribute(a,j).applyMatrix4(m.matrixWorld);
    const x=p.x+.196,z=p.z-.285,y=p.y,t=Math.atan2(x,z);
    const far=S(abs(Math.atan2(.887*x-.462*z,.462*x+.887*z)),.36,.86);
    const yaw=t+offset*(layer>2?1:far)+.026*sin(5*t+layer)*far+.022*sin(y*2.7+3*t);
    const wind=.013*sin(6*t+2*y)+.01*cos(8*y-4*t)+.006*sin(15*y+5*t);
    const rad=hypot(x,z)+(.018+wind)*S(y,0,.66)+.05*S(y,2.1,3.22)*(1-S(y,3.64,4.45));
    const h=y+(.040*sin(2.9*y+2*t)+.022*sin(5*t+y)+.042)*S(y,.04,1.1)*(1-S(y,3.42,4.5));
    p.set(-.196+rad*sin(yaw),h,.285+rad*cos(yaw)).applyMatrix4(inv);
    a.setXYZ(j,p.x,p.y,p.z);
  }
  smooth(g);
}
import {ImprovedNoise} from 'three/addons/math/ImprovedNoise.js';
const weather = new ImprovedNoise();
// Couple a shallow erosion field to the amount of crust retained.
// Inset the exposed rind only. Leave the load-bearing joint surfaces intact.
function patina(mesh,g){
  const a=g.attributes.position,edge=g.attributes.edgeData,color=g.attributes.color;
  const seed=mesh.userData.brickId*.568;
  for(let i=0;i<a.count;i++){
    const x=a.getX(i),y=a.getY(i),z=a.getZ(i);
    const u=x+seed,v=y-.37*seed,w=z+.61*seed;
    const flow=weather.noise(2.7*u,3.5*v+u*.9,2.7*w);
    const pock=weather.noise(7*u+flow,6*v,6.9*w);
    const crust=S(.8*flow+.45*pock,-.42,.42);
    const r=min(edge.getY(i),edge.getZ(i));
    const cut=edge.getX(i);
    color.setY(i,crust);
    if(r>.012||cut<.046)continue;
    const depth=(1-S(r,.0,.012))*S(cut,.046,.094)*(.009*(1-crust)+.004*S(-pock,.0,.45));
    if(mesh.userData.isArch){
      const along=edge.getZ(i)<edge.getY(i);
      // Shelter-local normal of the outer barrel or terminal face.
      const h=Math.max(0,y+mesh.position.y-spring);
      const lateral=(x+mesh.position.x+.196)*.887-(z+mesh.position.z-.285)*.462-.27;
      const inv=1/Math.max(.1,hypot(lateral,h));
      a.setXYZ(i,x-depth*(along?.462:.887*lateral*inv),y-depth*(along?0:h*inv),z-depth*(along?.887:-.462*lateral*inv));
    }else{
      const dx=x+mesh.position.x+.196,dz=z+mesh.position.z-.285,dy=max(0,y+mesh.position.y-1.64);
      const q=depth/Math.max(.1,hypot(dx,dy,dz));
      a.setXYZ(i,x-q*dx,y-q*dy,z-q*dz);
    }
  }
  return smooth(g);
}

function *pieces(root,options){
 const refit=options.get("cut")==="beds";
 root.updateMatrixWorld(true);
 const blocks=[];
 root.traverse(m=>{if(m.isMesh&&m.name.startsWith('brick_'))blocks.push(m);});
 for(const m of blocks){
   if(m.name.includes('arch')){
     const i=m.name.endsWith('_L')?6:m.name.endsWith('_R')?0:1+Number(m.name.slice(-2));
     m.geometry=voussoir(m,i,options.get('cut')==='clean'?0:refit ? .36 : 1,refit);
   }else if(refit)m.geometry=courseBlock(m,g=>patina(m,g));
   else if(options.get('cut')==='all')shoulder(m);
   yield m;
 }
}
export function sculpt(root,options){
 for(const _ of pieces(root,options)){ /* synchronous study and mesh tests */ }
}
export async function buildShelter(root,yieldFrame){
 let start=performance.now();
 for(const _ of pieces(root,new URLSearchParams('cut=beds'))){
   if(performance.now()-start>22){
     await yieldFrame();
     start=performance.now();
   }
 }
}

