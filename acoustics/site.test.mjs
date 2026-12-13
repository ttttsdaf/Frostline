import test from 'node:test';
import assert from 'node:assert/strict';
import {createSoundscape} from '../soundscape.js';

function harness() {
  const voices=[], automation=[];
  const param = () => ({
    value:0, cancelAndHoldAtTime(){},
    setTargetAtTime(v,t,d){assert.ok(Number.isFinite(v+t+d) && d>0);automation.push([v,t,d]);},
    setValueAtTime(v,t){assert.ok(Number.isFinite(v+t));},
    exponentialRampToValueAtTime(v,t){assert.ok(Number.isFinite(v+t) && v>0);},
  });
  function node(){
    return {gain:param(),frequency:param(),Q:param(),pan:param(),playbackRate:param(),
      connect(n){return n;},disconnect(){},start(t){voices.push([this,t]);},stop(t){this.stopped=t;}};
  }
  class AudioContext {
    state='running';currentTime=0;sampleRate=44100;destination=node();
    createBuffer(_count,n){return {getChannelData:()=>new Float32Array(n)};}
    createGain=node;createOscillator=node;createStereoPanner=node;
    createBufferSource=node;createBiquadFilter=node;
    constructor(){this.tick=(s)=>this.currentTime+=s;AudioContext.active=this;}
    async close(){this.state='closed';}
  }
  return {voices,automation,AudioContext};
}
test('late scene audio is opt in, responds once per event and does not queue muted gestures', async()=>{
  const original=globalThis.AudioContext;
  const {voices,AudioContext}=harness();
  globalThis.AudioContext=AudioContext;
  const sound=createSoundscape();
  try {
    const still={active:false,x:0,y:0};
    const step=(d,open=false,i=0,p=still,elapsed=.25)=>{
      AudioContext.active?.tick(elapsed);
      sound.site(d,open,i,p);
    };
    step(1);step(1,true);step(1);
    assert.equal(voices.length,0);
    assert.equal(await sound.setEnabled(true),true);
    step(1);
    const base=voices.length;
    step(1,true);assert.ok(voices.length>base,'opening detail must sound');
    const afterOpen=voices.length;
    step(1,true);step(1,true);
    assert.equal(voices.length,afterOpen,'holding detail must not loop the cue');
    step(1);assert.ok(voices.length>afterOpen,'closing detail must sound');
    step(1.55);step(2.3);step(3.3);step(4.25);
    const beforeTurn=voices.length;
    step(4.25,false,1);
    assert.ok(voices.length>beforeTurn);
    const stillCount=voices.length;
    step(4.25,false,1);
    assert.equal(voices.length,stillCount);
    await sound.setEnabled(false);
    step(4.25,false,2);step(0);
    assert.equal(voices.length,stillCount);
    await sound.setEnabled(true);
    step(0);
    assert.equal(voices.length,stillCount,'silent return stays silent');
    sound.resetOpening();
    step(0);
    assert.equal(voices.length,stillCount);
  } finally {
    sound.dispose();
    globalThis.AudioContext=original;
  }
});

