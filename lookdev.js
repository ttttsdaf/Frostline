import { GUI } from 'three/addons/libs/lil-gui.module.min.js';

const defaults = Object.freeze({
  shadowGain: 0.689,
  midGain: 0.746,
  litGain: 0.816,
  frostGain: 0.596,
  crystalGain: 0.734,
  sssGain: 0.058,
  roughBias: -0.168,
  bakedBlend: 0.42,
  aoFloor: 0.256,
  uvScale: 1.391,
  seamLight: 0.761,
  seamBoost: 1.143,
  normalGain: 0.841,
});

const materialControls = [
  ['shadowGain', 'Shadow gain', 0.3, 2.2],
  ['midGain', 'Mid tone gain', 0.3, 2.0],
  ['litGain', 'Lit snow gain', 0.3, 1.8],
  ['frostGain', 'Edge frost', 0, 2.2],
  ['crystalGain', 'Crystal contrast', 0, 1.5],
  ['sssGain', 'Subsurface scatter', 0, 2.5],
  ['roughBias', 'Roughness bias', -0.4, 0.4],
  ['bakedBlend', 'Baked map blend', 0, 1.0],
  ['aoFloor', 'AO shadow floor', 0.05, 0.9],
  ['uvScale', 'Brick UV scale', 0.4, 2.0],
  ['seamLight', 'Mortar light', 0.2, 2.0],
  ['seamBoost', 'Seam boost', 0.5, 4.0],
  ['normalGain', 'Normal relief', 0.1, 2.5],
];
const views = ['overview', 'close'];
const poses = ['idle', 'peak', 'settling'];
const defaultShot = { view: 'overview', pose: 'idle', brickId: null };

function readPreset(preset, base = defaults) {
  if (!preset || typeof preset !== 'object' || Array.isArray(preset)) {
    throw new TypeError('The material preset must be an object.');
  }
  const result = { ...defaults, ...base };
  for (const key of Object.keys(preset)) {
    if (!Object.hasOwn(defaults, key)) throw new TypeError(`Unknown material parameter: ${key}`);
    result[key] = preset[key];
  }
  for (const [key, label, min, max] of materialControls) {
    if (!Number.isFinite(result[key]) || result[key] < min || result[key] > max) {
      throw new RangeError(`${label} must be a number between ${min} and ${max}.`);
    }
  }
  return result;
}

export function createLookdev({ applyPreset, renderShot, resetShot, defaultPreset = defaults }) {
  const materialDefaults = readPreset(defaultPreset);
  const gui = new GUI({ title: 'Frostline Live Lookdev' });
  gui.domElement.classList.add('frostline-lookdev');
  gui.domElement.style.top = '68px';

  const params = { ...materialDefaults };
  const selection = { ...defaultShot, brickId: -1, name: 'default' };
  const overlayState = { opacity: 0.5, split: 50, blend: 'normal', visible: false };
  const materialWidgets = [];
  const shotWidgets = [];
  let currentShot = null;
  let overlayImg = null;
  let overlayUrl = null;

  function ensureOverlay() {
    if (overlayImg) return overlayImg;
    overlayImg = document.createElement('img');
    overlayImg.alt = 'Lookdev reference overlay';
    Object.assign(overlayImg.style, {
      position: 'fixed',
      inset: '0',
      width: '100vw',
      height: '100vh',
      objectFit: 'cover',
      pointerEvents: 'none',
      zIndex: '40',
      display: 'none',
    });
    document.body.appendChild(overlayImg);
    return overlayImg;
  }

  function syncOverlay() {
    if (!overlayImg) return;
    overlayImg.style.display = overlayState.visible && overlayUrl ? 'block' : 'none';
    overlayImg.style.opacity = String(overlayState.opacity);
    overlayImg.style.mixBlendMode = overlayState.blend;
    overlayImg.style.clipPath = `inset(0 ${(100 - overlayState.split).toFixed(1)}% 0 0)`;
  }

  function loadReferenceImage() {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (overlayUrl) URL.revokeObjectURL(overlayUrl);
      overlayUrl = URL.createObjectURL(file);
      const img = ensureOverlay();
      img.src = overlayUrl;
      overlayState.visible = true;
      syncOverlay();
    }, { once: true });
    fileInput.click();
  }

  function clearReferenceImage() {
    overlayState.visible = false;
    if (overlayUrl) {
      URL.revokeObjectURL(overlayUrl);
      overlayUrl = null;
    }
    if (overlayImg) {
      overlayImg.removeAttribute('src');
      overlayImg.style.display = 'none';
    }
  }

  function refreshShotSelection() {
    const shot = currentShot ?? defaultShot;
    Object.assign(selection, shot, { brickId: shot.brickId ?? -1 });
    for (const widget of shotWidgets) widget.updateDisplay();
  }

  function getPreset() {
    return { ...params };
  }

  function setPreset(preset) {
    const next = readPreset(preset, materialDefaults);
    applyPreset(next);
    Object.assign(params, next);
    for (const widget of materialWidgets) widget.updateDisplay();
    if (currentShot) renderShot({ ...currentShot });
    return getPreset();
  }

  function setShot({ view = 'overview', pose = 'idle', brickId = null } = {}) {
    if (!views.includes(view)) throw new RangeError(`Unknown look development view: ${view}`);
    if (!poses.includes(pose)) throw new RangeError(`Unknown look development pose: ${pose}`);
    if (brickId !== null && (!Number.isSafeInteger(brickId) || brickId < 0)) {
      throw new RangeError('Brick ID must be a non-negative integer or null for automatic selection.');
    }
    const requested = { view, pose, brickId };
    const result = renderShot({ ...requested });
    currentShot = { ...requested, brickId: result?.brickId ?? brickId };
    refreshShotSelection();
    return result;
  }

  function reset() {
    resetShot();
    currentShot = null;
    refreshShotSelection();
    selection.name = 'default';
    nameWidget.updateDisplay();
    return setPreset(materialDefaults);
  }

  function freezeSelection() {
    try {
      setShot({ view: selection.view, pose: selection.pose, brickId: selection.brickId < 0 ? null : selection.brickId });
    } catch (error) {
      refreshShotSelection();
      window.alert(error.message);
    }
  }

  function downloadPreset() {
    const { view, brickId } = currentShot ?? defaultShot;
    const preset = [{ name: selection.name.trim() || 'untitled', view, brickId, params: getPreset() }];
    const url = URL.createObjectURL(new Blob([JSON.stringify(preset, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'frostline-lookdev.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function uploadPreset() {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0];
      if (!file) return;
      try {
        const entries = JSON.parse(await file.text());
        if (!Array.isArray(entries) || entries.length !== 1) {
          throw new TypeError('Select a JSON file containing one named preset.');
        }
        const { name, view, brickId, params: imported } = entries[0];
        if (typeof name !== 'string' || !name.trim()) throw new TypeError('The preset must have a name.');
        const next = readPreset(imported, materialDefaults);
        setShot({ view, pose: currentShot?.pose ?? 'idle', brickId });
        setPreset(next);
        selection.name = name.trim();
        nameWidget.updateDisplay();
      } catch (error) {
        window.alert(error.message);
      }
    }, { once: true });
    fileInput.click();
  }

  const matFolder = gui.addFolder('Brick Shader (V2)');
  for (const [key, label, min, max] of materialControls) {
    materialWidgets.push(matFolder.add(params, key, min, max, 0.01).name(label).onChange(() => setPreset(params)));
  }

  const refFolder = gui.addFolder('Reference Overlay');
  refFolder.add({ loadReferenceImage }, 'loadReferenceImage').name('Load ref image');
  refFolder.add(overlayState, 'visible').name('Show overlay').onChange(syncOverlay);
  refFolder.add(overlayState, 'opacity', 0, 1, 0.01).name('Opacity').onChange(syncOverlay);
  refFolder.add(overlayState, 'split', 0, 100, 1).name('Split wipe %').onChange(syncOverlay);
  refFolder.add(overlayState, 'blend', ['normal', 'difference']).name('Blend mode').onChange(syncOverlay);
  refFolder.add({ clearReferenceImage }, 'clearReferenceImage').name('Clear ref');

  const shots = gui.addFolder('Fixed shot');
  shotWidgets.push(
    shots.add(selection, 'view', views).name('View').onChange(freezeSelection),
    shots.add(selection, 'pose', poses).name('Pose').onChange(freezeSelection),
    shots.add(selection, 'brickId').min(-1).step(1).name('Brick ID (-1 auto)').onFinishChange(freezeSelection),
  );
  shots.add({ freezeSelection }, 'freezeSelection').name('Freeze shot');
  const files = gui.addFolder('Preset JSON');
  const nameWidget = files.add(selection, 'name').name('Name');
  files.add({ downloadPreset }, 'downloadPreset').name('Save preset');
  files.add({ uploadPreset }, 'uploadPreset').name('Load preset');
  gui.add({ reset }, 'reset').name('Reset and resume');

  applyPreset(getPreset());
  const controller = { getPreset, setPreset, setShot, reset };
  window.frostlineLookdev = controller;
  return controller;
}
