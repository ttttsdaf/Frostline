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
shelter.setHoverLighting(true);
function play(n,x,y,reduced=false){
  for(let i=1;i<=n;i++){
    shelter.update(1,8.4+i/60,1);
    shelter.updateHover(camera,{active:x!=null,x:x/512-1,y:1-y*2/829},1/60,1024,829,reduced,true);
  }
}
test('full rig: physical hover, rotation after separation, continued motion and reset',()=>{
  shelter.clearHover();
  const rest=bricks.map(m=>m.quaternion.clone());
  play(112);
  assert(shelter.maxBrickLift>.1);
  assert.equal(shelter.hoverVoice,null);
  play(60,706,456);
  const held=bricks.map(m=>m.quaternion.clone());
  const angles=held.slice(63).map((q,i)=>q.angleTo(rest[63+i]));
  assert(shelter.hoverVoice?.strength>.1);
  assert(Math.max(...angles)>.09,angles.join(','));
  play(175,706,456);
  assert(bricks.slice(63).some((b,i)=>b.quaternion.angleTo(held[63+i])>.025));
  play(2);
  assert.equal(shelter.hoverVoice,null);
  shelter.clearHover();
  play(130,null,null,true);
  assert.equal(shelter.maxBrickLift,0);
  bricks.forEach((m,i)=>assert(m.quaternion.angleTo(rest[i])<1e-6));
});
