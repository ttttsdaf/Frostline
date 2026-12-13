import assert from 'node:assert/strict';
import test from 'node:test';

const moduleUrl = process.env.C11_TEST_SOUND_MODULE
  ? new URL(process.env.C11_TEST_SOUND_MODULE, import.meta.url)
  : new URL('../soundscape.js', import.meta.url);
const { createSoundscape } = await import(moduleUrl);

test('Replay cancels old unstarted passage notes while wind keeps its release', async () => {
  const masterTargets = [];
  const tones = [];
  const parameter = () => ({
    value: 0,
    setTargetAtTime(...args) { this.targets?.push(args); },
    cancelAndHoldAtTime() {},
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  const node = () => ({
    gain: parameter(), frequency: parameter(), Q: parameter(), pan: parameter(),
    connect(target) { return target; }, disconnect() {}, start() {}, stop() {},
  });
  let context;
  const original = globalThis.AudioContext;
  globalThis.AudioContext = class {
    state = 'running';
    currentTime = 5;
    sampleRate = 8000;
    destination = node();
    constructor() { context = this; }
    createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
    createBufferSource = node;
    createBiquadFilter = node;
    createStereoPanner = node;
    createGain() {
      const output = node();
      if (!this.master) {
        this.master = output;
        output.gain.targets = masterTargets;
      }
      return output;
    }
    createOscillator() {
      return {
        ...node(), stops: [],
        start(time) {
          if (time !== undefined) {
            this.startTime = time;
            tones.push(this);
          }
        },
        stop(time) { this.stops.push(time); },
      };
    }
    async suspend() { this.state = 'suspended'; }
  };

  const sound = createSoundscape();
  try {
    await sound.setEnabled(true);
    const travel = journeyProgress => sound.update({ opening: 1, journeyProgress });
    travel(.80);
    travel(.91);
    assert.equal(tones.length, 3);
    context.currentTime = 5.03;
    await sound.setEnabled(false);
    assert.deepEqual(tones.map(tone => tone.stops.length), [1, 1, 1]);
    sound.resetOpening();
    assert.deepEqual(tones.map(tone => tone.stops.at(-1) < tone.startTime), [false, true, true]);
    assert.deepEqual(masterTargets, [[.55, 5, .065], [0, 5.03, .34]]);
    await sound.setEnabled(true);
    context.currentTime = 6;
    travel(.80);
    travel(.91);
    assert.equal(tones.length, 6);
    assert.ok(tones.slice(3).every(tone => tone.stops[0] > tone.startTime));
  } finally {
    if (context) await sound.setEnabled(true);
    globalThis.AudioContext = original;
  }
});
