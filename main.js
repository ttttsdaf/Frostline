import { buildShelter } from './cut-stone.js';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadV2Assets } from './v2-assets.js';
import { createV2Shelter } from './v2-shelter.js';
import { createV2Terrain, prepareTerrain, polarWindGLSL } from './v2-terrain.js';
import { createIntroEffects, introDuration, sampleIntro } from './intro.js';
import { createViewControls } from './view-controls.js';
import { createAnnotations } from './annotations.js';
import { createSoundscape } from './soundscape.js';
import { createFrostTransition } from './frost-transition.js';
import { journeyStops, sampleJourney, createHomecoming } from './scene-journey.js';
import { createPassage } from './passage.js';
import { makeRoute } from './route.js';
import { createLookdev } from './lookdev.js';
import { createSoundLabelVisual, decodeHudCopy, scrambleHudCopy } from './hud-copy.js';
import './style.css';
import './route.css';

const stage = document.querySelector('#stage');
const viewport = document.querySelector('#viewport');
const status = document.querySelector('#status');
const progress = document.querySelector('#progress');
const replay = document.querySelector('#replay');
const soundToggle = document.querySelector('#sound');
const soundLabel = document.querySelector('#sound-label');
const approach = document.querySelector('#approach');
const inspector = document.querySelector('#inspector');
const scrub = document.querySelector('#scrub');
const scrubValue = document.querySelector('#scrub-value');
const travelSlider = document.querySelector('#travel');
const travelValue = document.querySelector('#travel-value');
const caption = document.querySelector('#shelter-caption');
const masthead = document.querySelector('.masthead');
const viewHelp = document.querySelector('.view-help');
const vignetteEl = document.querySelector('.vignette');
const desktopHud = matchMedia('screen');
const heading = caption.querySelector('h1');
const description = caption.querySelector('p');
const hudCopy = [heading, description].map(node => [node, node.textContent.trim()]);
const chamberCaption = document.querySelector('#chamber-caption');
const frostCover = document.querySelector('#frost-cover');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const forcedColors = matchMedia('(forced-colors: active)');
const query = new URLSearchParams(location.search);
const inspect = query.has('inspect');
const hoverLightOption = query.get('hoverLight');
const hoverLightMode = hoverLightOption === 'model' ? 'model' : 'legacy';
const hoverLightLock = (hoverLightOption === 'legacy' || hoverLightOption === 'model') &&
  query.get('hoverLightLock') === '1';
const legacyLanding = query.get('landing') === 'legacy';
const bakedBrickEnabled = query.get('bakedBrick') === '1';
const bakedBrickIdRaw = query.get('bakedBrickId');
const bakedBrickId = bakedBrickIdRaw === 'all' ? 'all' : (bakedBrickIdRaw !== null ? Number(bakedBrickIdRaw) : 16);
const startupLoafs = [];
const startupMeasures = {};
if (typeof PerformanceObserver === 'function') {
  try {
    const loafObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (startupLoafs.length >= 256) startupLoafs.shift();
        startupLoafs.push({
          startTime: Number(entry.startTime.toFixed(2)),
          duration: Number(entry.duration.toFixed(2)),
          blockingDuration: Number((entry.blockingDuration ?? 0).toFixed(2)),
          scripts: (entry.scripts || []).slice(0, 6).map((s) => ({
            sourceURL: s.sourceURL || '',
            invoker: s.invoker || '',
            compileMs: Number(Math.max(0, (s.executionStart ?? s.startTime) - s.startTime).toFixed(2)),
            execMs: Number(Math.max(0, (s.startTime + s.duration) - (s.executionStart ?? s.startTime)).toFixed(2)),
            duration: Number(s.duration.toFixed(2)),
          })),
        });
      }
    });
    loafObs.observe({ type: 'long-animation-frame', buffered: true });
  } catch {
    // Ignore on browsers without LoAF API
  }
}
function markStage(name) {
  if (typeof performance !== 'undefined' && performance.mark) performance.mark(`frostline:${name}`);
}
function measureStage(name, startMark, endMark) {
  if (typeof performance === 'undefined' || !performance.measure) return;
  try {
    const m = performance.measure(`frostline:${name}`, `frostline:${startMark}`, `frostline:${endMark}`);
    startupMeasures[name] = Number(m.duration.toFixed(2));
  } catch {
    // Ignore missing marks
  }
}
const smooth = THREE.MathUtils.smoothstep;
const noPointer = { active: false };
const stillPose = { distance: 0, inspection: 0, yaw: 0, pitch: 0, hoverYaw: 0, hoverPitch: 0 };

import {skyOn,skyGLSL} from './winter.js';
import visibilityData from './assets/visibility.bin?url&inline';
function applyValleyLight(scene){
  // Two bytes per vertex. Assets are bound in the Draco decoder's native order.
  const bytes=Uint8Array.from(atob(visibilityData.split(',')[1]),ch=>ch.charCodeAt(0));
  scene.traverse(({geometry:g})=>{
    if(!g)return;
    if(g.attributes.position.count*2!==bytes.length)throw new Error('Terrain has changed. Regenerate visibility with node horizon.mjs');
    g.setAttribute('skyAccess',new THREE.BufferAttribute(bytes,2,true));
  });
}

function makeSky() {
  const uniforms = {
    uDaybreak: { value: 0 },
    uOpeningSky: { value: new THREE.Color('#9ea5b3') },
    uZenith: { value: new THREE.Color('#7c86a2') },
    uHorizon: { value: new THREE.Color('#a0abc4') },
    uVeil: { value: new THREE.Color('#e0e5f4').multiplyScalar(1.30) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uDaybreak;
      uniform vec3 uOpeningSky;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uVeil;
      varying vec3 vDirection;
      ${skyGLSL}
      void main() {
        vec3 ray = normalize(vDirection);
        float height = smoothstep(-0.04, 0.36, ray.y);
        ${skyOn?'vec3 overcast = winterSky(ray);':`
        vec3 overcast = mix(uHorizon, uZenith, pow(height, 0.78));
        float veil = pow(max(dot(ray, normalize(vec3(0.58, 0.22, -0.78))), 0.0), 2.6);
        overcast = mix(overcast, uVeil, veil * 0.78);`}
        vec3 initial = mix(uOpeningSky * 0.34, uOpeningSky * 1.04, 1.0 - height);
        gl_FragColor = vec4(mix(initial, overcast, uDaybreak), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(270, 40, 24), material);
  // Opaque surfaces populate the depth buffer before the distant sky.
  mesh.renderOrder = 100;
  return { mesh, daybreak: uniforms.uDaybreak, horizon: uniforms.uHorizon, zenith: uniforms.uZenith };
}

function makeSnow(pixelRatio, count) {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  let seed = 83891;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = random() * 66 - 33;
    positions[i * 3 + 1] = .25 + random() * 12;
    positions[i * 3 + 2] = random() * 54 - 32;
    seeds[i] = random();
  }
  const uniforms = {
    uPixelRatio: pixelRatio,
    uTime: { value: 0 },
    uVisibility: { value: 0 },
  };
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      ${polarWindGLSL}
      attribute float aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vOpacity;
      void main() {
        vec3 p = position;
        float travel = windTravel(uTime) * (.92 + aSeed * .62);
        float eddy = sin(uTime * .62 + aSeed * 21.3);
        vec2 extent = vec2(66.0, 54.0);
        vec2 lane = mod(p.xz + vec2(33.0, 32.0) + windAlong * travel + streamAcross * eddy * .36, extent);
        p.xz = lane - vec2(33.0, 32.0);
        float fall = fract((p.y - uTime * (.26 + .20 * aSeed)) / 12.0);
        p.y = .65 + 12.0 * fall;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        float depth = -view.z;
        float nearBokeh = 1.0 - smoothstep(2.5, 8.5, depth);
        gl_PointSize = uPixelRatio * clamp((22.0 + aSeed * 24.0) / max(depth, .4), 1.1, 5.4 + 3.2 * nearBokeh);
        float wrapFade = clamp(min(fall, 1.0 - fall) * 16.0, 0.0, 1.0);
        vec2 border = min(lane, extent - lane);
        vOpacity = (.28 + aSeed * .34) * wrapFade * smoothstep(0.0, 1.6, min(border.x, border.y)) * smoothstep(.65, 3.2, depth)
                 * (1.0 - smoothstep(18.0, 54.0, depth));
      }`,
    fragmentShader: /* glsl */ `
      uniform float uVisibility;
      varying float vOpacity;
      void main() {
        vec2 q = (gl_PointCoord - .5) * vec2(1.0, 1.2);
        float feather = 1.0 - smoothstep(.012, .24, dot(q, q));
        gl_FragColor = vec4(.88, .93, 1.0, vOpacity * feather * uVisibility);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Points(geometry, material);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  return { mesh, time: uniforms.uTime, visibility: uniforms.uVisibility };
}

const route = makeRoute(stage);
function showJournal(message) {
  viewport.replaceChildren();
  viewport.inert=true;
  inspector.hidden=true;
  status.textContent=message;
  delete stage.dataset.reconnecting;
  stage.dataset.state='unavailable';
  stage.dataset.signal='true';
  stage.dataset.hoverEnabled='false';
  stage.dataset.chamber='false';
  soundToggle.disabled=replay.disabled=approach.disabled=true;
  route.journal();
}
async function startScene() {
  let renderer;
  let v2Assets;
  let v2Terrain;
  let character;
  let chamber;
  let frostTransition;
  let reflection;
  const listeners = new AbortController();
  const { signal } = listeners;
  const sound = createSoundscape();
  let viewControls, resetViewport;
  let recovery, resume, recoveryTimer;

  function disposeScene() {
    listeners.abort();
    clearTimeout(recoveryTimer);
    resume?.();
    delete window.__frostlineLookdev;
    sound.dispose();
    frostTransition?.dispose();
    v2Terrain?.dispose();
    character?.dispose();
    chamber?.dispose();
    reflection?.dispose();
    if (v2Assets?.textures) {
      for (const tex of Object.values(v2Assets.textures)) tex?.dispose();
    }
    renderer?.dispose();
  }

  // A loss may occur before either the controls or the canvas are mounted.
  // Park the startup continuations as well as the visible animation loop.
  function suspend() {
    if (recovery || signal.aborted) return;
    recovery = new Promise(resolve => { resume = resolve; });
    viewControls?.cancelGesture();
    stage.dataset.reconnecting = 'true';
    status.textContent = 'Restoring the ice field…';
    recoveryTimer = setTimeout(() => {
      if (!recovery || signal.aborted) return;
      renderer.setAnimationLoop(null);
      showJournal('The 3D view stopped responding. You can still read the field notes.');
      disposeScene();
    }, 4800);
  }

  async function awaitContext() {
    // isContextLost can turn true before the DOM event is dispatched.
    if (!signal.aborted && renderer.getContext().isContextLost()) suspend();
    while (recovery && !signal.aborted) await recovery;
    signal.throwIfAborted();
  }

  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (error) {
    error.frostlineKind = 'webgl';
    throw error;
  }
  try {
    renderer.domElement.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      suspend();
    }, { signal });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      if (!recovery) return;
      clearTimeout(recoveryTimer);
      delete stage.dataset.reconnecting;
      status.textContent = resetViewport ? 'Scene restored' : 'Preparing scene';
      recovery = null;
      resume();
      resume = null;
      resetViewport?.();
    }, { signal });
    renderer.toneMapping = query.has('aces') ? THREE.ACESFilmicToneMapping : THREE.AgXToneMapping;
    renderer.toneMappingExposure = query.has('bright') ? 1.28 : 1.03;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const pixelRatio = { value: Math.min(devicePixelRatio, 1.5) };
    renderer.domElement.setAttribute('aria-hidden', 'true');
    const annotations = createAnnotations(viewport);
    markStage('assets_start');
    v2Assets = await loadV2Assets(renderer, {
      bakedBrickKtx2: bakedBrickEnabled,
    });
    await awaitContext();
    markStage('assets_end');
    measureStage('assets_load', 'assets_start', 'assets_end');

    markStage('scene_build_start');
    const scene = new THREE.Scene();
    const chamberScene = new THREE.Scene();
    const openingFog = new THREE.Color('#27313e');
    const horizonFog = new THREE.Color('#a0abc4');
    const chamberFog = new THREE.Color('#a6b0bf');
    const chamberBackground = new THREE.Color('#9ea8b7');
    scene.fog = new THREE.FogExp2(openingFog, .028);
    chamberScene.fog = new THREE.FogExp2(chamberFog, .016);
    chamberScene.background = chamberBackground;
    const camera = new THREE.PerspectiveCamera(33, 1, .15, 380);
    const chamberCamera = new THREE.PerspectiveCamera(43, 1, .12, 195);
    const sky = makeSky();
    const landscapeReveal = { value: 0 };
    const snowFrontLead = { value: 0 };
    const yieldFrame = async () => {
      await new Promise(requestAnimationFrame);
      await awaitContext();
    };
    markStage('intro_build_start');
    prepareTerrain(v2Assets.terrainGltf);
    applyValleyLight(v2Assets.terrainGltf.scene);
    await buildShelter(v2Assets.iglooGltf.scene, yieldFrame);
    await yieldFrame();
    const intro = createIntroEffects(landscapeReveal, v2Assets.terrainGltf, v2Assets.iglooGltf, snowFrontLead);
    markStage('intro_build_end');
    measureStage('intro_build', 'intro_build_start', 'intro_build_end');
    await yieldFrame();
    markStage('shelter_build_start');
    character = createV2Shelter(v2Assets.iglooGltf, v2Assets.textures, pixelRatio, intro.pulse, intro.wireLight, {
      bakedBrickPack: v2Assets.bakedBrickPack,
      bakedBrickId, petals:true, strata:true,
    });
    markStage('shelter_build_end');
    measureStage('shelter_build', 'shelter_build_start', 'shelter_build_end');
    markStage('terrain_build_start');
    v2Terrain = createV2Terrain(v2Assets.terrainGltf, v2Assets.textures, landscapeReveal, snowFrontLead, character.hoverUniforms, {
      horizon: sky.horizon,
      zenith: sky.zenith,
    });
    markStage('terrain_build_end');
    measureStage('terrain_build', 'terrain_build_start', 'terrain_build_end');
    const snow = makeSnow(pixelRatio, 1300);
    const terrainFrame = { time: 0, daybreakValue: 0, mistVisibility: 0, frost: 0, pixelRatio: 1 };
    const halfFloatTargets = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    chamber = createPassage(v2Assets.textures,halfFloatTargets,halfFloatTargets ? renderer : null);
    const ambient = new THREE.HemisphereLight('#d6e0f0', '#303a4c', 0.42);
    const key = new THREE.DirectionalLight('#f8fbff', 2.68);
    key.position.set(.86, .34, -.48);
    const skyFill = new THREE.DirectionalLight('#7688a6', 0.18);
    skyFill.position.set(-10.0, 4.2, 11.0);
    scene.add(sky.mesh, v2Terrain.group, character.group, intro.group, snow.mesh, ambient, key, skyFill);
    const chamberAmbient = new THREE.HemisphereLight('#e4eef8', '#8c99ab', .92);
    const chamberKey = new THREE.DirectionalLight('#f8fbff', 2.4);
    chamberKey.position.set(9, 10, -8);
    const chamberFill = new THREE.DirectionalLight('#d8e4f4', .62);
    chamberFill.position.set(-5, 6, 13);
    chamberScene.add(chamber.group, chamberAmbient, chamberKey, chamberFill);
    markStage('scene_build_end');
    measureStage('scene_build', 'scene_build_start', 'scene_build_end');
    await yieldFrame();

    markStage('pmrem_start');
    const photograph = v2Assets.environment;
    frostTransition = createFrostTransition(renderer, scene, camera, chamberScene, chamberCamera, halfFloatTargets);
    if (halfFloatTargets) {
      if (photograph) {
        renderer.initTexture(photograph);
        reflection = { texture: photograph, dispose: () => photograph.dispose() };
      } else {
        const room = new RoomEnvironment();
        const pmrem = new THREE.PMREMGenerator(renderer);
        reflection = pmrem.fromScene(room, .11);
        room.dispose();
        pmrem.dispose();
      }
      scene.environment = chamberScene.environment = reflection.texture;
    }
    scene.environmentRotation.y = chamberScene.environmentRotation.y = .74;
    const reflectionIntensity = reflection ? 0.22 : 0;
    scene.environmentIntensity = reflectionIntensity;
    chamberScene.environmentIntensity = .46;
    if (!reflection) photograph?.dispose();
    markStage('pmrem_end');
    measureStage('pmrem_env', 'pmrem_start', 'pmrem_end');

  const desktopTrack = legacyLanding ? [
    new THREE.Vector3(-1.23, 20.83, 19.95),
    new THREE.Vector3(.18, 16.90, 18.25),
    new THREE.Vector3(-3.62, 3.14, 19.05),
    new THREE.Vector3(-6.35, 4.75, 31.20),
  ] : [
    new THREE.Vector3(-6.10, 24.90, 22.80),
    new THREE.Vector3(-6.40, 26.4, 18.80),
    new THREE.Vector3(-4.25, 3.62, 18.96),
    new THREE.Vector3(-6.13, 5.42, 29.50),
  ];
  const narrowTrack = [
    new THREE.Vector3(-1.8, 15.2, 16.5),
    new THREE.Vector3(4.2, 12.0, 14.0),
    new THREE.Vector3(-3.60, 3.80, 22.80),
    new THREE.Vector3(-5.80, 5.20, 33.00),
  ];
  const cameraNear = new THREE.Vector3(-1.88, 2.70, 11.50);
  const aimStart = new THREE.Vector3();
  const aimRest = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  // Pick once, before locking the gesture. Gaps and lifted stones both
  // belong to the shelter. A swipe in the landscape can still orbit it.
  const finger = new THREE.Raycaster();
  const stones = [];
  character.group.traverse(o=>{ if(o.isMesh && o.name.startsWith('brick_')) stones.push(o); });
  viewControls = createViewControls(stage, viewport, approach, reducedMotion, journeyStops.approach, {
    route, onChamberClick: e => route.click(e,chamber,chamberCamera),
    touchesShelter(p) {
      finger.setFromCamera(p,camera);
      character.group.updateWorldMatrix(true,true);
      if(finger.intersectObjects(stones,false).length) return true;
      return finger.intersectObjects(character.rayTargets,false).length>0;
    },
  });
  route.bind(viewControls);

  let introTime = 0;
  let motionTime = 0;
  let lastFrame = 0;
  let manual = false;
  let narrow = false;
  let viewWidth = 1;
  let viewHeight = 1;
  let lastDistance = 0;
  const homecoming=createHomecoming();
  const returnFlight=query.get('arrival')!=='off';
  const arrival=homecoming.clear();
  let motionFrost = 0;
  let inspectedTravel = null;
  let reducedDistance = 0;
  let reducedFade = 0;
  let currentShot = null;
  let shotResult;
  let lookdev;
  const audioAvailable = Boolean(window.AudioContext || window.webkitAudioContext);
  let audioEnabled = false;
  let audioPending = false;
  let lastLetterStep = -1;
  const soundVisual = createSoundLabelVisual(soundToggle, soundLabel);
  function canDecodeSound() {
    return desktopHud.matches && !reducedMotion.matches && !forcedColors.matches && audioAvailable;
  }
  function desktopSoundVisible() {
    return desktopHud.matches && ['sound', 'settled'].includes(stage.dataset.hud);
  }
  function updateSoundControl() {
    const disabled = audioPending || !audioAvailable || stage.dataset.state === 'unavailable' ||
      (stage.dataset.state !== 'ready' && !desktopSoundVisible());
    if (soundToggle.disabled !== disabled) soundToggle.disabled = disabled;
  }
  function updateIntroHud(seconds, time) {
    const phase = seconds < 5.24 ? 'hidden' : seconds < 5.78 ? 'copy' :
      seconds < 6.00 ? 'brand' : seconds < introDuration ? 'sound' : 'settled';
    if (stage.dataset.hud !== phase) stage.dataset.hud = phase;
    soundVisual.update(seconds, time, canDecodeSound());
    // The text nodes keep the complete, stable accessible names during decoding.
    const step = desktopHud.matches && !reducedMotion.matches && !forcedColors.matches && seconds >= 5.14 && seconds < 6.45
      ? Math.floor((seconds - 5.14) * 24) : -1;
    if (step === lastLetterStep) return;
    lastLetterStep = step;
    for (const [node, copy] of hudCopy) {
      if (step < 0) {
        delete node.dataset.preview;
        continue;
      }
      const resolved = Math.floor(copy.length * Math.max(0, (step - 7) / 22));
      node.dataset.preview = scrambleHudCopy(copy, step, resolved);
    }
  }
  if (!audioAvailable) soundLabel.textContent = 'Sound unavailable';

  function positionCamera(opening, pose, travel, reduced, sceneTime = 0) {
    const { fraction, landing, parallax } = opening;
    const sweep = smooth(fraction, .075, .59);
    const advance = travel.advance;
    const [cameraStart, cameraAssembly, cameraRest, cameraPullback] = narrow ? narrowTrack : desktopTrack;
    if (narrow || legacyLanding) {
      camera.position.copy(cameraStart).lerp(cameraAssembly, sweep).lerp(cameraRest, landing)
        .lerp(cameraPullback, travel.pullback).lerp(cameraNear, advance);
      const assemblyArc = sweep * (1 - smooth(landing, .12, .58));
      camera.position.x += assemblyArc * (narrow ? 1.12 : .62);
      camera.position.y += assemblyArc * .30;
    } else {
      // Unidirectional rightward landing arc (Tx > 0, wy > 0 across +0.5..4.0 s) into frozen cameraRest.
      const landVert = 1 - (1 - landing) ** 1.15;
      const landLat = 1 - (1 - landing) ** .78;
      camera.position.copy(cameraStart).lerp(cameraAssembly, sweep);
      camera.position.set(
        THREE.MathUtils.lerp(camera.position.x, cameraRest.x, landLat),
        THREE.MathUtils.lerp(camera.position.y, cameraRest.y, landVert),
        THREE.MathUtils.lerp(camera.position.z, cameraRest.z, landVert),
      );
      camera.position.lerp(cameraPullback, travel.pullback).lerp(cameraNear, advance);
    }
    camera.position.y -= travel.descend * 1.1;
    if (narrow) {
      camera.position.x *= .96 + .08 * (1 - landing);
      camera.position.z *= .92 + .10 * (1 - landing) + .08 * advance;
      aimStart.set(.10, 1.35, .05);
      aimRest.set(.32, 1.68 - .10 * advance, -.10 + .45 * advance);
    } else {
      aimStart.set(legacyLanding ? 0 : .68, legacyLanding ? 2.05 : -.20, -.25);
      aimRest.set(.54 - .012 * advance, 1.651 + .14 * advance, -.35 + .30 * advance);
    }
    aim.copy(aimStart).lerp(aimRest, landing);
    aim.y -= .54 * travel.descend;
    const idleDriftMix = (!reduced && !currentShot && !hoverLightLock && deterministicTime === null)
      ? parallax * (1 - smooth(pose.distance, .42, .88) + smooth(pose.distance,4.53,4.95)) : 0;
    if(!reduced && arrival.height>0){
      const lift=arrival.height;
      // Raise the eye with the subject. Looking up from ground level
      // would slide the distant peaks down to the foot of the frame.
      const rise=lift*(narrow?10.6:8.46);
      aim.y+=rise;
      camera.position.y+=rise*.94;
      camera.position.z-=.89*lift;
    }else if(!returnFlight && !reduced && pose.distance>4.35){
      const lift=1-smooth(pose.distance,4.60,4.95);
      aim.y+=1.62*lift;
      camera.position.y+=.8*lift;
    }
    const driftYaw = idleDriftMix * (.013 * Math.sin(sceneTime * .47) + .006 * Math.cos(sceneTime * .83));
    const driftPitch = idleDriftMix * (.005 * Math.sin(sceneTime * .39 + 1.1));
    // Sweep behind the left shoulder before rising through the ice.
    const arc=pose.retreat&&!reduced ? smooth(4.95-pose.distance,0,.32) : 0;
    const damping=pose.retreat ? 1-smooth(arc,.52,1) : 1-smooth(pose.distance,4.30,4.92);
    const yaw = (pose.yaw + pose.hoverYaw * parallax)*damping + driftYaw + .034*landing*(1.-advance) - arc*.55;
    const pitch = (pose.pitch + pose.hoverPitch * parallax)*damping + driftPitch;
    camera.position.applyAxisAngle(up, yaw);
    aim.applyAxisAngle(up, yaw);
    camera.position.y = Math.max(1.55, camera.position.y + pitch * (7.2 - 2.4 * advance));
    aim.y += pitch * .50;
    if (!narrow && !reduced && fraction < .77) {
      const setback = .55 * (1 - smooth(fraction, .67, .77));
      camera.position.lerp(aim, -setback / camera.position.distanceTo(aim));
    }
    const fov = narrow ? 49 + 6 * (1 - landing) : 33.0 - 2.5 * (1 - landing);
    const narrowCompensation = Math.max(0, .46 - camera.aspect) * 64;
    const targetFov = fov + narrowCompensation + travel.pullback * .78 - advance * .9;
    if (Math.abs(camera.fov - targetFov) > .0001) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(aim);
    camera.updateMatrixWorld();

  }

  function resize() {
    viewWidth = viewport.clientWidth;
    viewHeight = viewport.clientHeight;
    narrow = viewWidth / Math.max(1, viewHeight) < 1.04;
    pixelRatio.value = Math.min(devicePixelRatio,query.has('css7') ? 1.15 : narrow ? 1.25 : 1.5);
    renderer.setPixelRatio(pixelRatio.value);
    renderer.setSize(viewWidth, viewHeight, false);
    frostTransition.resize(viewWidth, viewHeight, pixelRatio.value);
    // Keep the 2D type sharp even when the 3D scene renders at a lower resolution.
    annotations.resize(viewWidth, viewHeight, Math.min(devicePixelRatio, 2));
    camera.aspect = viewWidth / Math.max(1, viewHeight);
    camera.updateProjectionMatrix();
    chamberCamera.aspect = camera.aspect;
    chamberCamera.updateProjectionMatrix();
  }

  function setState(state) {
    if (stage.dataset.state === state) return;
    stage.dataset.state = state;
    replay.disabled = state !== 'ready';
    approach.disabled = state !== 'ready';
    travelSlider.disabled = state !== 'ready';
    updateSoundControl();
    viewport.tabIndex = state === 'ready' ? 0 : -1;
  }

  function updateLabels(fraction, elapsed) {
    progress.value = elapsed;
    const label = fraction < .12 ? 'Opening scan'
      : fraction < .421 ? 'Tracing the shelter'
        : fraction < .61 ? 'Assembling the ice' : 'Revealing the valley';
    if (status.textContent !== label) status.textContent = label;
    stage.dataset.opening = fraction.toFixed(3);
    if (inspect) {
      scrub.value = elapsed.toFixed(3);
      scrubValue.value = `${(elapsed * introDuration).toFixed(2)} s`;
    }
  }

  function updateWorld(opening, travel, frost, sceneTime, reduced) {
    const { fraction, shelterFraction, masonryFraction } = opening;
    const reveal = smooth(fraction, .405, .94);
    const lightRise = smooth(fraction, .295, .76);
    const terrainFraction = fraction - .104 * (1 - smooth(fraction, .66, .92));
    landscapeReveal.value = .22 * smooth(terrainFraction, .468, .72) + .78 * smooth(terrainFraction, .606, .952);
    // The lit snow reaches the foot of the shelter before its surface grain resolves.
    const snowRadius = THREE.MathUtils.lerp(-3, 170, landscapeReveal.value);
    // The front lingers at the foot and then gathers speed across open snow.
    const outward = THREE.MathUtils.clamp((fraction - .57) / .10, 0, 1.4);
    const lightRadius = 3.80 + 14 * (fraction - .55) + 11 * outward ** 3;
    const leadLimit = THREE.MathUtils.lerp(7.6, 6.5, smooth(fraction, .58, .64))
      * smooth(fraction, .48, .565) * (1 - smooth(fraction, .66, .76));
    snowFrontLead.value = THREE.MathUtils.clamp(lightRadius - snowRadius, 0, leadLimit);
    intro.update(fraction, sceneTime);
    // A colourless depth shell masks the wireframe. Fill the background BEFORE it.
    sky.mesh.renderOrder = fraction < .64 ? -10 : 100;
    sky.daybreak.value = smooth(fraction, .61, .94);
    v2Terrain.group.visible = landscapeReveal.value > 0 || snowFrontLead.value > 0;
    const outdoorWind = 1 - smooth(travel.handoff, 0, .80);
    terrainFrame.time = sceneTime;
    terrainFrame.daybreakValue = sky.daybreak.value;
    terrainFrame.mistVisibility = smooth(fraction, .58, .96) * outdoorWind;
    terrainFrame.frost = frost;
    terrainFrame.pixelRatio = pixelRatio.value;
    v2Terrain.update(terrainFrame);
    scene.fog.density = THREE.MathUtils.lerp(.028, .009, smooth(fraction, .34, .84)) + frost * .0022;
    scene.fog.color.copy(openingFog).lerp(horizonFog, reveal);
    if (character.hoverUniforms?.uSeamBoost) {
      character.hoverUniforms.uSeamBoost.value = 1.88 + frost * 1.45;
    }
    ambient.intensity = THREE.MathUtils.lerp(.14, .46, lightRise);
    key.intensity = THREE.MathUtils.lerp(.08, 2.40, lightRise);
    skyFill.intensity = THREE.MathUtils.lerp(.02, .24, lightRise);
    scene.environmentIntensity = THREE.MathUtils.lerp(.02, reflectionIntensity, lightRise);
    snow.time.value = sceneTime;
    snow.visibility.value = smooth(fraction, .49, .89) * outdoorWind;
    snow.mesh.visible = snow.visibility.value > .001;
    character.update(shelterFraction, sceneTime, masonryFraction);
  }

  async function prepareRoutes() {
    const reduced = reducedMotion.matches;
    function visit(seconds, distance) {
      const opening = sampleIntro(seconds);
      const travel = sampleJourney(distance, reduced);
      positionCamera(opening, stillPose, travel, reduced);
      updateWorld(opening, travel, travel.frost, 0, reduced);
    }

    // Warm both scenes in parallel and compile the mixed half-float route cleanly to minimize cold-start delay.
    visit(introDuration, reduced ? 1 : .83);
    chamber.frame(1,0,0,noPointer,reduced,chamberCamera,stillPose,false,0);
    await Promise.all([
      annotations.prepare(),
      renderer.compileAsync(chamberScene, chamberCamera),
      !halfFloatTargets ? renderer.compileAsync(scene, camera) : frostTransition.prepare(),
    ]);
    await awaitContext();
    // Actually draw the screen variant once. Transmission and offscreen
    // rendering otherwise leave a shader variant for the first crossing.
    renderer.render(chamberScene, chamberCamera);
    await yieldFrame();
    // Prepare the transparent screen variants, point buffers and the
    // half-float sculpture used during the return before exposing the canvas.
    if(!query.has('coldGallery')){
      for(const stop of [2.53,4.25]){
        chamber.frame(stop,0,0,noPointer,reduced,chamberCamera,stillPose,false,0);
        renderer.render(chamberScene,chamberCamera);
        frostTransition.warmChamber();
        await yieldFrame();
      }
      chamber.frame(1,0,0,noPointer,reduced,chamberCamera,stillPose,false,0);
    }

    visit(reduced ? introDuration : 0, 0);

    if (!halfFloatTargets) renderer.render(scene, camera);
  }

  function displayedDistance(distance, delta, reduced) {
    if (!reduced || currentShot) {
      reducedDistance = distance;
      reducedFade = 0;
      return distance;
    }
    const boundary = journeyStops.outdoorEnd;
    const switching = (reducedDistance >= boundary) !== (distance >= boundary);
    reducedFade = THREE.MathUtils.clamp(reducedFade + (switching ? 1 : -1) * delta / .12, 0, 1);
    if (!switching || reducedFade >= 1) reducedDistance = distance;
    return reducedDistance;
  }

  let deterministicTime = null;

  function renderFrame(time, fixedDelta = null) {
    const step = time - lastFrame;
    const delta = fixedDelta !== null ? fixedDelta : (lastFrame && step >= 0 && !document.hidden ? Math.min(step / 1000, .15) : 0);
    lastFrame = time;
    const reduced = reducedMotion.matches;
    if (!manual && !currentShot) introTime = reduced ? introDuration : Math.min(introDuration, introTime + delta);
    if (!reduced && !currentShot && deterministicTime === null) motionTime += delta;
    const lockedShot = (hoverLightLock || deterministicTime !== null) && introTime >= introDuration;
    const sceneTime = deterministicTime !== null ? deterministicTime : (currentShot || lockedShot ? 8.4 : motionTime);

    const elapsed = currentShot ? introDuration : introTime;
    const opening = sampleIntro(elapsed);
    const { fraction, settled: complete } = opening;
    setState(complete ? 'ready' : 'intro');
    updateIntroHud(elapsed, time);
    if (!complete) updateSoundControl();
    if (!complete || progress.value !== 1) updateLabels(fraction, elapsed / introDuration);
    if (stage.dataset.hoverEnabled !== String(opening.hoverEnabled)) stage.dataset.hoverEnabled = String(opening.hoverEnabled);
    const signal = fraction < .175 ? 'true' : 'false';
    if (stage.dataset.signal !== signal) stage.dataset.signal = signal;
    const titles = String(opening.titlesVisible);
    if (stage.dataset.titles !== titles) stage.dataset.titles = titles;

    const closeShot = currentShot?.view === 'close';
    const inputPose = currentShot ? { ...stillPose, distance: closeShot ? journeyStops.approach : 0, inspection: Number(closeShot) }
      : lockedShot ? stillPose : viewControls.sample(delta);
    const distance = displayedDistance(inputPose.distance, delta, reduced);
    const pose = distance === inputPose.distance ? inputPose : { ...inputPose, distance };
    if (inspectedTravel !== null && Math.abs(inputPose.distance - inspectedTravel) > .0001) inspectedTravel = null;
    homecoming.sample(pose.distance,delta,!returnFlight||reduced||!complete||!!currentShot,pose.retreat||pose.roof);
    const loop = pose.distance > 4.35 || (arrival.phase>0 && arrival.cross<1);
    const depart=loop && arrival.phase>0 ? 4.35+.60*arrival.phase : pose.distance;
    route.update(depart, complete);
    // The first specimen travels at the scroll position, independent of
    // the retreating lens and the swept optical boundary.
    const travel = sampleJourney(loop ? 0 : depart, reduced, pose.inspection);
    if(!loop && !reduced)travel.frost *= smooth(depart,.50,.641);
    if(loop){
      const h=returnFlight&&!reduced ? 1-arrival.cross : 1-smooth(pose.distance,4.35,4.94);
      travel.handoff = reduced ? Number(h>.5) : h;
      travel.chamberActive = h>.5;
      travel.chamberReveal = h;
      travel.shelterHover = (pose.retreat || pose.roof) && h<.001 && arrival.flight<.05;
      travel.frost = reduced ? 0 : Math.sin(Math.PI*h)*.48;
      travel.sweep = 1-h;
      travel.mask = Math.sin(Math.PI*h);
    }
    if(travel.handoff>0 || travel.chamberActive){
      chamber.frame(depart,sceneTime,delta,viewControls.pointer,reduced,chamberCamera,pose,route.locked,route.index);
      route.track(chamber,chamberCamera,sceneTime);
    }
    const travelled=Math.abs(pose.distance-lastDistance);
    const speed = Math.min(travelled,route.end-travelled) / Math.max(delta, .012);
    lastDistance = pose.distance;
    const gustTarget = Math.min(1, speed * 1.9);
    motionFrost = THREE.MathUtils.lerp(motionFrost, gustTarget, 1 - Math.exp(-delta * (gustTarget > motionFrost ? 15 : 5.4)));
    const frost = travel.frost * (.82 + .18 * motionFrost);
    const valley=(pose.retreat || pose.roof) && !travel.chamberActive;
    const atShelter = String(pose.inspection > .55 || (!valley && depart >= journeyStops.frostStart) || arrival.height>.13);
    const showChamberCaption = !valley && depart >= journeyStops.chamberLabel;
    const arriving=String(arrival.height>.13);
    if(stage.dataset.arriving!==arriving)stage.dataset.arriving=arriving;
    if (stage.dataset.atShelter !== atShelter) stage.dataset.atShelter = atShelter;
    if (stage.dataset.chamber !== String(showChamberCaption)) {
      stage.dataset.chamber = String(showChamberCaption);
      chamberCaption.hidden = true;
      viewport.setAttribute('aria-label', showChamberCaption ? 'Ice specimens, rings and snow sculptures' : 'Ice shelter view');
    }
    const copyVisible = desktopHud.matches ? stage.dataset.hud !== 'hidden' : opening.titlesVisible;
    const hideShelterCaption = String(!copyVisible || atShelter === 'true');
    if (caption.getAttribute('aria-hidden') !== hideShelterCaption) caption.setAttribute('aria-hidden', hideShelterCaption);
    const setStyle = (el, prop, val) => {
      if (el && el.style[prop] !== val) el.style[prop] = val;
    };
    const scrollDissolve = reduced ? 0 : Math.max(smooth(arrival.height,.015,.19),smooth(valley ? 0 : depart, .12, .52) * (1 - pose.inspection));
    const radialHudCa = reduced ? 0 : smooth(frost, .06, .62) * (1 - pose.inspection);
    // Keep the prismatic separation in the glyphs. A varying CSS blur
    // across the HUD can stall the desktop compositor on the first scroll.
    const dissolve = Math.max(scrollDissolve, radialHudCa*.88);
    setStyle(caption, 'opacity', dissolve>.01 ? (1-dissolve).toFixed(3) : '');
    const shift = Math.round(radialHudCa*10)*.5;
    const ca = shift > 0 ? `${shift}px 0 3px rgba(255,95,95,.68), -${shift}px 0 3px rgba(95,215,255,.68)` : '';
    for(const el of [viewHelp, approach, replay]) {
      setStyle(el,'textShadow',ca);
      setStyle(el,'opacity',shift>0 ? (1-.32*radialHudCa).toFixed(2) : '');
    }
    if (vignetteEl) {
      const vigFade = reduced ? 0 : smooth(frost, .04, .34);
      const vigOp = vigFade > .01 ? (1 - vigFade).toFixed(3) : '';
      if (vignetteEl.style.opacity !== vigOp) vignetteEl.style.opacity = vigOp;
    }
    positionCamera(opening, pose, travel, reduced, sceneTime);
    updateWorld(opening, travel, frost, sceneTime, reduced);
    if (inspect) {
      stage.dataset.approach = pose.distance.toFixed(3);
      stage.dataset.orbit = pose.yaw.toFixed(3);
      stage.dataset.cameraHeight = camera.position.y.toFixed(2);
      stage.dataset.cameraRange = camera.position.length().toFixed(2);
      stage.dataset.frost = frost.toFixed(3);
      stage.dataset.frostMask = travel.mask.toFixed(3);
      stage.dataset.scene = travel.chamberActive ? 'chamber' : 'shelter';
      stage.dataset.openingSeconds = elapsed.toFixed(3);
      travelSlider.value = pose.distance.toFixed(3);
      travelValue.value = `${Math.round(pose.distance * 100)}%`;
    }

    const outdoors = !travel.chamberActive;
    character.setHoverLighting(opening.hoverEnabled && outdoors && !currentShot);
    if (currentShot) shotResult = character.inspectBrick(currentShot, camera, viewWidth, viewHeight);
    const allowIdle = complete && ((!manual && !lockedShot) || (deterministicTime !== null && query.has('breathStudy'))) && !currentShot && !document.hidden && hoverLightMode === 'legacy' &&
      ((pose.distance < .72 && pose.inspection < .05 && Math.abs(pose.yaw) < .08 && Math.abs(pose.pitch) < .08)||loop);
    const markers = !currentShot && (outdoors||loop) && opening.hoverEnabled
      ? character.updateHover(camera, travel.shelterHover && arrival.flight<.05 ? viewControls.pointer : noPointer,
        delta, viewWidth, viewHeight, reduced, allowIdle && arrival.flight<.09,
        arrival.flight>0 ? 4.35+.25*arrival.flight : loop && !travel.shelterHover ? depart : 0,arrival.flight)
      : [];
    sound.site?.(pose.distance, route.locked, route.index, viewControls.pointer);
    if (!outdoors && !loop) character.clearHover();
    const annotationLinks = annotations.draw(markers);
    // Shelter labels are culled and reordered for legibility. Anchor notes to the
    // physical interaction instead. Keep the chamber's own marker-driven voice.
    const voice = outdoors ? character.hoverVoice : markers[0];
    sound.update({
      opening: fraction,
      distance: travel.advance,
      lift: voice?.strength ?? 0,
      cluster: voice ? String(voice.id) : '',
      pan: viewControls.pointer.active ? viewControls.pointer.x : 0,
      journeyProgress: pose.distance,
      chamberReveal: travel.chamberReveal,
      hoverEnabled: opening.hoverEnabled,
      suppressCue: Boolean(currentShot) || (manual && !complete) || inspectedTravel !== null,
    });
    if (inspect || hoverLightLock) {
      stage.dataset.hoverLight = hoverLightMode;
      stage.dataset.markedBricks = markers.map(({ id }) => id).join(',');
      stage.dataset.brickLift = (markers[0]?.strength ?? 0).toFixed(3);
      stage.dataset.pickMode = character.pickMode;
      stage.dataset.annotationLinks = String(annotationLinks ?? 0);
      stage.dataset.hoverLightDelta = delta.toFixed(5);
      stage.dataset.hoverLightLevel = character.hoverLightLevel.toFixed(4);
    }
    if (query.has('profile')) {
      if (query.has('noground')) v2Terrain.group.children[0].visible=false;
      if (query.has('nobrick')) character.group.visible=false;
      if (query.has('noair')) for (const m of v2Terrain.group.children.slice(1)) m.visible=false;
    }
    frostTransition.render({
      strength: reduced ? 0 : frost, sweep: travel.sweep, handoff: travel.handoff,
      chamberActive: travel.chamberActive, time: sceneTime, delta, reduced, loop,
      hoverGlow: outdoors ? character.hoverLightLevel : 0,
      contactSun: outdoors ? character.contactSun : 0,
      advance: travel.advance,
      linearRings: chamber.linearRings,
      membrane: query.has('dry') ? 0 : chamber.membrane,
    });
    if (!renderer.domElement.parentNode) viewport.prepend(renderer.domElement);
    const cover = reduced ? smooth(reducedFade, 0, 1)
      : halfFloatTargets ? 0 : Math.max(travel.mask * (.52+.48*motionFrost), frost * .27);
    const opacity = cover.toFixed(3);
    if (frostCover.style.opacity !== opacity) frostCover.style.opacity = opacity;
  }

  function clearTravel() {
    inspectedTravel = null;
    lastDistance = 0;
    homecoming.clear();
    motionFrost = 0;
    viewControls.reset();
    character.clearHover();
  }

  replay.addEventListener('click', () => {
    if (currentShot) lookdev.reset();
    clearTravel();
    deterministicTime = null;
    lastFrame = 0;
    sound.resetOpening();
    soundVisual.reset();
    introTime = 0;
    manual = false;
    setState('intro');
  });
  soundToggle.addEventListener('click', async () => {
    const requestCycle = soundVisual.cycle;
    const previous = audioEnabled;
    const target = !previous;
    audioPending = true;
    soundToggle.disabled = true;
    // Show the requested state immediately. Device startup is still pending.
    soundToggle.setAttribute('aria-busy', 'true');
    soundToggle.setAttribute('aria-pressed', String(target));
    soundLabel.textContent = target ? 'Sound on' : 'Sound off';
    soundVisual.commit(requestCycle, performance.now(), canDecodeSound());
    try {
      if (target && typeof requestAnimationFrame === 'function') {
        // Paint the pending state before a cold device open can block rendering.
        soundLabel.textContent = 'Starting...';
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      }
      const next = await sound.setEnabled(target);
      audioEnabled = next;
      if (next) soundLabel.textContent = 'Sound on';
      if (next !== target) {
        soundToggle.setAttribute('aria-pressed', String(audioEnabled));
        soundLabel.textContent = audioEnabled ? 'Sound on' : 'Sound off';
        soundVisual.commit(requestCycle, performance.now(), canDecodeSound());
      }
    } catch (error) {
      audioEnabled = previous;
      soundToggle.setAttribute('aria-pressed', String(previous));
      soundLabel.textContent = previous ? 'Sound on' : 'Sound off';
      soundVisual.commit(requestCycle, performance.now(), canDecodeSound());
      throw error;
    } finally {
      audioPending = false;
      soundToggle.setAttribute('aria-busy', 'false');
      updateSoundControl();
    }
  });
  scrub.addEventListener('input', () => {
    const elapsed = Number(scrub.value) * introDuration;
    if (currentShot) lookdev.reset();
    clearTravel();
    deterministicTime = null;
    lastFrame = 0;
    manual = true;
    introTime = elapsed;
  });
  travelSlider.addEventListener('input', () => {
    const distance = Number(travelSlider.value);
    if (currentShot) lookdev.reset();
    inspectedTravel = distance;
    viewControls.seek(inspectedTravel);
    lastDistance = inspectedTravel;
    motionFrost = 0;
  });
  window.addEventListener('resize', resize, { signal });
  document.addEventListener('visibilitychange', () => { lastFrame = 0; }, { signal });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) introTime = introDuration;
  }, { signal });

  resetViewport = () => {
    lastFrame = 0;
    resize();
  };
  resize();
  markStage('initial_pose_start');
  const initialReduced = reducedMotion.matches;
  const initialOpening = sampleIntro(initialReduced ? introDuration : 0);
  const initialTravel = sampleJourney(0, initialReduced);
  positionCamera(initialOpening, stillPose, initialTravel, initialReduced);
  updateWorld(initialOpening, initialTravel, 0, 0, initialReduced);
  await yieldFrame();
  // The first visible frame is composited. Avoid compiling an unused
  // second set of the outdoor materials for the default framebuffer.
  if (!halfFloatTargets) renderer.render(scene, camera);
  markStage('initial_pose_end');
  measureStage('initial_pose', 'initial_pose_start', 'initial_pose_end');
  // Keep loading and warm-up frames out of the visible canvas.
  // Give the loading UI a frame before parallel shader warmup.
  await yieldFrame();
  markStage('prepare_routes_start');
  await prepareRoutes();
  await yieldFrame();
  // Keep the preheated chamber framebuffer detached until the first outdoor draw.
  markStage('prepare_routes_end');
  measureStage('prepare_routes', 'prepare_routes_start', 'prepare_routes_end');
  markStage('scene_ready');
  if (typeof performance !== 'undefined' && performance.getEntriesByName) {
    const texUpload = performance.getEntriesByName('frostline:tex_upload').at(-1);
    if (texUpload) startupMeasures.tex_upload = Number(texUpload.duration.toFixed(2));
  }
  window.__frostlineStartupMetrics = {
    assetMode: v2Assets.assetMode,
    bakedBrickEnabled,
    filteredSky: !!photograph && reflection?.texture === photograph,
    bakedBrickLoaded: Boolean(v2Assets.bakedBrickPack),
    appliedBakedBrickIds: character.appliedBakedBrickIds,
    readyAtMs: Number(performance.now().toFixed(2)),
    measures: startupMeasures,
    getLoafs: () => startupLoafs.slice(),
  };
  window.__frostlineLookdev = {
    seekSettled(fixedTime = 8.4) {
      deterministicTime = Number.isFinite(fixedTime) ? fixedTime : 8.4;
      manual = true;
      introTime = introDuration;
      motionTime = deterministicTime;
      clearTravel();
      setState('ready');
      stage.dataset.signal = 'false';
      stage.dataset.hud = 'settled';
      renderFrame(performance.now(), 0);
    },
    stepDeterministic(frames = 90, dtSec = 1 / 60) {
      if (deterministicTime === null) deterministicTime = 8.4;
      manual = true;
      introTime = introDuration;
      const n = Math.max(1, Math.min(600, Math.round(frames)));
      const now = performance.now();
      for (let i = 0; i < n; i++) {
        renderFrame(now + i * dtSec * 1000, dtSec);
      }
    },
    releaseDeterministic() {
      deterministicTime = null;
      manual = false;
      lastFrame = 0;
    },
    setIcePreset(preset) {
      character.setIcePreset(preset);
      renderFrame(performance.now(), 0);
    },
    getBricks: () => character.getBricksSummary(),
    get position(){ return lastDistance; },
    get arrival(){return arrival.height;},
    auditInvariants() {
      const bricks = character.getBricksSummary();
      const extraInteriorMeshes = [];
      character.group.traverse((obj) => {
        if (!obj.isMesh || !obj.visible) return;
        const name = obj.name || '';
        if (name.startsWith('brick_')) return;
        const mat = obj.material;
        if (mat && (mat.visible === false || mat.colorWrite === false || (mat.transparent && mat.opacity < 0.05))) return;
        if (!obj.geometry?.boundingSphere) obj.geometry?.computeBoundingSphere?.();
        const r = obj.geometry?.boundingSphere?.radius ?? 0;
        if (r > 0.25) extraInteriorMeshes.push(name || 'unnamed_mesh');
      });
      return {
        brickCount: bricks.length,
        extraInteriorMeshes,
        brickLift: Number((character.maxBrickLift ?? 0).toFixed(4)),
        phase: Number(character.hoverUniforms.uBreathPhase.value.toFixed(4)),
        hoverLightLevel: Number((character.hoverLightLevel ?? 0).toFixed(4)),
      };
    },
  };
  inspector.hidden = !inspect;
  if (reducedMotion.matches) introTime = introDuration;
  if (import.meta.env.DEV && inspect) {
    lookdev = createLookdev({
      defaultPreset: {},
      applyPreset: character.setIcePreset,
      renderShot(shot) {
        const previousShot = currentShot;
        currentShot = shot;
        try {
          renderFrame(lastFrame || performance.now());
          currentShot = { ...shot, brickId: shotResult.brickId };
          return shotResult;
        } catch (error) {
          currentShot = previousShot;
          throw error;
        }
      },
      resetShot() {
        currentShot = null;
        character.clearHover();
        lastFrame = 0;
      },
    });
  }
  let firstVisible = true;
  renderer.setAnimationLoop(time => {
    if (recovery || signal.aborted) return;
    if (deterministicTime === null) {
      if (firstVisible) markStage('first_render_start');
      renderFrame(time);
      if (firstVisible) {
        markStage('first_render_end');
        measureStage('first_render','first_render_start','first_render_end');
        firstVisible=false;
      }
    }
  });
  } catch (error) {
    // An expired recovery already committed the journal, even if a pending
    // asset or shader promise resolved (or failed) only after the timeout.
    if (signal.aborted) return;
    disposeScene();
    throw error;
  }
}

try {
  await startScene();
} catch (error) {
  console.error('The Frostline scene failed to start.', error);
  showJournal(error?.frostlineKind === 'webgl'
    ? 'WebGL 2 is unavailable on this device.'
    : 'Unable to initialize the Frostline 3D scene on this device.');
}
