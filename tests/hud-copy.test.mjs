import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { introDuration, sampleIntro } from '../intro.js';
import { createSoundLabelVisual, decodeHudCopy, scrambleHudCopy } from '../hud-copy.js';

const file = (name) => readFile(new URL(name, import.meta.url), 'utf8');
const duration = (11 * 1000) / 60;
const [main, styles, markup] = await Promise.all([
  file('../main.js'),
  file('../style.css'),
  file('../index.html'),
]);

function between(source, first, last) {
  const start = source.indexOf(first);
  const end = source.indexOf(last, start + first.length);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}

function element(textContent = '') {
  return {
    textContent,
    dataset: {},
    attributes: { 'aria-pressed': 'false' },
    disabled: true,
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    addEventListener(type, callback) {
      this[type] = callback;
    },
  };
}

function app({ available = true } = {}) {
  const soundToggle = element();
  const soundLabel = element('Sound off');
  const replay = element();
  const calls = [];
  let time = 0;
  let pending;
  const context = {
    soundToggle,
    soundLabel,
    replay,
    createSoundLabelVisual,
    decodeHudCopy,
    introDuration,
    sampleIntro,
    audio: null,
    stage: { dataset: { state: 'loading' } },
    approach: element(),
    travelSlider: element(),
    viewport: element(),
    hudCopy: [],
    window: available ? { AudioContext() {} } : {},
    desktopHud: { matches: true },
    reducedMotion: { matches: false },
    forcedColors: { matches: false },
    clearTravel() {
      calls.push('clearTravel');
    },
    performance: { now: () => time },
    sound: {
      setEnabled(value) {
        calls.push(value);
        return new Promise((resolve, reject) => {
          pending = { resolve, reject };
        });
      },
      resetOpening() {
        calls.push('resetOpening');
      },
    },
  };
  const settings = between(main, '  const audioAvailable', '  function positionCamera(');
  const state = between(main, '  function setState(', '  function updateLabels(');
  const listeners = between(main, "  replay.addEventListener('click'", "  scrub.addEventListener('input'");
  const render = between(
    main,
    '    const elapsed = currentShot ? introDuration : introTime;',
    '    if (!complete || progress.value !== 1)',
  );
  const tick = runInNewContext(
    `
    let introTime = 0, currentShot = null, manual = false;
    ${settings}
    ${state}
    ${listeners}
    (seconds, time) => {
      introTime = seconds;
      ${render}
    }
  `,
    context,
  );
  return {
    soundToggle,
    soundLabel,
    replay,
    calls,
    tick(seconds, now, { desktop = true, reduced = false, forced = false } = {}) {
      time = now;
      context.desktopHud.matches = desktop;
      context.reducedMotion.matches = reduced;
      context.forcedColors.matches = forced;
      tick(reduced ? introDuration : seconds, now);
    },
    resolve(value) {
      pending.resolve(value);
    },
    reject(error) {
      pending.reject(error);
    },
  };
}

test('initial icon and first placeholder share the 6.10 s boundary; complete word still at 6.73', () => {
  const arm = app();
  arm.tick(6, 0);
  assert.equal(arm.soundToggle.disabled, false);
  assert.ok('iconPending' in arm.soundToggle.dataset);
  assert.equal(arm.soundLabel.dataset.preview, '');
  arm.tick(6.099, 100);
  assert.ok('iconPending' in arm.soundToggle.dataset);
  arm.tick(6.1, 110);
  assert.ok(!('iconPending' in arm.soundToggle.dataset));
  assert.match(arm.soundLabel.dataset.preview, /^[+/·:= ]+$/);
  arm.tick(6.729, 730);
  assert.match(arm.soundLabel.dataset.preview, /^Sound of[+/·:=]$/);
  arm.tick(6.73, 731);
  assert.equal(arm.soundLabel.dataset.preview, undefined);
  assert.equal(arm.soundLabel.textContent, 'Sound off');
});

test('optimistic click commits icon and decode synchronously before WebAudio resolves, and rolls back if rejected', async () => {
  const arm = app();
  arm.tick(6.4, 1000);
  const click = arm.soundToggle.click();
  // Immediately committed on click frame (< 80 ms) while async audio enable is pending
  assert.equal(arm.soundToggle.disabled, true);
  assert.equal(arm.soundToggle.attributes['aria-pressed'], 'true');
  assert.equal(arm.soundLabel.textContent, 'Sound on');
  assert.match(arm.soundLabel.dataset.preview, /^[+/·:= ]+$/);
  arm.resolve(true);
  await click;
  assert.equal(arm.soundToggle.disabled, false);
  arm.tick(6.8, 1000 + duration - 1);
  assert.match(arm.soundLabel.dataset.preview, /^Sound o[+/·:=]$/);
  arm.tick(6.81, 1000 + duration + 0.01);
  assert.equal(arm.soundLabel.dataset.preview, undefined);

  // Rollback if setEnabled returns unchanged state
  arm.tick(7.0, 2000);
  const failClick = arm.soundToggle.click();
  assert.equal(arm.soundToggle.attributes['aria-pressed'], 'false');
  arm.resolve(true);
  await failClick;
  assert.equal(arm.soundToggle.attributes['aria-pressed'], 'true');
  assert.equal(arm.soundLabel.textContent, 'Sound on');
});

test('markup and styles preserve sound-label preview and forced-colors rules', () => {
  assert.match(markup, /id="sound-label"/);
  assert.match(styles, /#sound\[aria-pressed="true"\]::before/);
  assert.match(styles, /@media \(forced-colors: active\)/);
});

test('scrambleHudCopy preserves resolved prefix and punctuation while scrambling unresolved letters', () => {
  const sample = 'Night Shelter.\nPolar night: 01';
  const full = scrambleHudCopy(sample, 4, sample.length);
  assert.equal(full, sample);

  const partial = scrambleHudCopy(sample, 3, 6);
  assert.equal(partial.slice(0, 6), 'Night ');
  assert.equal(partial[13], '.');
  assert.equal(partial[14], '\n');
  assert.equal(partial[26], ':');
  assert.notEqual(partial, sample);
  assert.match(partial.slice(6, 13), /^[A-Za-z0-9]+$/);
});
