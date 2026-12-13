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

test('the uphill arc is continuous, reversible, and joins the gallery without a full lap',t=>{
  const {step,wheel,c}=journey(t);
  for(const hz of [30,60,144]){
    c.reset();
    wheel(-120);
    let q=step(hz,hz);
    assert(q.retreat && q.distance>4.88 && q.height===0 && q.cross===1);
    wheel(-520);
    q=step(hz,hz);
    assert(q.retreat && q.distance>4.7 && q.height<.08);
    wheel(-1030);
    q=step(2*hz,hz);
    assert(q.height>.3 && q.flight>.52 && q.cross>0 && q.cross<1);
    const lower=q.height;
    wheel(1670);
    q=step(1,hz);
    assert(q.height<lower);
    q=step(3*hz,hz);
    assert(q.height===0 && q.flight===0 && (q.distance<.01 || q.distance>end-.001));
    c.reset();wheel(-2520);
    q=step(3*hz,hz);
    assert(Math.abs(q.distance-4.25)<.002 && !q.retreat && q.cross===0);
    wheel(-1368);
    assert(Math.abs(step(2*hz,hz).distance-3.68)<.002);
  }
});
test('a captured finger can reverse across the shelter, cancel and flick downhill again',t=>{
  const {step,send,c}=journey(t);
  send('pointerdown',340,0);
  send('pointermove',618,390);
  assert(step(12).retreat);
  send('pointermove',198,710);
  const back=step(37);
  assert(!back.retreat && back.distance>.05 && back.distance<.19);
  send('pointercancel',198,740);
  assert(step(90).distance<.001);
  c.reset();
  send('pointerdown',212,0);send('pointermove',646,260);
  step(3);
  send('pointerup',646,270);
  assert(Math.abs(step(170).distance-4.25)<.001);
});
test('all stops are reachable in both directions on repeated laps, including reduced motion',t=>{
  const {c,step}=journey(t,true);
  let x=0;
  for (const dir of [-1,1,-1,1]){
    for (const stop of (dir>0?stops.slice(1):stops.slice(0,-1).reverse())){
      c.distance(nextStop(x,dir));
      const p=step(2);
      x=p.distance;
      assert(Math.abs(x-(stop===end?0:stop))<.001);
      assert(!p.height&&!p.flight);
    }
  }
});

test('depth increases the pull, a large reversal escapes and an explicit stop holds',t=>{
  const {c,wheel,step}=journey(t);
  for(const hz of [30,60,144]){
    c.reset(); wheel(3650);
    assert(Math.abs(step(7*hz,hz).distance-1.55)<.001);
    wheel(1790);
    const rim=step(3*hz,hz).distance;
    assert(rim>2.24 && rim<2.29);
    const near=step(hz,hz).distance, cruising=step(hz,hz).distance;
    assert(near>rim && cruising-near>2*(near-rim) && cruising<3);
    wheel(-2300);
    assert(step(1,hz).distance<cruising);
    assert(step(9*hz,hz).distance<2.08);
    c.seek(2.38);
    assert.equal(step(9*hz,hz).distance,2.38);
    wheel(120);
    assert(Math.abs(step(10*hz,hz).distance-4.25)<.001);
  }
});
test('reduced motion never carries a reader away from a stopped wheel',t=>{
  const {step,wheel}=journey(t,true);
  wheel(5440);
  const rim=step(50).distance;
  assert(rim>2.24 && rim<2.29);
  assert.equal(step(700).distance,rim);
});
test('a long rolling return does not advance into the next scene',t=>{
  const {c,step,wheel}=journey(t);
  for(const ms of [32,90,625]){
    c.reset();
    wheel(-2520);
    assert(Math.abs(step(180).distance-4.25)<.001);
    const n=Math.round(3100/ms);
    for(let i=0;i<n;i++) {
      wheel(2500/n);
      step(Math.round(ms*.06));
    }
    const here=step(235);
    assert(here.distance<.08 && !here.retreat && here.flight===0,
      'stopped at '+here.distance+' with interval '+ms);
  }
});

test('a wheel detent on the way down from a touch stop keeps its direction',t=>{
  const {c,send,wheel,step}=journey(t);
  for(const [count,dy] of [[2,120],[3,-120]]){
    c.reset();c.seek(4.25);
    for(let j=0;j<count;j++){
      send('pointerdown',610,1200*j);
      for(let i=1;i<=15;i++){send('pointermove',610-i*20,1200*j+25*i);step(1);}
      send('pointerup',310,1200*j+375);step(70);
    }
    const a=step(1);
    assert(a.roof && a.distance>4.44 && a.distance<4.63);
    wheel(dy);
    const b=step(78);
    assert(b.roof && b.distance>4.35 && b.distance<4.86);
    assert((b.distance-a.distance)*Math.sign(dy)>.025);
  }
});
test('reverse strokes keep their distance on the platform and brake the current inside the rings',t=>{
  const {c,wheel,step}=journey(t);
  c.seek(4.25);
  let x=0, previous=4.25;
  for(const n of [400,1150,1950,2660,3390,4450,4680,4980,4520,3670,3260,2420]){
    wheel(x-n);
    const first=step(1).distance, d=step(99).distance;
    const direction=Math.sign(x-n);
    assert((first-previous)*direction>0 && (d-first)*direction>0);
    const manual=4.25-n/2400;
    if(manual>=3.3) assert(Math.abs(manual-d)<.002);
    else assert(d>manual, 'the pull adds travel even after braking');
    x=n; previous=d;
  }
  assert(Math.abs(step(10*60).distance-4.25)<.001);
});
