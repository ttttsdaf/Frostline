import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRoute, stops, end } from '../route.js';
import { createViewControls } from '../view-controls.js';

// Exercise the actual HUD update and click handlers without a renderer.
function gallery(t) {
  const elements = new Map();
  function get(selector) {
    if (!elements.has(selector)) elements.set(selector, {
      hidden: true, style: {}, setAttribute() {}, querySelectorAll: () => [],
    });
    return elements.get(selector);
  }
  const hud = { querySelector: get };
  const stage = Object.assign(new EventTarget(), { dataset: { state: 'ready' }, append() {} });
  const globals = {
    window: new EventTarget(), location: { hash: '' },
    document: Object.assign(new EventTarget(), { createElement: () => hud }),
  };
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
    globalThis[name] = value;
  }
  const route = makeRoute(stage);
  const approach = Object.assign(new EventTarget(), { querySelector: get });
  const view = createViewControls(stage, new EventTarget(), approach, new EventTarget(), .3, { route });
  route.bind(view);
  function settle(frames = 150) {
    for (let i = 0; i < frames; i++) route.update(view.sample(1 / 60).distance, true);
    return view.sample(0).distance;
  }
  function wheel(pixels, frames) {
    stage.dispatchEvent(Object.assign(new Event('wheel'), { deltaMode: 0, deltaY: pixels }));
    return settle(frames);
  }
  return { route, view, button: get('.advance'), plate: get('.plate'), wheel, settle };
}

test('releasing the wheel between exhibits leaves a labelled, reachable specimen', t => {
  const { view, plate, wheel } = gallery(t);
  for (const count of [14, 15, 16]) {
    view.reset();
    const d = wheel(count * 204);
    assert.ok(!plate.hidden);
    assert.ok(Math.min(Math.abs(d - 1), Math.abs(d - 1.55)) < .151);
  }
  view.reset();
  assert.ok(Math.abs(wheel(5 * 600) - 1.12) < .001);
  assert.ok(Math.abs(wheel(120) - 1.4) < .001);
});

test('small wheel steps reveal the accumulated return and leave a clean next gesture', t => {
  const { view, button, wheel } = gallery(t);
  view.seek(4.25);
  let previous = 0;
  for (let i = 0; i < 9; i++) {
    assert.ok(Math.abs(wheel(120, 75) - 4.25) < .001);
    const fill = parseFloat(button.style.backgroundSize);
    assert.ok(fill > previous && fill < 100);
    previous = fill;
  }
  assert.equal(wheel(120, 75), 0);
  assert.ok(Math.abs(wheel(120, 75) - .05) < .001);
});

test('paused scrolls center the astrolabe and reach the forms before offering the return', t => {
  const { button, view, wheel, settle } = gallery(t);
  for (let i = 0; i < 27; i++) wheel(120);
  assert.ok(Math.abs(wheel(120) - 1.4) < 1e-6);
  assert.equal(button.textContent, 'Center astrolabe ↓');
  button.onclick();
  assert.ok(Math.abs(settle() - 1.55) < 1e-6);
  assert.equal(button.textContent, 'Enter the rings ↓');
  view.reset();
  for (let i = 0; i < 15; i++) wheel(600);
  assert.ok(Math.abs(wheel(600) - 4) < 1e-6);
  assert.equal(button.textContent, 'View the forms ↓');
  button.onclick();
  assert.ok(Math.abs(settle() - 4.25) < 1e-6);
  assert.equal(button.textContent, 'Back to snow ↑');
  button.onclick();
  assert.equal(settle(), 0);
  assert.ok(button.hidden);
});

test('visible advance labels follow the actual forward key stop at transition edges', t => {
  const { button, route } = gallery(t);
  let destination;
  const go = x => { destination = x; };
  route.bind({ distance: go });
  for (const d of [0, .55, 4.43, end]) {
    route.update(d, true);
    assert.ok(button.hidden, String(d));
  }
  for (const [d, label, target] of [
    [.551, 'To the ice ↓', 1], [.9, 'Center tern ↓', 1], [.92, 'Center tern ↓', 1],
    [.974, 'Center tern ↓', 1],
    [.976, 'Next specimen ↓', 1.55], [1, 'Next specimen ↓', 1.55],
    [1.524, 'Center astrolabe ↓', 1.55], [1.526, 'Enter the rings ↓', 2.38],
    [2, 'Through the ice ↓', 2.38], [2.38, 'Through the ice ↓', 3.06],
    [3.06, 'Through the ice ↓', 3.68], [3.68, 'Through the ice ↓', 4.25],
    [4.224, 'View the forms ↓', 4.25], [4.226, 'Back to snow ↑', end],
    [4.25, 'Back to snow ↑', end], [4.429, 'Back to snow ↑', end],
  ]) {
    route.update(d, true);
    assert.ok(!button.hidden, String(d));
    assert.equal(button.textContent, label, String(d));
    destination = undefined;
    button.onclick();
    assert.equal(destination, target, String(d));
    for (const key of ['ArrowDown', 'PageDown']) {
      destination = undefined;
      assert.ok(route.key(key, d, go));
      assert.equal(destination, target, key + ' at ' + d);
    }
  }
});

test('keyboard navigation keeps the stop sequence and leaves focused buttons to the browser', t => {
  const { button, route } = gallery(t);
  const calls = [];
  const go = x => calls.push(x);
  for (const [index, d] of stops.entries()) {
    for (const key of ['ArrowUp', 'PageUp']) {
      assert.ok(route.key(key, d, go));
      assert.equal(calls.pop(), index ? stops[index - 1] : stops.at(-2) - end);
    }
    for (const key of ['ArrowDown', 'PageDown']) {
      assert.ok(route.key(key, d, go));
      assert.equal(calls.pop(), stops[index + 1] ?? end + stops[1]);
    }
    assert.ok(route.key('End', d, go));
    assert.equal(calls.pop(), 4.25);
  }
  route.update(1.4, true);
  document.activeElement = Object.assign(button, { closest: () => button });
  assert.equal(route.key('Enter', 1.4, go), false);
  assert.equal(route.key('Home', 1.4, go), false);
  assert.deepEqual(calls, []);
});
