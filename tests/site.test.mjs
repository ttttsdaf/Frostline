import test from 'node:test';
import assert from 'node:assert/strict';
import {snap,chapter,end} from '../route.js';
import {createViewControls} from '../view-controls.js';
function wheelTest(testCase){
 const old=globalThis.window;
 globalThis.window=new EventTarget();
 try{
  const stage=new EventTarget();
  stage.dataset={state:'ready'};
  const link=new EventTarget();link.querySelector=()=>({textContent:''});
  const control=createViewControls(stage,new EventTarget(),link,new EventTarget(),.3,{route:{end,snap}});
  const step=(dy,frames=60)=>{
   stage.dispatchEvent(Object.assign(new Event('wheel'),{deltaMode:0,deltaY:dy}));
   for(let i=0;i<frames;i++)control.sample(1/60);
   return control.sample(0).distance;
  };
  testCase(step,control);
 }finally{globalThis.window=old;}
}
test('independent notches do not strand the viewer and all stops remain reachable',()=>wheelTest(step=>{
 const positions=Array.from({length:21},()=>step(600));
 assert.ok(Math.abs(positions[3]-1)<.01);
 assert.ok(Math.abs(positions[5]-1.55)<.01);
 assert.equal(chapter(positions[16]),'drift');
 assert.ok(positions.some((v,i)=>i>17&&v<.01));
}));
test('slow and rapid small scrolls complete the loop with reverse travel available',()=>wheelTest((step,c)=>{
 for(const frames of [60,6]){
  c.reset();
  const seen=new Set();
  for(let i=0;i<104;i++)seen.add(chapter(step(120,frames)));
  assert.deepEqual([...seen],['shelter','tern','astrolabe','passage','drift']);
  assert.ok(c.sample(0).distance<.8);
 }
 c.seek(4.25);
 for(let i=0;i<85;i++)step(-120);
 assert.ok(c.sample(0).distance<.01);
}));
test('direction change after snapping discards hidden overshoot immediately',()=>wheelTest((step,c)=>{
 c.seek(1.55);
 const start=step(540,120);
 assert.ok(Math.abs(start-1.55)<.001);
 const first=step(-120,1);
 assert.ok(first<start);
 assert.ok(c.sample(11/60).distance<first);
}));

import {nextStop,stops} from '../route.js';
test('a wheel detent cannot leave the lens split after the return settles',()=>wheelTest((step,c)=>{
 for(const dy of [270,480,600,840,990,1080,1300]){
  c.seek(4.25);
  const resting=step(dy,240);
  assert.ok(resting<.005 || Math.abs(resting-4.25)<.001);
 }
}));
test('a continuous roll past the second specimen shows the gate assembly',()=>wheelTest(step=>{
 const positions=Array.from({length:8},()=>step(600));
 assert.ok(positions[6]>1.7 && positions[6]<1.8);
 assert.ok(positions[7]>1.9);
}));
test('vertical touch gestures visit every adjacent stop and a cancelled drag releases the view',()=>{
 const old=globalThis.window;
 globalThis.window=new EventTarget();
 try {
  const stage=new EventTarget(), viewport=new EventTarget(),button=new EventTarget();
  stage.dataset={state:'ready'};
  button.querySelector=()=>({textContent:''});
  Object.assign(viewport,{clientHeight:844,dataset:{},getBoundingClientRect:()=>({width:390,height:844,top:0,left:0}),setPointerCapture(){},hasPointerCapture(){return false;}});
  const c=createViewControls(stage,viewport,button,new EventTarget(),.3,{route:{end,snap,nextStop,turn(){}}});
  const send=(name,y,x=195)=>viewport.dispatchEvent(Object.assign(new Event(name),{pointerId:1,pointerType:'touch',button:0,clientX:x,clientY:y}));
  for(const dy of [215,250,300,390,520]){
   c.reset();
   for(const stop of stops.slice(1)){
    stage.dataset.chamber=String(c.sample(0).distance>.94);
    send('pointerdown',655);
    for(let j=1;j<=12;j++){send('pointermove',655-dy*j/12);c.sample(.025)}
    send('pointerup',655-dy);
    for(let j=0;j<150;j++)c.sample(1/60);
    assert.ok(Math.abs(c.sample(0).distance-(stop===end?0:stop))<.005,dy+' at '+stop);
   }
  }
  c.seek(1);
  stage.dataset.chamber='true';
  send('pointerdown',450);send('pointermove',452,40);
  assert.ok(c.sample(.1).chamberYaw>.1);
  send('pointercancel',452,40);
  assert.ok(Math.abs(c.sample(1.6).chamberYaw)<.001);
 }finally{globalThis.window=old;}
});

test('touch follows the ice, preserves an outside orbit and accumulates partial crossings',()=>{
 const old=globalThis.window;
 globalThis.window=new EventTarget();
 try{
  const stage=new EventTarget(),viewport=new EventTarget(),button=new EventTarget();
  stage.dataset={state:'ready'};
  button.querySelector=()=>({textContent:''});
  Object.assign(viewport,{clientHeight:844,dataset:{},getBoundingClientRect:()=>({width:390,height:844,top:0,left:0}),setPointerCapture(){},hasPointerCapture(){return false;}});
  const c=createViewControls(stage,viewport,button,new EventTarget(),.3,{route:{end,snap,nextStop,turn(){}},touchesShelter:p=>Math.abs(p.y)<.28});
  function send(name,x,y,t=0){
   const ev=Object.assign(new Event(name),{pointerId:1,pointerType:'touch',button:0,clientX:x,clientY:y});
   Object.defineProperty(ev,'timeStamp',{value:t});
   viewport.dispatchEvent(ev);
  }
  const rest=()=>{for(let j=0;j<125;j++)c.sample(1/60);return c.sample(0)};
  send('pointerdown',86,403);
  send('pointermove',296,402,790);
  assert.ok(c.pointer.active && c.pointer.contact && c.pointer.x>.51 && c.sample(.2).yaw===0);
  send('pointerup',296,402,810);
  assert.ok(c.pointer.active);
  assert.equal(rest().yaw,0); assert.equal(c.pointer.active,false);
  send('pointerdown',86,120);send('pointermove',296,120,760);
  send('pointerup',296,120,790);
  assert.ok(rest().yaw<-.9);
  c.reset();
  function stroke(d,ms,finish='pointerup'){
   const y=d<0?180:655;
   send('pointerdown',195,y);
   for(let k=1;k<=12;k++){
    send('pointermove',195,y-d*k/12,ms*k/12);
    c.sample(ms/12000);
   }
   send(finish,195,y-d,ms+10);
   return rest().distance;
  }
  const at=stroke(105,940);
  assert.ok(at>.05 && at<.14);
  assert.ok(stroke(105,155)>at+.06);
  assert.ok(stroke(-148,360)<.01);
  const mid=stroke(246,830);
  assert.ok(mid>.18 && mid<.30);
  const frost=stroke(390,295);
  assert.ok(frost>.51 && frost<.64);
  assert.ok(Math.abs(stroke(280,600,'pointercancel')-frost)<.01);
  assert.ok(stroke(-285,514)<.4);
  c.reset();
  const journey=Array.from({length:21},()=>stroke(300,375));
  assert.ok(journey[0]<.31 && journey[1]>.5 && journey[2]<.87);
  assert.ok(Math.abs(journey[3]-1)<.001);
  assert.ok(journey.some(x=>x>=4.20) && journey.slice(12).some(x=>x<.02));
  stage.dataset.chamber='true';
  c.seek(4.25);
  send('pointerdown',195,440);
  assert.ok(!c.pointer.active);
  send('pointermove',195,408,60);
  assert.ok(!c.pointer.active);
  send('pointerup',195,209,340);
  assert.ok(!c.pointer.active);
  c.seek(4.25);
  send('pointerdown',195,440);
  c.sample(.18);
  assert.ok(c.pointer.active);
  send('pointerup',195,440,200);
  assert.ok(c.pointer.active);
  c.sample(.75);
  assert.ok(!c.pointer.active);
  c.seek(1.55);
  for(let j=0;j<6;j++)stroke(32,200);
  assert.ok(c.sample(0).distance>1.7);
 }finally{globalThis.window=old;}
});
