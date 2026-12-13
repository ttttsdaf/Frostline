import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as T from 'three';

// Vite accepts unadorned JSON imports, Node requires import attributes.
const hooks = registerHooks({load(url, context, next) {
  if (url.endsWith('/shelter-kinematics.json')) context = {...context, importAttributes:{type:'json'}};
  return next(url,context);
}});
const {createV2Shelter}=await import('../v2-shelter.js');
hooks.deregister();
const {makeRig}=await import('../rig.js');
const gltf=makeRig();
const {sculpt}=await import('../cut-stone.js');
sculpt(gltf.scene,new URLSearchParams('cut=beds'));
const shelter=createV2Shelter(gltf,{snow02Nor:null},{value:1},{value:0},{value:0},{petals:true});
const camera=new T.PerspectiveCamera(33,1024/829,.15,380);
camera.position.set(-4.25,3.62,18.96);
camera.lookAt(.54,1.70,-.35);
camera.updateMatrixWorld();
const bricks=[];
shelter.group.traverse(mesh=>{if(mesh.isMesh && mesh.name.startsWith('brick_'))bricks.push(mesh)});
assert.equal(bricks.length,68);
bricks.sort((a,b)=>a.userData.brickId-b.userData.brickId);
assert.equal(bricks.filter(m=>!m.userData.movable).length,14);
import {test} from 'node:test';
// Keep the idle wave off to attribute this motion to contact alone.
function sample(hz, duration, x, y, reduced=false, seconds=2.5){
  shelter.clearHover();
  const out=[];
  for(let i=1;i<=hz*seconds;i++){
    const t=i/hz;
    shelter.update(1,8.4+t,1);
    const marker=shelter.updateHover(camera,{active:t<=duration,x:x/512-1,y:1-y/414.5},1/hz,1024,829,reduced,false);
    out.push({t, h:shelter.maxBrickLift,labels:marker.length});
  }
  return t=>out[Math.round(hz*t)-1];
}
test('a brief contact accelerates immediately, coasts after release, then decays',()=>{
  const tap=sample(60,.15,380,393,false,6);
  const held=sample(60,2,380,393);
  // Direct contact starts the spring immediately. No pressure preload
  // precedes a short tap, so its onset must match a sustained press.
  assert(tap(.05).h>0 && tap(.10).h>2*tap(.05).h);
  assert.equal(tap(.15).h,held(.15).h);
  assert(tap(.2).h > tap(.15).h);
  assert(tap(.55).h>tap(.2).h && tap(.55).h<held(.55).h);
  assert(tap(.55).h>tap(1).h && tap(1).h>tap(2.4).h);
  assert.equal(tap(6).h,0);
});
test('held contact opens the arch progressively at varying frame rates',()=>{
  const ref=sample(60,2,686,449);
  assert(ref(.2).h>0 && ref(.6).h>2*ref(.2).h && ref(1.8).h>ref(.6).h);
  assert(ref(.6).h > .22 && ref(1.8).h > .58);
  for(const hz of [30,144]){
    const s=sample(hz,2,686,449);
    for (const t of [.2,.5,1,1.5,2.3]) assert(Math.abs(s(t).h-ref(t).h)<.06);
  }
});
test('reduced motion has neither delayed pickup nor residual momentum',()=>{
  const s=sample(60,.15,380,393,true);
  assert(s(1/60).h>.25);
  assert.equal(s(.2).h,0);
});
