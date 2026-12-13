const curve=t=>t*(1.32-.32*t*t);
import * as T from 'three';
import {ImprovedNoise} from 'three/addons/math/ImprovedNoise.js';
const {sin,cos,PI,min,max,abs,hypot}=Math;
const {smoothstep}=T.MathUtils;
const noise=new ImprovedNoise();
const field=(x,y,z)=>noise.noise(x+7.15,y-.72,z+3.47);
const centreY=1.64;
const toe=-.128;
const latitude=[toe,.787,centreY,centreY+.303*2.75,centreY+.638*2.75,centreY+1.01*2.75,centreY+PI*2.75/2];
// Each seam is authored once. The first two beds have a missing span for the gate.
const courses=[
 [-62,-29,-4,17,44,71,98,126,154,182,211,240,269,298],
 [-58,-25,3,19,44,76,108,140,172,203,235,268,302],
 [-65,-33,-5,22,50,77,103,130,158,184,212,239,266,295],
 [-73,-47,-23,11,42,77,112,147,182,217,252,287],
 [-71,-36,-9,29,67,102,142,180,216,252,289],
 [-14,76,166,256,346]
];
export function courseBlock(m,shape) {
 const layer=m.name.includes('_cap')?5:+m.name[7];
 const id=Number(m.name.slice(-2));
 const i=layer===1&&id>=3?id+1:id;
 const angles=courses[layer];
 const start=angles[i]*PI/180,stop=angles[i+1]*PI/180;
 const h0=latitude[layer],h1=latitude[layer+1];
 const central=(stop+start)/2;
 // Reset each rotation centre to the new solid. Preserve its original upward bias.
 const radial=new T.Vector3().fromArray(m.userData.radialDir).transformDirection(m.parent.matrixWorld);
 const flat=hypot(radial.x,radial.z);
 radial.set(sin(central)*flat,radial.y,cos(central)*flat);
 const invParent=m.parent.matrixWorld.clone().invert();
 m.userData.radialDir=radial.transformDirection(invParent).toArray();
 const approx=.5*(h0+h1)-centreY, phi=max(approx/2.75,0);
 m.position.set(-.196+2.44*cos(phi)*sin(central),centreY+min(0,approx)+2.44*sin(phi),.285+2.44*cos(phi)*cos(central)).applyMatrix4(invParent);
 m.updateMatrixWorld(true);
 const inv=m.matrixWorld.clone().invert();
 const g=new T.BoxGeometry(2,2,2,20,16,8),a=g.attributes.position;
 const rgb=[],edges=[];
 const p=new T.Vector3(),q=new T.Vector3(),v=new T.Vector3();
 const hy=(h1-h0)*.5-.008;
 const hx=(stop-start)*1.3*cos(phi)-.004;
 const hz=.289;
 const seed=m.userData.brickId*.71;
 for(let j=0;j<a.count;j++){
   const X=curve(a.getX(j)),Y=curve(a.getY(j)),Z=curve(a.getZ(j));
   const f=field(X*1.6+seed,Y*1.12,Z*.78);
   const r=.079+.046*f+.015*sin(seed);
   // Spherical fillet in an unrolled block, with selective erosion only along exposed edges.
   q.set(hx-r,hy-r,hz-r);
   p.set(X*hx,Y*hy,Z*hz);
   v.copy(p);p.clamp(q.multiplyScalar(-1),q.clone().negate());
   v.sub(p).normalize();
   const nick=smoothstep(1-max(abs(v.x),abs(v.y),abs(v.z)),0,.27);
   const erosion=nick*(.006+.019*smoothstep(field(X*4+seed,Y*3,Z*2),.06,.6));
   p.addScaledVector(v,r-erosion);
   const h=p.y+(h0+h1)/2;
   const d=h-centreY;
   const lat=max(0,d/2.75);
   const th=central+p.x/(hx+.004)*(stop-start)/2;
   const rt=2.46+p.z;
   const rho=rt*cos(lat);
   const y=centreY+min(d,0)+rt*sin(lat)*1.022;
   const x=rho*sin(th),z=rho*cos(th);
   const far=1-smoothstep(z*.887+x*.462,1.7,2.3)*(1-smoothstep(y,2.28,2.72));
   const cr=field(1.3*x,1.3*y,1.3*z), fine=field(4*x,4*y,4*z);
   const press=(.035*cr+.008*fine+.012*field(x+seed,y*1.5,z)-.018*(1.+sin(seed*3.2)))*smoothstep(Z,.54,.91);
   const r2=rho+(.007-.060*(1-smoothstep(y,.0,1.13))+press)*cos(lat);
   const omega=th+(.016*field(.78*x,.8*y,.9*z)+.005*cr+.014*sin(2*y+th))*far;
   const lift=(.021*field(.6*x,.94*y,.6*z)+.009*cr+.024*cos(1.4*x+.35*z))*smoothstep(y,.1,1.45);
   q.set(-.196+r2*sin(omega),y+lift+press*sin(lat),.285+r2*cos(omega)).applyMatrix4(inv);
   a.setXYZ(j,q.x,q.y,q.z);
   g.attributes.uv.setXY(j,g.attributes.uv.getX(j)*.69,g.attributes.uv.getY(j)*.51);
   const ao=.38+.57*smoothstep(Z,.65,1);
   rgb.push(ao,.49,ao*.63);
   edges.push(min(hx-abs(p.x),hy-abs(p.y)),hz-p.z,2);
 }
 g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
 g.setAttribute('edgeData',new T.Float32BufferAttribute(edges,3));
 return shape(g);
}
