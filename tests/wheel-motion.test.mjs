import assert from 'node:assert/strict';
import test from 'node:test';
import { createViewControls } from '../view-controls.js';

function simulate(t, reduced = false) {
  const before = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => { globalThis.window = before; });
  const stage = Object.assign(new EventTarget(), { dataset: { state: 'ready' } });
  const viewport = Object.assign(new EventTarget(), { clientHeight: 810 });
  const approach = Object.assign(new EventTarget(), { querySelector: () => ({}) });
  const pref = Object.assign(new EventTarget(), { matches: reduced });
  const view = createViewControls(stage, viewport, approach, pref);
  return {
    view,
    sample: seconds => view.sample(seconds).distance,
    wheel: (deltaY, deltaMode = 0, keys = {}) => stage.dispatchEvent(
      Object.assign(new Event('wheel', { cancelable: true }), { deltaY, deltaMode, ...keys })),
  };
}

test('wheel grouping preserves the destination across coarse and fine DOM pixel events', t => {
  const { view, sample, wheel } = simulate(t);
  for (const pixels of [1207.5, 1335, 2336.25]) {
    for (const n of [1, 3, 15, 120]) {
      view.reset();
      for (let i = 0; i < n; i++) {
        wheel(pixels / n);
        sample(1.5 / n);
      }
      assert.ok(Math.abs(sample(4) - Math.min(1, pixels / 2250)) < 1e-8);
      wheel(-pixels);
      assert.ok(sample(4) < 1e-8);
    }
  }
});

test('a large fling traverses the frost, saturates once and reverses on the next frame', t => {
  const { sample, wheel } = simulate(t);
  for (let i = 0; i < 100; i++) wheel(100000);
  let previous = 0;
  let frostFrames = 0;
  for (let i = 0; i < 120; i++) {
    const visible = sample(1 / 60);
    assert.ok(visible >= previous && visible <= 1 && visible - previous <= .03);
    if (visible > .48 && visible < .88) frostFrames++;
    previous = visible;
  }
  assert.ok(frostFrames >= 12 && previous > .999);
  wheel(-100000);
  const middle = sample(.25);
  assert.ok(middle > .48 && middle < .88);
  wheel(45);
  assert.ok(sample(1 / 60) > middle);
  assert.ok(sample(2) < middle + .021);
});

test('line and page units agree with pixels, reduced motion and platform zoom are preserved', t => {
  const { view, sample, wheel } = simulate(t, true);
  for (const [dy, mode] of [[810, 0], [45, 1], [1, 2]]) {
    view.reset();
    assert.equal(wheel(dy, mode), false);
    assert.equal(sample(1 / 60), .36);
    for (const keys of [{ ctrlKey: true }, { metaKey: true }]) {
      assert.equal(wheel(50, 0, keys), true);
    }
    assert.equal(wheel(Infinity), true);
    assert.equal(sample(1 / 60), .36);
  }
});
