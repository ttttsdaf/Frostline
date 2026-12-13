import assert from 'node:assert/strict';
import test from 'node:test';
import { createFlock } from '../flock.js';

function fixture(t, reference=false) {
  const saved=globalThis.location;
  let f;
  try {
    globalThis.location={search:reference?'?flock=off':''};
    f=createFlock();
  } finally {
    if(saved===undefined) delete globalThis.location;
    else globalThis.location=saved;
  }
  t.after(f.dispose);
  const cloud=f.group.children[0];
  return {cloud, u:cloud.material.uniforms, update:f.update};
}

test('surface matching keeps every position, normal and shade, and reduces the trip between each pair', t=>{
  const batch=fixture(t), base=fixture(t,true);
  const a=batch.cloud.geometry.attributes, b=base.cloud.geometry.attributes;
  assert.equal(batch.cloud.material.defines.FLOCK_STREAM,1);
  assert.equal(base.cloud.material.defines.FLOCK_STREAM,undefined);
  const ids=['position','sealShape','boatShape'];
  function ordered(position,skin) {
    const p=position.array;
    const indices=Uint32Array.from({length:position.count},(_,i)=>i);
    indices.sort((i,j)=>p[i*3]-p[j*3] || p[i*3+1]-p[j*3+1] || p[i*3+2]-p[j*3+2]);
    const records=new Float32Array(position.count*7);
    for(const [i,j] of indices.entries()) {
      for(let k=0;k<3;k++)records[i*7+k]=p[3*j+k];
      for(let k=0;k<4;k++)records[i*7+k+3]=skin.array[4*j+k];
    }
    return records;
  }
  for(const [i,surface] of ['ternSurface','sealSurface','boatSurface'].entries()){
    const key=ids[i], next=ids[(i+1)%3];
    assert.deepEqual(ordered(a[key],a[surface]),ordered(b[key],b[surface]));
    const cost=attrs=>{
      const from=attrs[key].array,to=attrs[next].array;
      let sum=0;
      for(let j=0;j<from.length;j++) sum+=(from[j]-to[j])**2;
      return sum;
    };
    assert.ok(cost(a)<.65*cost(b));
  }
});

test('the same interrupted handoff gives the same pose weights across frame rates', t=>{
  const sequences=[20,60,120].map(fps=>{
    const {update,u}=fixture(t);
    let tick=0;
    return [[1,.1],[1,.3],[2,.2],[0,.15],[2,1.55],[2,1]].map(([target,seconds])=>{
      for(let i=0;i<Math.round(fps*seconds);i++) {
        const prev=u.weights.value.clone();
        update(++tick/fps,1/fps,null,false,target);
        assert.deepEqual(u.priorWeights.value,prev);
        assert.ok(u.weights.value.distanceTo(prev)*fps<3.1);
      }
      return u.weights.value.clone();
    });
  });
  const [first,halfway,,,end,last]=sequences[0];
  assert.ok(first.x>.95 && halfway.y>.42 && halfway.y<.56);
  assert.ok(end.z>.97 && last.z===1);
  for(const other of sequences.slice(1)) {
    sequences[0].forEach((p,i)=>assert.ok(p.distanceTo(other[i])<1e-8));
  }
});

test('a stroke keeps turning after release, dissipates at rest and resets on reduced motion', t=>{
  const snapshots=[30,60,120].map(fps=>{
    const {update,u,cloud}=fixture(t);
    const peak=()=>Math.max(...u.strokes.value.map(p=>Math.hypot(p.z,p.w)));
    const speed=()=>Math.max(...u.currents.value.map(v=>v.length()));
    const sample=[];
    for(let frame=1;frame<=3*fps;frame++) {
      const s=frame/fps;
      const r=.5-.5*Math.cos(Math.PI*Math.min(1,s/.56));
      const x=(64+628*r)/640-1, y=1-(74+269*r)/360;
      update(s,1/fps,{active:s<=.60,x,y},false,0);
      if([.4,.8,1.2].includes(s)) sample.push([peak(),speed()]);
      if(s===1.2) {
        assert.ok(u.wake.value[0].z<.02);
        assert.ok(speed()>.2 && peak()>.12);
      }
    }
    assert.equal(peak(),0);
    assert.equal(speed(),0);
    for(let i=1;i<=fps;i++) update(3+i/fps,1/fps,{active:true,x:0,y:0},false,2);
    assert.ok(speed()>0);
    update(4,0,{active:true,x:1,y:1},true,1);
    assert.equal(peak(),0);
    assert.equal(speed(),0);
    assert.equal(u.weights.value.y,1);
    assert.equal(cloud.rotation.y,0);
    return sample.flat();
  });
  for(const other of snapshots.slice(1)) {
    snapshots[0].forEach((v,i)=>assert.ok(Math.abs(v-other[i])<.08));
  }
});

test('each form completes a turn, and a pointer cannot drag the travelling nucleus',t=>{
  for(const fps of [30,60,120]){
    const {cloud,update,u}=fixture(t);
    let tick=0;
    for(const index of [0,1,2]){
      for(let j=1;j<=fps*2;j++){
        update(++tick/fps,1/fps,{active:true,x:Math.sin(j*.15),y:.02},false,index,0);
        assert(u.wake.value.every(w=>w.z===0));
        assert(u.strokes.value.every(s=>s.z===0 && s.w===0));
      }
      const start=cloud.rotation.y;
      let last=start,total=0;
      for(let j=1;j<=fps*8.4;j++){
        update(++tick/fps,1/fps,null,false,index,1);
        const change=cloud.rotation.y-last;
        const yaw=Math.atan2(Math.sin(change),Math.cos(change))*fps;
        assert(yaw>.37 && yaw<1.15);
        last=cloud.rotation.y;
        total+=yaw/fps;
      }
      assert(Math.abs(total-Math.PI*2)<.045);
    }
  }
});

test('reversing with an unfolded silhouette retains its current yaw until the body is inside the cloud',t=>{
  const {cloud,update,u}=fixture(t);
  for(let f=0;f<180;f++) update(f/60,1/60,null,false,0,1);
  let heading=cloud.rotation.y;
  for(let f=0;f<26;f++){
    const s=3.82-f*1.6/60;
    const smooth=x=>x<0?0:x>=1?1:x*x*(3-2*x);
    const fold=1-smooth((s-3.385)/.332);
    u.gather.value.x=fold;
    update(3+f/60,1/60,null,false,0,smooth((s-3.52)/.27));
    const angle=cloud.rotation.y-heading;
    if(fold<.9999)assert(Math.abs(Math.atan2(Math.sin(angle),Math.cos(angle)))<.025);
    heading=cloud.rotation.y;
  }
  assert.equal(heading,0);
});
