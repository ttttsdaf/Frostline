import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3 } from 'three';
import { createFlock } from '../flock.js';

test('three reproducible snow sculptures fit the dais in the default pose', () => {
  const a=createFlock(), b=createFlock();
  const cloud=a.group.children[0], geometry=cloud.geometry;
  assert.equal(a.group.children.length,1);
  assert.ok(cloud.isPoints);
  for (const [positions,skin] of [['position','ternSurface'],['sealShape','sealSurface'],['boatShape','boatSurface']]) {
    const p=geometry.attributes[positions], shade=geometry.attributes[skin];
    assert.equal(p.count,geometry.attributes.position.count);
    assert.equal(p.count,shade.count);
    assert.deepEqual(p.array,b.group.children[0].geometry.attributes[positions].array);
    assert.ok(p.array.every(Number.isFinite)&&shade.array.every(Number.isFinite));
    const {min,max}=new Box3().setFromBufferAttribute(p);
    assert.ok(min.y> -1.92 && max.y-min.y>3.15 && max.y<1.95);
    assert.ok(min.x> -2.55 && max.x<2.55);
    assert.ok(max.z-min.z>.75);
    for(let i=0;i<p.count;i++) {
      assert.ok(Math.abs(Math.hypot(shade.getX(i),shade.getY(i),shade.getZ(i))-1)<1e-5);
      assert.ok(shade.getW(i)>0);
    }
  }
  a.dispose(); b.dispose();
  assert.equal(a.group.children.length,0);
});

test('interrupted changes converge, the wake fades and reduced motion settles immediately', () => {
  const f=createFlock(), cloud=f.group.children[0], u=cloud.material.uniforms;
  for(let frame=0;frame<300;frame++){
    f.update(frame/60,1/60,{active:frame<170,x:Math.sin(frame*.1),y:0},false,frame<120?frame%3:2);
    const {x,y,z}=u.weights.value;
    assert.ok(Math.min(x,y,z)>=0 && Math.abs(x+y+z-1)<1e-6);
    if(frame===99) assert.ok(u.wake.value.every(v=>v.z>0));
  }
  assert.equal(u.weights.value.z,1);
  assert.ok(u.wake.value.every(v=>v.z<1e-4));
  f.update(3,0,{x:1,y:1,active:true},true,1);
  assert.equal(u.weights.value.y,1);
  assert.ok(u.wake.value.every(v=>v.z===0));
  assert.equal(u.clockTime.value,0);
  assert.ok(cloud.rotation.x===0 && cloud.rotation.y===0 && cloud.rotation.z===0);
  f.dispose();
});

test('narrow viewports retain all three shapes with fewer, larger grains', () => {
  const f=createFlock(), cloud=f.group.children[0], geo=cloud.geometry;
  const view=(width,height,dpr)=>cloud.onBeforeRender({
    getCurrentViewport(v){v.set(0,0,width*dpr,height*dpr);},
    getPixelRatio(){return dpr;},
  });
  view(1280,720,1);
  const full=geo.drawRange.count;
  assert.equal(full,geo.attributes.position.count);
  view(390,844,1.25);
  const narrow=geo.drawRange.count;
  assert.ok(narrow<full);
  const ratio=narrow/full * cloud.material.uniforms.sizeCorrection.value**2;
  assert.ok(ratio>.9 && ratio<1.1);
  for(const key of ['position','sealShape','boatShape']){
    const attr=geo.attributes[key];
    const bounds=new Box3().setFromBufferAttribute(attr);
    const sample=attr.clone();
    sample.count=narrow;
    const small=new Box3().setFromBufferAttribute(sample);
    assert.ok(bounds.min.distanceTo(small.min)<.1 && bounds.max.distanceTo(small.max)<.1);
  }
  view(1440,810,1.5);
  assert.equal(geo.drawRange.count,full);
  assert.equal(cloud.material.uniforms.sizeCorrection.value,1);
  f.dispose();
});

