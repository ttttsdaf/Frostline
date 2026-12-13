import assert from 'node:assert/strict';
import test from 'node:test';
import { introDuration, sampleIntro } from '../intro.js';
import { createViewControls } from '../view-controls.js';
import { journeyStops, sampleJourney } from '../scene-journey.js';
import { createSoundscape } from '../soundscape.js';
import { advanceHoverLight, modelHoverLightProfile } from '../hover-light.js';

test('hover light uses the same continuous response over split frame times', () => {
  const profile = modelHoverLightProfile;
  let light = 0;
  for (let i = 0; i < 60; i++) light = advanceHoverLight(light, 1, profile.riseSeconds / 60, profile);
  assert.ok(Math.abs(light - (1 - Math.exp(-1))) < 1e-12);
  assert.ok(Math.abs(advanceHoverLight(light, 0, profile.decaySeconds, profile) - light * Math.exp(-1)) < 1e-12);
});

test('hover light starts reentry from the remaining light and can fully extinguish', () => {
  const profile = modelHoverLightProfile;
  const peak = advanceHoverLight(0, 1, .420, profile);
  const retained = advanceHoverLight(peak, 0, .220, profile);
  assert.ok(retained > 0 && retained < peak);
  assert.ok(advanceHoverLight(retained, 1, .420, profile) > peak);
  assert.equal(advanceHoverLight(retained, 0, 30, profile), 0);
});

test('opening has deterministic, clamped first and last frames', () => {
  assert.deepEqual(sampleIntro(-2), sampleIntro(0));
  assert.deepEqual(sampleIntro(NaN), sampleIntro(0));
  assert.deepEqual(sampleIntro(introDuration + 10), sampleIntro(introDuration));
  assert.equal(sampleIntro(0).fraction, 0);
  assert.equal(sampleIntro(introDuration).fraction, 1);
  assert.equal(sampleIntro(0).hoverEnabled, false);
  assert.equal(sampleIntro(introDuration).settled, true);
  assert.deepEqual(sampleIntro(2.4), sampleIntro(2.4));
});

test('opening flash follows the stable wire and hover starts during landing', () => {
  assert.ok(sampleIntro(1.5).fraction >= .23);
  assert.ok(Math.abs(sampleIntro(2.4).fraction - .421) < .001);
  assert.equal(sampleIntro(5.9).hoverEnabled, false);
  const landing = sampleIntro(6.25);
  assert.equal(landing.titlesVisible, true);
  assert.equal(landing.hoverEnabled, true);
  assert.equal(landing.settled, false);
  assert.ok(landing.parallax > 0 && landing.parallax < 1);
  assert.equal(sampleIntro(introDuration).parallax, 1);
});

test('camera landing keeps moving in successively smaller increments', () => {
  const stations = [3.8, 4.8, 5.8, 6.8, 7.8].map((time) => sampleIntro(time).landing);
  const increments = stations.slice(1).map((value, index) => value - stations[index]);
  assert.ok(increments.every((amount, index) => amount > 0 && (!index || amount < increments[index - 1])));
  assert.equal(stations.at(-1), 1);
});

test('early hover accepts mouse movement with navigation still locked', () => {
  const stage = new EventTarget();
  stage.dataset = { state: 'intro', hoverEnabled: 'true' };
  const viewport = new EventTarget();
  viewport.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720 });
  const approach = new EventTarget();
  approach.querySelector = () => ({ textContent: '' });
  const preference = new EventTarget();
  preference.matches = false;
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  try {
    const view = createViewControls(stage, viewport, approach, preference);
    const park = () => viewport.dispatchEvent(Object.assign(new Event('pointermove'),
      { pointerType:'mouse', clientX:320, clientY:360 }));
    stage.dataset.hoverEnabled='false';
    park();
    view.sample(.01);
    assert.equal(view.pointer.active,false);
    stage.dataset.hoverEnabled='true';
    view.sample(.01);
    assert.equal(view.pointer.active,true);
    assert.equal(view.pointer.x,-.5);
    for (const clear of [() => viewport.dispatchEvent(new Event('pointerleave')),
        () => window.dispatchEvent(new Event('blur')), () => view.reset()]) {
      stage.dataset.hoverEnabled='false';
      park();
      clear();
      stage.dataset.hoverEnabled='true';
      view.sample(.01);
      assert.equal(view.pointer.active,false);
    }
    viewport.dispatchEvent(Object.assign(new Event('pointermove'), { pointerType: 'mouse', clientX: 720, clientY: 360 }));
    stage.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 45, deltaMode: 0 }));
    assert.equal(view.pointer.active, true);
    assert.equal(view.sample(10).distance, 0);
    stage.dataset.state = 'ready';
    stage.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 45, deltaMode: 0 }));
    assert.ok(Math.abs(view.sample(10).distance - .02) < .00001);
    approach.dispatchEvent(new Event('click'));
    assert.equal(view.sample(10).distance, .30);
    assert.equal(view.sample(10).inspection, 1);
    approach.dispatchEvent(new Event('click'));
    assert.equal(view.sample(10).distance, 0);
    assert.equal(view.sample(10).inspection, 0);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('touch tap activates a temporary hover burst that decays cleanly while touch swipe clears hover', () => {
  const stage = new EventTarget();
  stage.dataset = { state: 'ready', hoverEnabled: 'true', chamber: 'false' };
  const viewport = new EventTarget();
  viewport.dataset = {};
  viewport.getBoundingClientRect = () => ({ left: 0, top: 0, width: 390, height: 844 });
  viewport.setPointerCapture = () => {};
  viewport.releasePointerCapture = () => {};
  viewport.hasPointerCapture = () => false;
  const approach = new EventTarget();
  approach.querySelector = () => ({ textContent: '' });
  const preference = new EventTarget();
  preference.matches = false;
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  try {
    const view = createViewControls(stage, viewport, approach, preference);
    viewport.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch', pointerId: 1, button: 0, clientX: 195, clientY: 422 }));
    assert.equal(view.pointer.active, true);
    viewport.dispatchEvent(Object.assign(new Event('pointerup'), { pointerType: 'touch', pointerId: 1, button: 0, clientX: 196, clientY: 423 }));
    assert.equal(view.pointer.active, true);
    viewport.dispatchEvent(Object.assign(new Event('pointerleave'), { pointerType: 'touch' }));
    assert.equal(view.pointer.active, true);
    view.sample(0.60);
    assert.equal(view.pointer.active, true);
    view.sample(0.75);
    assert.equal(view.pointer.active, false);

    // Touch drag resolves axis and clears hover
    viewport.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch', pointerId: 2, button: 0, clientX: 195, clientY: 422 }));
    assert.equal(view.pointer.active, true);
    viewport.dispatchEvent(Object.assign(new Event('pointermove'), { pointerType: 'touch', pointerId: 2, clientX: 195, clientY: 380 }));
    assert.equal(view.pointer.active, false);
    viewport.dispatchEvent(Object.assign(new Event('pointerup'), { pointerType: 'touch', pointerId: 2, button: 0, clientX: 195, clientY: 380 }));
    assert.equal(view.pointer.active, false);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('changing wheel direction cancels the queued movement in the opposite direction', () => {
  const stage = new EventTarget();
  stage.dataset = { state: 'ready' };
  const approach = new EventTarget();
  approach.querySelector = () => ({ textContent: '' });
  const preference = new EventTarget();
  preference.matches = false;
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  try {
    const view = createViewControls(stage, new EventTarget(), approach, preference);
    const wheel = (deltaY) => stage.dispatchEvent(Object.assign(new Event('wheel'), { deltaY, deltaMode: 0 }));
    for (let index = 0; index < 15; index++) wheel(45);
    const before = view.sample(1 / 30).distance;
    wheel(-45);
    assert.ok(view.sample(1 / 60).distance < before, 'a reverse wheel event should move back on the next sample');
    wheel(45);
    assert.ok(view.sample(1).distance > before);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('the scroll route retreats monotonically until the shelter exits, including when traversed backward', () => {
  const positions = [0, .08, .20, .30, .40, .52, .64, .80, .87];
  const poses = positions.map((position) => sampleJourney(position));
  assert.ok(poses.every((pose, index) => !index || pose.pullback > poses[index - 1].pullback));
  assert.ok(poses.every(({ advance }) => advance === 0));
  assert.ok(sampleJourney(.40).pullback >= .30);
  assert.ok(sampleJourney(.64).pullback >= .70);
});

test('the 32- and 64-step wheel sequences reveal the expected scenes and come back smoothly', () => {
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  try {
    for (const steps of [32, 64]) {
      const stage = new EventTarget();
      stage.dataset = { state: 'ready' };
      const approach = new EventTarget();
      approach.querySelector = () => ({ textContent: '' });
      const preference = new EventTarget();
      preference.matches = false;
      const controls = createViewControls(stage, new EventTarget(), approach, preference);
      const wheel = (deltaY) => {
        stage.dispatchEvent(Object.assign(new Event('wheel'), { deltaY, deltaMode: 0 }));
        const pose = controls.sample(1 / 6);
        return sampleJourney(pose.distance, false, pose.inspection);
      };

      for (let index = 0; index < steps; index++) wheel(45);
      const outbound = sampleJourney(controls.sample(1).distance);
      assert.equal(outbound.chamberActive, steps === 64);
      if (steps === 32) assert.ok(outbound.frost > 0);

      let lastOutdoor = 1;
      for (let index = 0; index < steps; index++) {
        const frame = wheel(-45);
        if (frame.chamberActive) continue;
        assert.equal(frame.advance, 0);
        assert.ok(frame.pullback <= lastOutdoor);
        lastOutdoor = frame.pullback;
      }
      assert.ok(controls.sample(1).distance < .00001);
    }
  } finally {
    globalThis.window = previousWindow;
  }
});

test('journey clamps input and keeps indoor and outdoor interaction mutually exclusive', () => {
  assert.deepEqual(sampleJourney(-.2), sampleJourney(journeyStops.overview));
  assert.deepEqual(sampleJourney(NaN), sampleJourney(journeyStops.overview));
  assert.deepEqual(sampleJourney(1.2), sampleJourney(journeyStops.end));
  assert.equal(sampleJourney(journeyStops.approach, false, 1).advance, 1);
  assert.equal(sampleJourney(journeyStops.frostStart, false, 1).advance, 0);
  assert.ok(sampleJourney(journeyStops.frostStart).frost > .10);
  assert.ok(sampleJourney(.87).mask >= .99 && sampleJourney(.89).mask >= .99);
  assert.equal(sampleJourney(.879).chamberActive, false);
  assert.equal(sampleJourney(.88).chamberActive, true);
  assert.equal(sampleJourney(.88).shelterHover, false);
  assert.equal(sampleJourney(journeyStops.end).chamberReveal, 1);
  assert.equal(sampleJourney(0).shelterHover, true);
});

test('held positions, rapid reversals and reduced-motion seeks use only current progress', () => {
  const positions = [0, .30, .49, .75, .879, .88, .879, .88, .94, 1];
  for (const reduced of [false, true]) {
    const forward = positions.map((position) => sampleJourney(position, reduced));
    assert.deepEqual([...positions].reverse().map((position) => sampleJourney(position, reduced)), [...forward].reverse());
    for (const sample of forward) assert.ok(Object.values(sample).every((value) => typeof value === 'boolean' || Number.isFinite(value)));
    assert.deepEqual(sampleJourney(.75, reduced), sampleJourney(.75, reduced));
    assert.equal(sampleJourney(1, reduced).chamberActive, true);
    assert.equal(sampleJourney(0, reduced).chamberActive, false);
    if (reduced) assert.ok(forward.every(({ frost, pullback }) => frost === 0 && pullback === 0));
  }
});

test('turning on sound inside the chamber does not replay a muted passage', async () => {
  const scheduledTones = [];
  const param = () => ({ value: 0, setTargetAtTime() {}, cancelAndHoldAtTime() {}, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ gain: param(), frequency: param(), Q: param(), pan: param(), connect(target) { return target; }, disconnect() {}, start() {}, stop() {} });
  const original = globalThis.AudioContext;
  globalThis.AudioContext = class {
    state = 'running';
    sampleRate = 8000;
    currentTime = 0;
    destination = node();
    createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
    createGain = node;
    createBufferSource = node;
    createBiquadFilter = node;
    createStereoPanner = node;
    createOscillator() { return { ...node(), start(time) { if (time !== undefined) scheduledTones.push(time); } }; }
    async suspend() { this.state = 'suspended'; }
  };
  try {
    const sound = createSoundscape();
    await sound.setEnabled(true);
    const position = (journeyProgress) => sound.update({ opening: 1, journeyProgress });
    position(.79);
    await sound.setEnabled(false);
    position(.92);
    await sound.setEnabled(true);
    position(.96);
    assert.equal(scheduledTones.length, 0);
    position(.20);
    position(.92);
    position(.84);
    position(.93);
    assert.equal(scheduledTones.length, 3);
  } finally {
    globalThis.AudioContext = original;
  }
});
