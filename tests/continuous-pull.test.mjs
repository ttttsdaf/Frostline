import test from 'node:test';
import assert from 'node:assert/strict';
import {createViewControls} from '../view-controls.js';
import {end,snap,nextStop} from '../route.js';
import {flightStation,ringPose} from '../passage-track.js';

function rig(t,hz,reduced=false){
  const old=globalThis.window;
  globalThis.window=new EventTarget();
  t.after(()=>{globalThis.window=old});
  const stage=Object.assign(new EventTarget(),{dataset:{state:'ready'}});
  const button=Object.assign(new EventTarget(),{querySelector:()=>({})});
  const view=createViewControls(stage,new EventTarget(),button,Object.assign(new EventTarget(),{matches:reduced}),.3,{route:{end,snap,nextStop}});
  const wheel=deltaY=>stage.dispatchEvent(Object.assign(new Event('wheel'),{deltaY}));
  function at(seconds=0){
    for(let i=0;i<Math.round(seconds*hz);i++)view.sample(1/hz);
    return view.sample(0).distance;
  }
  function roll(total,seconds){
    const packets=Math.round(seconds/.032);
    let sent=0,prev=0;
    for(let j=1;j<=packets;j++){
      const u=j/packets;
      const pixels=Math.round(total*(u-.65*Math.sin(2*Math.PI*u)/(2*Math.PI)));
      wheel(pixels-sent);
      sent=pixels;
      const frame=Math.round(seconds*hz*u);
      at((frame-prev)/hz);
      prev=frame;
    }
  }
  return {at,wheel,roll,seek:view.seek};
}
const size=(x,i)=>1/(ringPose(i,flightStation(x),1).depth-.457);
for(const hz of [30,60,144]){
  test('first second of release retains motion and the current accelerates at '+hz,t=>{
    const {at,roll}=rig(t,hz);
    roll(3650,3.34);at(2.31);roll(1950,1.85);
    const a=size(at(),0),b=size(at(.5),0),c=size(at(.5),0),d=size(at(1),0),e=size(at(1),0);
    assert(b>a*1.12 && c>b && c<a*1.42);
    assert(d>c*1.005 && e-d>d-c);
    assert(Math.abs(at(7)-4.25)<.001);
  });
  test('counterstroke reverses, loses speed, and returns under pull at '+hz,t=>{
    const {at,wheel,seek}=rig(t,hz);
    for(const x of [2.34,2.75,3.08]){
      seek(x); wheel(-120);
      const a=at(.5),b=at(.5),c=at(1),d=at(1);
      assert(b<a && a<x-.03 && c>b && d>c+.01);
      wheel(-120);
      assert(at(1/hz)<d);
      assert(at(.6)<d-.03);
      assert(Math.abs(at(10)-4.25)<.001);
    }
    seek(2.75);wheel(-120);const x=at(5);
    wheel(-120);assert(at(.5)<x-.035);
    wheel(-3000);assert(at(12)<1.87);
  });
  test('fast and slow strokes, late nudge and coalesced input at '+hz,t=>{
    const {at,wheel,roll,seek}=rig(t,hz);
    const visit=seconds=>{seek(0);roll(3650,3.34);at(2.31);roll(2510,seconds);return at(1)};
    const fast=visit(.78),slow=visit(5.73);
    assert(fast>2.18 && fast<2.4 && slow>2.5 && slow<2.72);
    seek(1.55);wheel(600);at(.05);wheel(1700);assert(at(1.5)>1.9);
    seek(2.8);wheel(120);
    for(let i=0;i<hz*10 && at()<3.82;i++)at(1/hz);
    assert(at()>3.82);wheel(60);
    assert(Math.abs(at(6)-4.25)<.001);
  });
}
