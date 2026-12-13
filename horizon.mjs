// Local offline bake, use the decoder and deformed vertices from the shipped build.
import fs from 'node:fs';
import {createRequire} from 'node:module';
import * as T from 'three';
import {prepareTerrain} from './v2-terrain.js';
import {sunGLSL} from './winter.js';
const read=p=>fs.readFileSync('assets/v2/'+p);
const dec={exports:{}};
Function('module','exports','require','__dirname', read('draco/draco_wasm_wrapper.js').toString())(dec,dec.exports,createRequire(import.meta.url),import.meta.dirname);
const mod=await dec.exports({wasmBinary:read('draco/draco_decoder.wasm')});
const glb=read('models/terrain_hero.glb'), jlen=glb.readUInt32LE(12);
const meta=JSON.parse(glb.subarray(20,20+jlen));
const view=meta.bufferViews[0],start=28+jlen+(view.byteOffset||0);
const raw=glb.subarray(start,start+view.byteLength);
const decoder=new mod.Decoder(), buf=new mod.DecoderBuffer(), mesh=new mod.Mesh();
buf.Init(raw,raw.byteLength);
if(!decoder.DecodeBufferToMesh(buf,mesh).ok())throw Error("terrain");
const count=mesh.num_points(),ptr=mod._malloc(count*12);
decoder.GetAttributeDataArrayForAllPoints(mesh,decoder.GetAttributeByUniqueId(mesh,0),mod.DT_FLOAT32,count*12,ptr);
const pos=mod.HEAPF32.slice(ptr/4,ptr/4+count*3);
const geom=new T.BufferGeometry();
geom.setAttribute('position',new T.BufferAttribute(pos,3));
const bytes=mesh.num_faces()*12, indices=mod._malloc(bytes);
decoder.GetTrianglesUInt32Array(mesh,bytes,indices);
geom.setIndex(new T.BufferAttribute(mod.HEAPU32.slice(indices/4,(indices+bytes)/4),1));
prepareTerrain({scene:new T.Mesh(geom)});
console.log(count,mesh.num_faces(),sunGLSL);
const coords=j=>[...new Set(pos.filter((_,i)=>i%3===j))].sort((a,b)=>a-b);
const X=coords(0),Z=coords(2);
console.log(X.length,Z.length,X.slice(116,122),Z.slice(145,149));
for(let k=0;k<count;k++){
 if(pos[k*3]**2+pos[k*3+2]**2<1){
   const datum=pos[k*3+1];for(let j=1;j<pos.length;j+=3)pos[j]-=datum;break;
 }
}
if(process.argv.includes('--profile')){
 const cam=new T.PerspectiveCamera(33,1366/768,.15,380),axis=new T.Vector3(0,1,0);
 cam.position.set(-4.25,3.62,18.96).applyAxisAngle(axis,.034);
 cam.lookAt(new T.Vector3(.54,1.651,-.35).applyAxisAngle(axis,.034));cam.updateMatrixWorld();
 const samples=Array.from({length:count},(_,i)=>{
   const [x,y,z]=pos.subarray(3*i,3*i+3), p=new T.Vector3(x,y,z).project(cam);
   return [683*(1+p.x),384*(1-p.y),.975*x+.226*z-.88,.975*z-.226*x+.2,y];
 });
 for (let x=70;x<1360;x+=95){
   const list=samples.filter(r=>Math.abs(r[0]-x)<30);
   console.log(x,[-180,-68,-44,-28,-15,-6,2,6].map((b,j,l)=>{
     const r=list.filter(r=>r[3]>b&&r[3]<(l[j+1]??10)).sort((a,b)=>a[1]-b[1])[0];
     return r?r.slice(1,4).map(Math.round).join('/'):'-';
   }).join(' '));
 }
}
// X and Z are non-uniform. Rasterise altitudes in the original Draco order,
// retain order for a two-byte normalised attribute in the delivered scene.
if(X.length*Z.length!==count)throw Error("unstructured terrain");
const h=new Float32Array(count).fill(NaN);
for(let i=0;i<count;i++)h[Z.indexOf(pos[3*i+2])*X.length+X.indexOf(pos[3*i])]=pos[3*i+1];
if(!h.every(Number.isFinite))throw Error('duplicated terrain XY');
const table=axis=>{
  const loc=new Float32Array(Math.ceil((axis.at(-1)-axis[0])*32)+1);
  for(let i=0,j=0;i<loc.length;i++){
    const x=axis[0]+i/32;
    while(j+2<axis.length&&axis[j+1]<x)j++;
    loc[i]=Math.min(axis.length-1.00005,j+(x-axis[j])/(axis[j+1]-axis[j]));
  }
  return loc;
};
const xx=table(X),zz=table(Z);
function height(x,z){
  const u=xx[Math.round((x-X[0])*32)],v=zz[Math.round((z-Z[0])*32)];
  if(u===undefined||v===undefined)return -40;
  const i=u|0,j=v|0,k=i+j*X.length,l=k+X.length;
  const floor=(h[k]+(u-i)*(h[k+1]-h[k]))*(1-(v-j))+(h[l]+(u-i)*(h[l+1]-h[l]))*(v-j);
  // Only the fixed mass casts an outdoor penumbra. Avoid stamping individual animated joints.
  const r2=(x+.19)**2+(z-.28)**2;
  return r2<6.75 ? Math.max(floor,1.1+Math.sqrt(6.75-r2)*1.15) : floor;
}
const [sx,sy,sz]=sunGLSL.slice(sunGLSL.indexOf('3(')+2,-2).split(',').map(Number);
const alpha=Math.atan2(sz,sx), centre=sy/Math.hypot(sx,sz);
const dirs=Array.from({length:23},(_,k)=>{
 const a=alpha+(k<16 ? 2*Math.PI*k/16 : (k-19)*.105);
 return [Math.cos(a),Math.sin(a),k>=16];
});
const out=Buffer.alloc(count*2);
let lo=1,hi=0;
for(let i=0;i<count;i++){
 const x=pos[3*i],y=pos[3*i+1],z=pos[3*i+2];
 let sky=0,sun=0;
 for(const [dx,dz,key] of dirs){
   let slope=0;
   for(let t=.29;t<83;t=t*1.23+.074){
     slope=Math.max(slope,(height(x+t*dx,z+t*dz)-y-.055)/t);
   }
   if(key) sun+=T.MathUtils.smoothstep(centre-slope,-.29,.32);
   else sky+=1/(1+slope*slope);
 }
 out[2*i]=Math.round(255*sky/16);
 out[2*i+1]=Math.round(255*sun/7);
 lo=Math.min(lo,sun/7);hi=Math.max(hi,sun/7);
}
console.log('direct',lo,hi);
fs.writeFileSync('assets/visibility.bin',out);
