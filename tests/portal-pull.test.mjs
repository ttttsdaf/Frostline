import test from 'node:test';
import assert from 'node:assert/strict';
import {createHomecoming} from '../scene-journey.js';
import {nextStop,snap,end,stops} from '../route.js';
import {createViewControls} from '../view-controls.js';

function journey(t,reduced=false) {
  const previous=globalThis.window;
  globalThis.window=new EventTarget();
  t.after(()=>{globalThis.window=previous;});
  const stage=Object.assign(new EventTarget(),{dataset:{state:'ready'}});
  const viewport=Object.assign(new EventTarget(),{clientHeight:844,dataset:{},
    getBoundingClientRect:()=>({width:390,height:844,top:0,left:0}),setPointerCapture(){},hasPointerCapture(){return false;}});
  const button=Object.assign(new EventTarget(),{querySelector:()=>({})});
  const c=createViewControls(stage,viewport,button,Object.assign(new EventTarget(),{matches:reduced}),.3,
    {route:{end,snap,nextStop,turn(){}}});
  const home=createHomecoming();
  const wheel=dy=>stage.dispatchEvent(Object.assign(new Event('wheel'),{deltaMode:0,deltaY:dy}));
  const step=(n=1,hz=60)=>{
    let pose,state;
    for(let j=0;j<n;j++){
      pose=c.sample(1/hz);
      state=home.sample(pose.distance,1/hz,reduced,pose.retreat||pose.roof);
      assert.ok(pose.distance>=0 && pose.distance<=end);
    }
    return {...pose,...state};
  };
  const send=(kind,y,ms)=>{
    const e=Object.assign(new Event(kind),{pointerId:1,pointerType:'touch',button:0,clientX:195,clientY:y});
    Object.defineProperty(e,'timeStamp',{value:ms});
    viewport.dispatchEvent(e);
  };
  return {c,wheel,step,send};
}

test('the lip gathers without swallowing a visitor, then forwards every extra notch monotonically', t=>{
  const {wheel,step,c}=journey(t);
  for(const hz of [30,60,144]){
    let last=0;
    for(const extra of [0,10,120,480,600]){
      c.reset();wheel(4770);
      const seat=step(16*hz,hz).distance;
      assert(seat>2.22 && seat<2.27);
      if(extra)wheel(extra);
      const x=step(hz,hz).distance;
      assert(x>last);
      last=x;
      if(extra)assert(Math.abs(step(11*hz,hz).distance-4.25)<.001);
    }
  }
});
test('continuous approach, depth acceleration, forward reinforcement and immediate retreat',t=>{
  const {wheel,step,c}=journey(t);
  for(const hz of [30,60,144]){
    for(const extra of [0,10,120,-120]){
      c.reset();wheel(3650);step(6*hz,hz);
      for(let i=0;i<2*hz;i++){wheel(1790/(2*hz));step(1,hz)}
      const a=step(2*hz,hz).distance,b=step(hz,hz).distance,d=step(hz,hz).distance;
      assert(b>a && d-b>2*(b-a) && d<2.43);
      const x=step(hz,hz).distance;
      assert(x>d+.08 && x<3);
      if(extra)wheel(extra);
      const y=step(1,hz).distance;
      if(extra<0){
        assert(y<x, 'the first frame responds to the brake');
        const back=step(hz-1,hz).distance;
        assert(back<y && step(2*hz,hz).distance>back, 'the pull resumes inside the rings');
        assert(Math.abs(step(7*hz,hz).distance-4.25)<.001);
      }else{
        assert(y>x && step(hz,hz).distance>x+.32);
        assert(Math.abs(step(5*hz,hz).distance-4.25)<.001);
      }
    }
  }
});
