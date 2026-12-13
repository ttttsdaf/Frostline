import assert from 'node:assert/strict';
import test from 'node:test';
import {ringPose,nucleus,flightStation} from '../passage-track.js';

test('each ice arch is closed before the eye arrives, with a clear centreline to the core',()=>{
  for(const portrait of [1,1.86,2.32]){
    const prev=[Infinity,Infinity,Infinity];
    let active=-1;
    for(let j=1550;j<=3950;j++){
      const s=j/1000,core=nucleus(s,portrait);
      const gates=[0,1,2].map(i=>ringPose(i,s,portrait));
      const f=gates.filter(g=>g.frost>.00001);
      assert(f.length<2);
      assert(core.distance>gates[2].depth+3);
      for(const [i,g] of gates.entries()){
        assert(g.depth<=prev[i]);
        if(g.depth<=0 && prev[i]>0) assert.equal(++active,i);
        if(Math.abs(g.depth)<4){
          assert.equal(g.closed,1);
          assert.equal(g.power,1);
          assert(Math.hypot(g.x,g.y)<1.12);
        }
        prev[i]=g.depth;
      }
    }
    assert.equal(active,2);
    assert(nucleus(2.6,portrait).spark>.98);
    assert.equal(nucleus(4.25,portrait).fold,0);
    assert.equal(nucleus(4.25,portrait).distance,8.4*portrait);
  }
});

test('a backward dip retraces pupil centres, open joints and particle density',()=>{
  const path=[2.01,2.26,2.45,2.67,2.82,3.05,3.2,3.36,3.43,3.57,3.92];
  const tmp={};
  const every=s=>[...Array.from({length:3},(_,i)=>({...ringPose(i,s,1,tmp)})),nucleus(s,1)];
  const a=path.map(every);
  assert.deepEqual(path.reverse().map(every),a.reverse());
});

test('the lens advances continuously in either direction, matching measured ring landings',()=>{
  for(let i=0;i<=4950;i++){
    const x=i*.001,s=flightStation(x);
    if(x<=1.86||x>=4.25)assert.equal(s,x);
    const slope=(flightStation(x+.001)-s)*1000;
    assert(slope>.72 && slope<1.42);
  }
  // Real input at 1280 x 720. Read diameters and which arch is in view,
  // without requiring a specific hue, exact ice outline or particle phase.
  for (const [delta,index,min,max] of [
    [4980,0,610,850], [4680,0,870,1110],
    [3900,1,450,720], [3630,1,690,940],
    [3120,2,445,650], [2880,2,590,920],
  ]){
    const s=flightStation(4.25-delta/2400);
    const gate=ringPose(index,s,1);
    const diameter=2*3.59*913/(gate.depth-.4);
    assert(diameter>=min&&diameter<=max,delta+' '+diameter);
    assert(Math.abs(gate.x*913/gate.depth)<86);
  }
  const after=flightStation(4.25-2430/2400);
  assert(ringPose(2,after,1).depth<0);
  assert(nucleus(after,1).fold>.85);
});
