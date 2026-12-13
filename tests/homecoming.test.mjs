import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHomecoming} from '../scene-journey.js';

test('return from the gallery keeps control, camera and snow on independent clocks',()=>{
  for (const hz of [30,60,144]){
    const home=createHomecoming();
    for(const duration of [.8,1.35,2.60]){
      const n=Math.floor(hz*duration);
      let prev=0;
      for(let i=1;i<=n;i++){
        const a=home.sample(4.35+.60*i/n,1/hz);
        assert(a.cross>=prev && a.cross<=1);
        if(a.cross>.03)assert(a.height>.92&&a.flight>.92);
        prev=a.cross;
      }
      let a=home.sample(0,1/hz);
      assert(a.height>.99 && a.flight>.96);
      for(let i=0;i<hz*1.24;i++)a=home.sample(0,1/hz);
      assert.equal(a.cross,1);
      assert(a.flight>.10&&a.flight<.22);
      assert(a.height>.62&&a.height<.75);
      for(let i=0;i<hz*.52;i++)a=home.sample(0,1/hz);
      assert.equal(a.flight,0);
      assert(a.height>.32&&a.height<.47);
      for(let i=0;i<hz*1.25;i++)a=home.sample(0,1/hz);
      assert.deepEqual({...a},{cross:0,flight:0,phase:0,height:0});
    }
    // Abort in either direction, or suppress all motion on preference change.
    for(let i=1;i<=hz;i++)home.sample(4.87,1/hz);
    let a=home.sample(4.71,1/hz);
    assert(a.cross>0);
    for(let i=0;i<hz;i++)a=home.sample(4.7-.49*i/hz,1/hz);
    assert.equal(a.height,0);
    home.sample(4.95,1/hz);
    assert.equal(home.sample(0,1/hz,true).flight,0);
    assert.equal(home.sample(.2,1/hz).height,0);
  }
});
