import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as T from 'three';
import {makeRig} from '../rig.js';
import {sculpt} from '../cut-stone.js';
import {breathPeriod} from '../breath.js';

const hook=registerHooks({load(url,context,next) {
  if (url.endsWith('/shelter-kinematics.json')) context={...context,importAttributes:{type:'json'}};
  return next(url,context);
}});
const {createV2Shelter}=await import('../v2-shelter.js');
hook.deregister();
const rig=makeRig();
sculpt(rig.scene,new URLSearchParams('cut=beds'));
const s=createV2Shelter(rig,{snow02Nor:null},{value:1},{value:0},{value:0},{petals:true});
const camera=new T.PerspectiveCamera(33,1152/864,.15,380);
const yaw=new T.Vector3(0,1,0);
camera.position.set(-4.25,3.62,18.96).applyAxisAngle(yaw,.034);
camera.lookAt(new T.Vector3(.54,1.651,-.35).applyAxisAngle(yaw,.034));
camera.updateMatrixWorld();
const row=[];
s.group.traverse(m=>{if(m.isMesh && m.name.startsWith('brick_c2_'))row.push(m)});
const aim=new T.Vector3();
function frame(i,x,y,idle=false,reduced=false,progress=1) {
  s.update(progress,8.4+i/60,progress);
  s.updateHover(camera,{active:x!=null,x:x/576-1,y:1-y/432},1/60,1152,864,reduced,idle);
  s.group.updateMatrixWorld(true);
  return Math.min(...row.map(m=>576*(1+aim.setFromMatrixPosition(m.matrixWorld).project(camera).x)));
}

test('visible west shoulder extracts on contact, reseats under sustained portal load',()=>{
  s.clearHover();
  const rest=frame(0);
  const west=s.group.getObjectByName('brick_c2_12');
  const seated=west.quaternion.clone();
  let midway;
  for(let i=1;i<=84;i++) {
    const dx=rest-frame(i,454,417);
    if(i===12) assert(dx>0 && dx<15);
    if(i===36) {assert(dx>40 && dx<80); midway=dx;}
    if(i===84) {
      assert(dx>midway, 'the shoulder continues to open');
      assert(west.quaternion.angleTo(seated)>.09, 'the exposed end tips away from the bed');
    }
  }
  for(let i=85;i<=216;i++)frame(i,760,471);
  assert(Math.abs(frame(217,760,471)-rest)<4);
  assert(west.quaternion.angleTo(seated)<.01);
  assert(s.maxBrickLift>.55);
});

test('west shoulder passes twice with an intervening trough, camera orbit keeps phase',()=>{
  s.clearHover();
  const rest=frame(0,null,null,false,false,.95);
  const phase=s.hoverUniforms.uBreathPhase;
  assert.equal(phase.value,0);
  for(let i=1;i<=360;i++) {
    const dx=rest-frame(i,null,null,true);
    if(i===60||i===204)assert(dx>20);
    if(i===120||i===360)assert(dx<8);
  }
  for(let i=361;i<=390;i++)frame(i);
  assert(Math.abs(phase.value-(6.5-breathPeriod))<1e-6);
  frame(391,null,null,true,true);
  assert.equal(phase.value,0);
  assert.equal(s.maxBrickLift,0);
});
