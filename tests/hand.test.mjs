import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as T from 'three';
import {createViewControls} from '../view-controls.js';
import {makeRig} from '../rig.js';
import {sculpt} from '../cut-stone.js';
const hook=registerHooks({load(url,c,next) {
  if(url.endsWith('/shelter-kinematics.json'))c={...c,importAttributes:{type:'json'}};
  return next(url,c);
}});
const {createV2Shelter}=await import('../v2-shelter.js');
hook.deregister();

test('mouse from viewport to masonry – origin, graze, release and reset',()=>{
  const prev=globalThis.window;
  globalThis.window=new EventTarget();
  const stage=Object.assign(new EventTarget(),{dataset:{state:'ready'}});
  const viewport=Object.assign(new EventTarget(),{
    getBoundingClientRect:()=>({width:1280,height:720,left:23,top:6})});
  const approach=Object.assign(new EventTarget(),{querySelector:()=>({textContent:''})});
  const view=createViewControls(stage,viewport,approach,new EventTarget());
  const camera=new T.PerspectiveCamera(33,1280/720,.15,380);
  const up=new T.Vector3(0,1,0);
  camera.position.set(-4.25,3.62,18.96).applyAxisAngle(up,.034);
  camera.lookAt(new T.Vector3(.54,1.651,-.35).applyAxisAngle(up,.034));
  camera.updateMatrixWorld();
  const g=makeRig();
  sculpt(g.scene,new URLSearchParams('cut=beds'));
  const s=createV2Shelter(g,{snow02Nor:null},{value:1},{value:0},{value:0},{petals:true,strata:true});
  try{
    const brick=name=>s.group.getObjectByName('brick_'+name);
    const middle=brick('c2_01'),west=brick('c2_12');
    const rest=middle.position.clone(),westRest=west.position.clone();
    const shader={...T.ShaderLib.standard,uniforms:{}};
    middle.material.onBeforeCompile(shader);
    const light=shader.uniforms.uHoverStrength;
    const disk=shader.uniforms.uSkylight;
    assert.equal(disk.value.w,0);
    for(const hz of [30,60,144]){
      let age=0;
      const tick=(x,y,d)=>{
        viewport.dispatchEvent(Object.assign(new Event('pointermove'),
          {pointerType:'mouse',clientX:x+23,clientY:y+6}));
        assert(view.pointer.mouse && view.pointer.active);
        for(let i=0;i<Math.round(d*hz);i++){
          age+=1/hz;
          view.sample(1/hz);
          s.update(1,8.4+age,1);
          s.updateHover(camera,view.pointer,1/hz,1280,720,false,false);
          assert(s.maxBrickLift<=1.01);
        }
      };
      const before=(x,y)=>{
        s.clearHover();age=0;
        tick(x,y,.3);
        assert.equal(s.pickMode,'sculpted-glb');
        tick(793,396,.55);
        return west.position.distanceTo(westRest);
      };
      // The shelter reacts to direct hits. Two samples in empty sky do
      // not sweep an interpolated hand across the wall between events.
      const throughWall=before(519,340),throughArch=before(793,396);
      assert(throughWall>throughArch+.1,'same end, different approach '+hz);
      s.clearHover();
      tick(1040,120,.3);tick(609,128,1.9);
      assert.equal(s.pickMode,'none');
      assert.equal(s.maxBrickLift,0);
      assert(west.position.equals(westRest));
      s.clearHover();tick(48,54,.3);tick(519,340,.135);
      const start=s.maxBrickLift;
      tick(48,54,.3);
      assert(s.maxBrickLift>start+.05 && s.maxBrickLift<.4,'short gesture coasts '+hz);
      tick(48,54,2.6);
      assert(s.maxBrickLift<.02);
      tick(520,345,1.8);
      // The brick now travels out of the wall and tilts, without a
      // separate vertical translation of the entire upper course.
      const opening=middle.position.distanceTo(rest);
      assert(opening>.42 && middle.position.y>rest.y,'open lower joint '+hz);
      assert(disk.value.w>.18 && disk.value.z>0 && disk.value.x<0,'west opening '+hz);
      tick(48,54,.32);
      const residual=middle.position.distanceTo(rest);
      assert(light.value>.6 && residual>.2 && residual<opening,'afterglow while separated '+hz);
      s.setHoverLighting(false);tick(48,54,.05);
      assert.equal(light.value,0);
      assert.equal(disk.value.w,0);
      s.setHoverLighting(true);
      s.clearHover();
      assert.equal(light.value,0);
      assert.equal(disk.value.w,0);
      assert(middle.position.equals(rest));
    }
  } finally {s.dispose();globalThis.window=prev;}
});
