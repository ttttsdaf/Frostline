import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as T from 'three';
import {makeRig} from '../rig.js';
import {sculpt} from '../cut-stone.js';
const hook=registerHooks({load(url,c,next) {
  if(url.endsWith('/shelter-kinematics.json'))c={...c,importAttributes:{type:'json'}};
  return next(url,c);
}});
const {createV2Shelter}=await import('../v2-shelter.js');
hook.deregister();

// Observe the rendered transforms, including the collar, heel and raised beds.
// No input quantisation, variable frame time, idle animation or camera lag.
for(const hz of [30,60,144]) test('continuous mouse passage at '+hz+' Hz',()=>{
  const g=makeRig();
  sculpt(g.scene,new URLSearchParams('cut=beds'));
  const s=createV2Shelter(g,{snow02Nor:null},{value:1},{value:0},{value:0},{petals:true,strata:true});
  s.clearHover();
  const cam=new T.PerspectiveCamera(33,1152/864,.15,380);
  const up=new T.Vector3(0,1,0);
  cam.position.set(-4.25,3.62,18.96).applyAxisAngle(up,.034);
  cam.lookAt(new T.Vector3(.54,1.651,-.35).applyAxisAngle(up,.034));
  cam.updateMatrixWorld();
  const bodies=[];
  s.group.traverse(b=>{if(b.isMesh && b.userData.movable) bodies.push(b)});
  assert.equal(bodies.length,54);
  let age=0,peak=0,turn=0,worst='',peakStep=0;
  const samples=[];
  function step(u,idle=false,x=460+315*u,y=417+56*u){
    age+=1/hz;
    s.update(1,8.4+age,1);
    s.updateHover(cam,{active:true,mouse:true,x:x/576-1,y:1-y/432},1/hz,1152,864,false,idle);
    s.group.updateMatrixWorld(true);
    assert(s.maxBrickLift<=1.001);
  }
  for(let i=0;i<2*hz;i++)step(0);
  const start=bodies.map(b=>b.position.clone());
  let previous=start,vel;
  for(const direction of [1,-1]){
    const n=Math.round((direction===1?1.14:.71)*hz);
    for(let i=1;i<=n;i++){
      step(direction===1?i/n:1-i/n);
      const velocity=bodies.map((b,j)=>b.position.clone().sub(previous[j]).multiplyScalar(hz));
      let change=0;
      for(const [j,b] of bodies.entries()){
        const diff=vel?velocity[j].distanceTo(vel[j]):0;
        change=Math.max(change,diff);
        if(diff>peak){peak=diff;worst=b.name+'@'+direction+'/'+i;}
        peakStep=Math.max(peakStep,velocity[j].length());
        turn=Math.max(turn,start[j].distanceTo(b.position));
      }
      samples.push(change);
      previous=bodies.map(b=>b.position.clone());
      vel=velocity;
    }
  }
  const tail=samples.sort((a,b)=>a-b)[Math.floor(samples.length*.95)];
  console.log({hz,tail,peak,worst,turn,peakStep});
  assert(turn>.9 && peakStep>1.4,'retain travel and attack');

  // Re-enter while the independent idle wave still carries the roof.
  // A binary switch to a new support would kick it twice in adjacent frames.
  s.clearHover();
  age=0;
  vel=null;
  let impulse=0;
  for(let i=0;i<Math.round(hz*7);i++){
    const t=(i/hz)%3;
    const u=Math.min(1,Math.max(0,(t-1.35)/.16),Math.max(0,(2.39-t)/.23));
    step(0,true,45+u*383,44+u*385);
    const velocity=bodies.map((b,j)=>b.position.clone().sub(previous[j]).multiplyScalar(hz));
    if(vel && t>1.35 && t<1.74){
      for(const [j,v] of velocity.entries())impulse=Math.max(impulse,v.distanceTo(vel[j]));
    }
    vel=i===0?null:velocity;
    previous=bodies.map(b=>b.position.clone());
  }
  s.dispose();
  // Report both phases even when the sweep fails before the re-entry check.
  const violations=[];
  if(!(tail*hz<30 && peak*hz<75)) violations.push(
    `single-brick impulse during passage: p95=${tail*hz} (<30), peak=${peak*hz} (<75), ${worst}`);
  if(!(impulse<1.1)) violations.push(`idle wave re-entry kick: ${impulse} (<1.1)`);
  assert.equal(violations.length,0,violations.join('\n'));
});
