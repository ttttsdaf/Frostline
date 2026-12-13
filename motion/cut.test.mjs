import {test} from 'node:test';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import {makeRig} from '../rig.js';
import {sculpt} from '../cut-stone.js';
import * as T from 'three';

const hook=registerHooks({load(url,c,next) {
  if(url.endsWith('/shelter-kinematics.json'))c={...c,importAttributes:{type:'json'}};
  return next(url,c);
}});
const {createV2Shelter}=await import('../v2-shelter.js');
hook.deregister();
const camera=new T.PerspectiveCamera(33,1152/864,.15,380);
camera.position.set(-4.25,3.62,18.96).applyAxisAngle(new T.Vector3(0,1,0),.034);
camera.lookAt(new T.Vector3(.54,1.651,-.35).applyAxisAngle(new T.Vector3(0,1,0),.034));
camera.updateMatrixWorld();

function play(hz) {
  const g=makeRig();
  sculpt(g.scene,new URLSearchParams('cut=beds'));
  const s=createV2Shelter(g,{snow02Nor:null},{value:1},{value:0},{value:0},{petals:true,strata:true});
  const cuts={};
  s.group.traverse(m=>{
    if(!m.isMesh||!m.name.startsWith('brick_'))return;
    const shader={...T.ShaderLib.standard,uniforms:{}};
    m.material.onBeforeCompile(shader);
    assert(shader.fragmentShader.includes('uniform float uCutGain;'));
    assert(shader.fragmentShader.includes('bedLight*uCutGain'));
    assert(shader.fragmentShader.includes('escape*access,uHoverStrength)*uCutGain'));
    cuts[m.name.slice(6)]=shader.uniforms;
  });
  const values=Object.values(cuts);
  assert.equal(values.length,68);
  const west=cuts.c2_12, arch=cuts.arch_v_single_02;
  const dark=()=>{
    assert(values.every(u=>u.uHoverStrength.value===0));
    assert.equal(west.uContactSun.value,0);
    assert.equal(west.uSkylight.value.w,0);
  };
  let t=0;
  const run=(duration,from,to=from,reduced=false)=>{
    const n=Math.round(hz*duration);
    for(let i=1;i<=n;i++){
      const u=i/n;
      const x=from[0]+(to[0]-from[0])*u,y=from[1]+(to[1]-from[1])*u;
      t+=1/hz;
      s.update(1,t,1);
      s.updateHover(camera,{active:true,mouse:true,x:x/576-1,y:1-y/432},1/hz,1152,864,reduced,false);
      for(const v of values){
        assert.equal(v.uCutGain.value,1);
        assert(v.uHoverStrength.value>=0 && v.uHoverStrength.value<=1);
      }
    }
  };
  const left=[454,417],gate=[776,475],shoulder=[421,360],returnTo=[719,412],off=[40,40];
  dark();
  s.setHoverLighting(false); run(.6,left); dark();
  s.setHoverLighting(true); s.clearHover();
  // The cut multiplier stays neutral. Local afterglow is carried by
  // the contact uniform while the arch follows the shared pointer.
  run(.6,left);
  assert(west.uHoverStrength.value>.95 && west.uContactSun.value===1);
  assert(west.uSkylight.value.w>0);
  run(.32,off);
  assert(west.uHoverStrength.value>.6 && arch.uHoverStrength.value<.25);
  assert(west.uLift.value>0 && west.uContactSun.value===1);
  run(1.4,left);
  run(.6,left,gate);run(2.7,gate);
  assert(arch.uHoverStrength.value>.97);
  run(.42,gate,shoulder);run(.36,shoulder,returnTo);run(.2,returnTo);
  assert(west.uContactSun.value===1 && west.uSkylight.value.w>0);
  run(3,off);dark();
  run(.3,left);s.clearHover();dark();
  run(.4,gate,gate,true);
  assert.equal(west.uContactSun.value,0);
  assert.equal(west.uSkylight.value.w,0);
  s.dispose();
}
test('Firn contact weights on real rig. Program assembly only, no GPU.',()=>{
  for(const hz of [30,60,144])play(hz);
});
