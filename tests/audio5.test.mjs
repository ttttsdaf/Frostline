import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createSoundscape } from '../soundscape.js';

test('shelter sound follows hover independently of annotation order and culling, chamber keeps its own cues', async () => {
  const main = await readFile(new URL('../main.js', import.meta.url), 'utf8');
  const start = main.indexOf('    const annotationLinks = annotations.draw(markers);');
  const end = main.indexOf('    if (inspect || hoverLightLock)', start);
  assert.ok(start > 0 && end > start);
  const output = [];
  const frame = runInNewContext(
    '(outdoors, character, markers) => {\n' + main.slice(start, end) + '\n}', {
      annotations: { draw() {} }, sound: { update({cluster, lift}) { output.push([cluster, lift]); } },
      travel: {}, opening: { hoverEnabled: true }, pose: {}, fraction: 1,
      viewControls: { pointer: {} }, manual: false, inspectedTravel: null, currentShot: null,
    }
  );
  const character = {hoverVoice: { id: 0, strength: .48 }};
  const label = {id: 9, strength: .9};
  frame(true, character, [label]);
  frame(true, character, []);
  frame(false, character, [label]);
  frame(true, {hoverVoice: null}, [label]);
  assert.deepEqual(output, [['0', .48], ['0', .48], ['9', .9], ['', 0]]);
});

test('no context before explicit enable, running state waits for audio clock, disposal closes it', async () => {
  const previous = globalThis.AudioContext;
  const previousFrame = globalThis.requestAnimationFrame;
  let clock = 0;
  const events = [];
  const param = () => ({value: 0, setTargetAtTime() {}, cancelAndHoldAtTime() {}});
  const node = () => ({
    gain: param(), frequency: param(), Q: param(),
    connect(to) { return to; }, start() {events.push('source');},
  });
  globalThis.AudioContext = class {
    constructor() { events.push('created'); }
    state = 'running';
    get currentTime() { return clock; }
    sampleRate = 8000;
    destination = node();
    createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
    createBufferSource = node;
    createBiquadFilter = node;
    createOscillator = node;
    createGain = node;
    async resume() {events.push('resume');this.state='running';}
    async suspend() {events.push('suspend');this.state='suspended';}
    async close() {events.push('close');this.state='closed';}
  };
  try {
    globalThis.requestAnimationFrame = () => {};
    const sound = createSoundscape();
    sound.update({opening: 1, lift: 1, cluster: 'block'});
    assert.deepEqual(events, []);
    let settled = false;
    const pending = sound.setEnabled(true).then(value => { settled = true; return value; });
    await new Promise(resolve => setTimeout(resolve, 24));
    assert.equal(settled, false);
    clock = .01;
    assert.equal(await pending, true);
    assert.deepEqual(events, ['created', 'source', 'source']);
    sound.dispose();
    assert.equal(events.at(-1), 'close');
    const aborted = createSoundscape();
    aborted.dispose();
    assert.deepEqual(events, ['created', 'source', 'source', 'close']);
  } finally {
    globalThis.AudioContext = previous;
    globalThis.requestAnimationFrame = previousFrame;
  }
});
