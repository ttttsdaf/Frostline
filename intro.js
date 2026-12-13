import * as THREE from 'three';

export const introDuration = 7.8;

// Monotone Hermite interpolation keeps the camera moving through measured poses.
// A separate ease-in/out on each interval would visibly stop it at each sample.
function timingCurve(stops) {
  const velocities = stops.slice(1).map(([time, value], i) =>
    (value - stops[i][1]) / (time - stops[i][0]));
  const tangents = stops.map((_, i) => {
    if (i === 0 || i === stops.length - 1) return 0;
    const left = velocities[i - 1], right = velocities[i];
    return left * right > 0 ? 2 * left * right / (left + right) : 0;
  });
  return time => {
    if (time <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      const [end, to] = stops[i];
      if (time > end) continue;
      const [start, from] = stops[i - 1];
      const duration = end - start, u = (time - start) / duration;
      return from + (to - from) * u * u * (3 - 2 * u)
        + duration * u * (1 - u) * ((1 - u) * tangents[i - 1] - u * tangents[i]);
    }
    return stops.at(-1)[1];
  };
}

// The wire-to-flash interval is 0.88–0.97 s across the six A1 direct visits.
// main.js uses this clock for the snow front and the camera setback.
const worldPhase = timingCurve([
  [0, 0], [.8, .12], [1.5, .25], [2.4, .421], [2.87, .536],
  [3.14, .571], [3.47, .632], [3.97, .72], [4.47, .76], [6.10, .885], [introDuration, 1],
]);
// Light reaches the exposed masonry before the snow has filled the view.
// Use the incoming world phase as the lookup key so replay and scrubbing agree.
const daybreak = timingCurve([
  [worldPhase(2.60), 0], [worldPhase(2.88), .30], [worldPhase(3.48), .85], [worldPhase(3.90), 1],
]);
// The shelter uses this independent clock for its real brick contours and its
// top-down clipping plane. The crown appears before the scan reaches the arch.
const masonryPhase = timingCurve([
  [0, 0], [.84, .126], [1.5, .327], [1.85, .368], [2.12, .417],
  [2.4, .473], [2.87, .567], [3.08, .629], [3.47, .698], [3.97, .766],
  [4.47, .839], [5.05, .882], [6.10, .934], [introDuration, 1],
]);
// At foot closure and the next two half-seconds A1 spans ~243, 277 and
// 318 px at 1280x720. These samples project the current dome along the fixed rig.
const cameraLanding = timingCurve([
  [0, 0], [1.5, .12], [2.4, .17], [2.90, .186], [3.47, .255],
  [3.97, .453], [4.47, .689], [5.25, .88], [6.10, .965], [6.80, .989], [introDuration, 1],
]);

export function sampleIntro(elapsedSeconds = 0) {
  const time = THREE.MathUtils.clamp(Number.isNaN(elapsedSeconds) ? 0 : elapsedSeconds, 0, introDuration);
  const fraction = worldPhase(time);
  return {
    fraction,
    masonryFraction: masonryPhase(time),
    shelterFraction: fraction * (.78 + .22 * THREE.MathUtils.smoothstep(time, 1.85, 3.47)),
    landing: cameraLanding(time),
    titlesVisible: time >= 6.05,
    hoverEnabled: time >= 6.10,
    parallax: THREE.MathUtils.smoothstep(time, 6.10, introDuration),
    settled: time >= introDuration,
  };
}

// Keep construction data in the same frame as the loaded terrain and masonry.
function meshSurfaces(gltf, keep) {
  const result = [];
  gltf?.scene?.updateMatrixWorld(true);
  gltf?.scene?.traverse(mesh => {
    if (!mesh.isMesh || !keep(mesh) || !mesh.geometry.attributes.position) return;
    const position = mesh.geometry.attributes.position.clone().applyMatrix4(mesh.matrixWorld);
    const index = mesh.geometry.index;
    result.push({
      mesh, position, index, count: index?.count ?? position.count,
      bounds: new THREE.Box3().setFromBufferAttribute(position),
    });
  });
  return result;
}

// A1 cold-01 #108 shows just the top course. Uncover the real contour lines
// from the crown down. Keep the near brick's thickness visible once uncovered.
function masonryDepth(bricks, opening, shellHeight) {
  if (!bricks.length) return null;
  const vertexCount = bricks.reduce((sum, brick) => sum + brick.position.count, 0);
  const positions = new Float32Array(vertexCount * 3);
  const indexCount = bricks.reduce((sum, brick) => sum + brick.count, 0);
  const IndexArray = vertexCount > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(indexCount);
  let vertexOffset = 0, indexOffset = 0;
  for (const { position, index, count } of bricks) {
    for (let i = 0; i < position.count; i++) {
      const offset = 3 * (vertexOffset + i);
      positions[offset] = position.getX(i);
      positions[offset + 1] = position.getY(i);
      positions[offset + 2] = position.getZ(i);
    }
    for (let i = 0; i < count; i++) indices[indexOffset++] = vertexOffset + (index ? index.getX(i) : i);
    vertexOffset += position.count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    uniforms: { uOpening: opening, uShellHeight: { value: shellHeight } },
    vertexShader: /* glsl */ `
      uniform vec2 uShellHeight;
      varying float vHeight;
      void main() {
        vHeight = (position.y - uShellHeight.x) * uShellHeight.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpening;
      varying float vHeight;
      void main() {
        float wireFront = mix(1.03, -0.04, smoothstep(0.212, 0.341, uOpening));
        if (gl_FrontFacing && vHeight >= wireFront) discard;
        gl_FragColor = vec4(0.0);
      }`,
  }));
  mesh.renderOrder = 1;
  return mesh;
}

function terrainHeightSampler(ground, step, extent) {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  const cells = new Map();
  let visit = 0;
  const bin = n => Math.floor(n / step);
  const key = (x, z) => x + ',' + z;
  function triangle(surface, start) {
    const { position, index } = surface;
    a.fromBufferAttribute(position, index ? index.getX(start) : start);
    b.fromBufferAttribute(position, index ? index.getX(start + 1) : start + 1);
    c.fromBufferAttribute(position, index ? index.getX(start + 2) : start + 2);
  }
  for (const surface of ground) {
    for (let i = 0; i < surface.count; i += 3) {
      triangle(surface, i);
      const left = Math.max(-extent, bin(Math.min(a.x, b.x, c.x)));
      const right = Math.min(extent, bin(Math.max(a.x, b.x, c.x)));
      const back = Math.max(-extent, bin(Math.min(a.z, b.z, c.z)));
      const front = Math.min(extent, bin(Math.max(a.z, b.z, c.z)));
      if (left > right || back > front) continue;
      const face = { surface, i, visit: 0 };
      for (let x = left; x <= right; x++) for (let z = back; z <= front; z++) {
        const id = key(x, z);
        if (!cells.has(id)) cells.set(id, []);
        cells.get(id).push(face);
      }
    }
  }
  return function heightAt(x, z) {
    if (!ground.length) return 0;
    visit++;
    let best = -Infinity;
    const cell = cells.get(key(bin(x), bin(z)));
    if (cell) {
      for (const face of cell) {
        if (face.visit === visit) continue;
        face.visit = visit;
        triangle(face.surface, face.i);
        ray.origin.set(x, Math.max(a.y, b.y, c.y) + 1, z);
        ray.direction.set(0, -1, 0);
        if (ray.intersectTriangle(a, b, c, false, hit) && hit.y > best) best = hit.y;
      }
    }
    return best > -Infinity ? best : 0;
  };
}

// Trace the unrevealed snow a few metres in front of the freezing wave.
// Each 0.48 m facet on the terrain is subdivided once, sharing its vertices.
function frostSurvey(sampleHeight, terrainReveal, snowFrontLead, opening) {
  const positions = [], indices = [];
  const step = .24;
  const rows = 56;
  const spacing = step * Math.sqrt(3) * .5;
  let previous = new Map();
  for (let j = -rows; j <= rows; j++) {
    const current = new Map();
    const shift = j & 1;
    for (let i = -rows; i <= rows; i++) {
      const x = (i + shift * .5) * step, z = j * spacing;
      const r2 = x * x + z * z;
      if (r2 > 121 || r2 < 5) continue;
      const v = positions.length / 3;
      positions.push(x, sampleHeight(x, z) + .026, z);
      current.set(i, v);
      if (current.has(i - 1)) indices.push(v, current.get(i - 1));
      if (previous.has(i)) indices.push(v, previous.get(i));
      const diagonal = i + (shift ? 1 : -1);
      if (previous.has(diagonal)) indices.push(v, previous.get(diagonal));
    }
    previous = current;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTerrainReveal: terrainReveal, uLead: snowFrontLead, uOpening: opening },
    vertexShader: /* glsl */ `
      uniform float uTerrainReveal;
      uniform float uLead;
      uniform float uOpening;
      varying float vEnergy;
      void main() {
        float front = mix(-3.0, 220.0, uTerrainReveal) + uLead;
        float r = length(position.xz);
        float span = r - front;
        float envelope = smoothstep(-1.5, .18, span) * (1.0 - smoothstep(.18, 3.6, span));
        float glint = fract(sin(dot(position.xz, vec2(17.1,15.7))) * 73.51);
        vEnergy = envelope * smoothstep(.47, .52, uOpening) * (1.0 - smoothstep(9., 11., r))
                * mix(.028, .151, glint);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vEnergy;
      void main() {
        if (vEnergy < .002) discard;
        gl_FragColor = vec4(.91, .96, 1., vEnergy);
      }`,
  });
  const survey = new THREE.LineSegments(geometry, material);
  survey.renderOrder = 2;
  return survey;
}

function scanLines(opening, wireLight, terrainReveal, terrainGltf, iglooGltf, snowFrontLead) {
  // Keep one open layer of survey cells around the shelter. Their upper edges
  // share a grid, while the terrain sets the elevation of each individual cell.
  const ground = meshSurfaces(terrainGltf, () => true);
  const bricks = meshSurfaces(iglooGltf, mesh => mesh.name.startsWith('brick_') || mesh.userData.brickId != null);
  const shelterBounds = new THREE.Box3();
  const domeBounds = new THREE.Box3();
  for (const brick of bricks) {
    brick.brick = true;
    shelterBounds.union(brick.bounds);
    if (!Number(brick.mesh.userData.isArch)) domeBounds.union(brick.bounds);
  }
  const hullHeight = shelterBounds.max.y - shelterBounds.min.y;
  const shellHeight = new THREE.Vector2(bricks.length ? shelterBounds.min.y : 0, hullHeight > 0 ? 1 / hullHeight : 0);
  const domeCenter = domeBounds.isEmpty() ? new THREE.Vector3(0, 2, 0) : domeBounds.getCenter(new THREE.Vector3());
  const domeSize = domeBounds.isEmpty() ? new THREE.Vector3(5.6, 4.2, 5.6) : domeBounds.getSize(new THREE.Vector3());
  const domeRadius = Math.max(domeSize.x, domeSize.z) * 0.5 || 2.85;

  const step = 2.42;
  const extent = 13;
  const latticeRadius = 35.0;
  const sampleHeight = ground.length ? terrainHeightSampler(ground, step / 4, 4 * (extent + 3)) : null;

  let seed = 91873;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  const positions = [];
  const contacts = [];
  const edgeGains = [];
  const lineTs = [];
  const phases = [];
  const seeds = [];

  const dotPositions = [];
  const dotPhases = [];
  const dotSeeds = [];
  const labelPositions = [];
  const labelPhases = [];
  const labelSeeds = [];

  // Project grid axes at opposing angles from the assembly camera.
  const gridYaw = -0.34;
  const cosY = Math.cos(gridYaw), sinY = Math.sin(gridYaw);

  const edgeSet = new Set();
  function edgeKey(ax, ay, az, bx, by, bz) {
    const k1 = `${Math.round(ax * 16)},${Math.round(ay * 16)},${Math.round(az * 16)}`;
    const k2 = `${Math.round(bx * 16)},${Math.round(by * 16)},${Math.round(bz * 16)}`;
    return k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
  }

  // Orient every segment outward from the dome (or counter-clockwise for tangential edges)
  // so each pulse flows away from the initial contact with the shelter.
  function pushDirectedLine(p1, p2, gain1, gain2, phase, lineSeed) {
    const key = edgeKey(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    if (edgeSet.has(key)) return false;
    edgeSet.add(key);

    const d1 = Math.hypot(p1[0] - domeCenter.x, p1[2] - domeCenter.z);
    const d2 = Math.hypot(p2[0] - domeCenter.x, p2[2] - domeCenter.z);
    let a = p1, b = p2, gA = gain1, gB = gain2;
    if (Math.abs(d1 - d2) > 0.35) {
      if (d1 > d2) { a = p2; b = p1; gA = gain2; gB = gain1; }
    } else {
      const ang1 = Math.atan2(p1[2] - domeCenter.z, p1[0] - domeCenter.x);
      const ang2 = Math.atan2(p2[2] - domeCenter.z, p2[0] - domeCenter.x);
      if (ang1 > ang2) { a = p2; b = p1; gA = gain2; gB = gain1; }
    }

    const basePt = [
      (a[0] + b[0]) * 0.5,
      Math.min(a[1], b[1]),
      (a[2] + b[2]) * 0.5,
    ];
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    contacts.push(basePt[0], basePt[1], basePt[2], basePt[0], basePt[1], basePt[2]);
    edgeGains.push(gA, gB);
    lineTs.push(0.0, 1.0);
    phases.push(phase, phase);
    seeds.push(lineSeed, lineSeed);
    return true;
  }

  const marked = new Set();
  for (let gz = -extent; gz <= extent; gz++) {
    for (let gx = -extent; gx <= extent; gx++) {
      const x = (gx * cosY - gz * sinY) * step;
      const z = (gx * sinY + gz * cosY) * step;
      const r = Math.hypot(x - domeCenter.x, z - domeCenter.z);
      if (r < domeRadius * 1.23 || r > latticeRadius) continue;
      const falloff = THREE.MathUtils.smoothstep(r, 12, latticeRadius);
      if (random() > .72 - .42 * falloff) continue;

      // Quantization makes adjacent faces meet exactly on gentle slopes.
      const floor = Math.round((sampleHeight?.(x, z) ?? 0) / step) * step;
      const corners = [];
      for (const h of [0, 1]) {
        for (const [i, j] of [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]) {
          corners.push([x + step * (i * cosY - j * sinY), floor + h * step,
                        z + step * (i * sinY + j * cosY)]);
        }
      }
      const phase = .103 + r * .014 + random() * .030;
      const seed = random();
      const trace = (a, b, gain, delay) => {
        pushDirectedLine(corners[a], corners[b], gain, gain * .94, phase + delay, seed + random() * .22);
      };
      for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4;
        if (random() < .57) trace(i + 4, next + 4, .81, .012);
        if (random() < .39) trace(i, i + 4, .70, .022);
        if (random() < .24) trace(i, next, .44, .033);
        if (random() < .23) trace(i, next + 4, .64, .05);

        const point = corners[i + 4];
        const id = point.map(v => Math.round(v * 16)).join(',');
        if (marked.has(id)) continue;
        marked.add(id);
        dotPositions.push(...point);
        dotPhases.push(phase);
        dotSeeds.push(seed);
        if (r < 23 && random() < .6) {
          labelPositions.push(point[0] + .10, point[1] + .14, point[2]);
          labelPhases.push(phase);
          labelSeeds.push(random());
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aCellBase', new THREE.Float32BufferAttribute(contacts, 3));
  geometry.setAttribute('aEdgeGain', new THREE.Float32BufferAttribute(edgeGains, 1));
  geometry.setAttribute('aLineT', new THREE.Float32BufferAttribute(lineTs, 1));
  geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
  geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));

  const fadeEnd = worldPhase(5.1);
  const clockTime = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uOpening: opening,
      uTime: clockTime,
      uLastTrace: { value: new THREE.Vector2(worldPhase(3.81), fadeEnd) },
      uDome: { value: new THREE.Vector4(domeCenter.x, domeCenter.y, domeCenter.z, domeRadius) },
      uWireLight: wireLight,
      uTerrainReveal: terrainReveal,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uOpening;
      uniform float uTime;
      uniform vec2 uLastTrace;
      uniform vec4 uDome;
      attribute float aPhase;
      attribute float aSeed;
      attribute vec3 aCellBase;
      attribute float aEdgeGain;
      attribute float aLineT;
      varying float vAlpha;
      varying float vLineT;
      varying float vSeed;
      varying float vRadialDist;
      varying vec2 vTerrainXZ;
      void main() {
        float appear = smoothstep(0.0, 0.068, uOpening - aPhase);
        float fieldRise = smoothstep(0.18, 0.42, uOpening);
        float scale = mix(0.88 + 0.06 * aSeed, 1.0, appear);
        vec4 wp = modelMatrix * vec4(mix(aCellBase, position, scale), 1.0);
        vec4 view = viewMatrix * wp;
        vec4 baseView = modelViewMatrix * vec4(aCellBase, 1.0);
        vec4 domeView = modelViewMatrix * vec4(uDome.xyz, 1.0);
        vec2 overDome = baseView.xy * (-domeView.z / max(-baseView.z, 0.01)) - domeView.xy;
        float clearDome = smoothstep(0.46, 1.12, length(overDome) / uDome.w);
        float apron = smoothstep(0.58, 1.28, length(aCellBase.xz - uDome.xz) / uDome.w);
        float fieldGain = mix(0.52, 1.0, fieldRise) * mix(0.55, 1.0, clearDome) * mix(0.82, 1.0, apron);
        float fieldFade = 1.0 - smoothstep(uLastTrace.x, uLastTrace.y, uOpening);
        float depthGain = 1.0 - 0.58 * smoothstep(24.0, 64.0, -view.z);
        vLineT = aLineT;
        vSeed = aSeed;
        vRadialDist = length(wp.xz - uDome.xz);
        vAlpha = appear * aEdgeGain * depthGain * fieldGain * fieldFade;
        vTerrainXZ = wp.xz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uWireLight;
      uniform float uTerrainReveal;
      uniform float uTime;
      varying float vAlpha;
      varying float vLineT;
      varying float vSeed;
      varying float vRadialDist;
      varying vec2 vTerrainXZ;
      void main() {
        float radius = length(vTerrainXZ);
        float snowInset = mix(-3.0, 170.0, uTerrainReveal) - radius;
        float snowCover = 0.74 * smoothstep(1.0, 16.0, snowInset)
                        + 0.26 * smoothstep(9.0, 34.0, snowInset);
        float ridgeTrace = 0.12 + 0.34 * smoothstep(5.0, 16.0, radius);

        // A broad head sweeps each segment once per cycle and fades to
        // transparency at both ends of the cycle, leaving open corner shapes.
        float sweep = fract(uTime * .77 - vRadialDist * .045 + vSeed);
        float distanceToHead = (sweep * 3.2 - 1.1) - vLineT;
        float pulse = smoothstep(-.95, -.11, distanceToHead)
                    * (1.0 - smoothstep(.15, .98, distanceToHead));
        float alpha = uWireLight * vAlpha * (.008 + 1.33 * pulse) * mix(1.0, ridgeTrace, snowCover);
        if (alpha < .002) discard;
        vec3 lineCol = vec3(1.73, 1.80, 1.96);
        gl_FragColor = vec4(lineCol, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  const latticeGroup = new THREE.Group();
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.renderOrder = 3;
  latticeGroup.add(lines);
  const survey = sampleHeight && frostSurvey(sampleHeight, terrainReveal, snowFrontLead, opening);
  if (survey) latticeGroup.add(survey);

  // Junction accents at the crest of the outgoing wave.
  if (dotPositions.length > 0) {
    const dotGeo = new THREE.BufferGeometry();
    dotGeo.setAttribute('position', new THREE.Float32BufferAttribute(dotPositions, 3));
    dotGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(dotPhases, 1));
    dotGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(dotSeeds, 1));
    const dotMat = new THREE.ShaderMaterial({
      uniforms: {
        uOpening: opening,
        uTime: clockTime,
        uDome: material.uniforms.uDome,
        uLastTrace: material.uniforms.uLastTrace,
        uWireLight: wireLight,
        uTerrainReveal: terrainReveal,
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uOpening;
        uniform float uTime;
        uniform vec4 uDome;
        uniform vec2 uLastTrace;
        attribute float aPhase;
        attribute float aSeed;
        varying float vAlpha;
        varying float vPulse;
        varying vec2 vTerrainXZ;
        void main() {
          float appear = smoothstep(0.0, 0.06, uOpening - aPhase);
          float fieldRise = smoothstep(0.18, 0.42, uOpening);
          float fieldFade = 1.0 - smoothstep(uLastTrace.x, uLastTrace.y, uOpening);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vec4 view = viewMatrix * wp;
          float depthGain = 1.0 - 0.62 * smoothstep(24.0, 62.0, -view.z);
          float rDist = length(wp.xz - uDome.xz);
          float wPhase = fract(rDist * 0.22 - uTime * 0.92 + aSeed * 0.16);
          vPulse = smoothstep(0.0, 0.10, wPhase) * exp(-max(0.0, wPhase - 0.10) * 5.2);
          vAlpha = appear * fieldRise * fieldFade * depthGain * (0.55 + 0.45 * aSeed);
          vTerrainXZ = wp.xz;
          gl_Position = projectionMatrix * view;
          gl_PointSize = clamp((112.0 + 48.0 * vPulse) / max(-view.z, 1.0), 2.5, 6.2);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uWireLight;
        uniform float uTerrainReveal;
        varying float vAlpha;
        varying float vPulse;
        varying vec2 vTerrainXZ;
        void main() {
          float radius = length(vTerrainXZ);
          float snowInset = mix(-3.0, 170.0, uTerrainReveal) - radius;
          float snowCover = smoothstep(1.0, 14.0, snowInset);
          vec2 p = abs(gl_PointCoord - 0.5) * 2.0;
          float d = length(p);
          float core = exp(-d * d * 7.2);
          float cross = max(exp(-p.x * p.x * 38.0) * exp(-p.y * p.y * 4.0),
                            exp(-p.y * p.y * 38.0) * exp(-p.x * p.x * 4.0)) * 0.52;
          float shape = clamp(core + cross, 0.0, 1.0);
          float alpha = uWireLight * vAlpha * (0.12 + 0.46 * vPulse) * (1.0 - snowCover * 0.86) * shape;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(2.4, 2.6, 2.9, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const dotPoints = new THREE.Points(dotGeo, dotMat);
    dotPoints.frustumCulled = false;
    dotPoints.renderOrder = 4;
    latticeGroup.add(dotPoints);
  }

  // Single-drawcall crisp two-digit white corner telemetry numbers (00..96)
  if (labelPositions.length > 0 && typeof document !== 'undefined') {
    const atlas = document.createElement('canvas');
    atlas.width = 256;
    atlas.height = 256;
    const ctx = atlas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 256, 256);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 19px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < 64; i++) {
        const col = i % 8, row = Math.floor(i / 8);
        const val = Math.round((i / 63) * 96);
        ctx.fillText(String(val).padStart(2, '0'), col * 32 + 16, row * 32 + 16);
      }
      const atlasTex = new THREE.CanvasTexture(atlas);
      atlasTex.flipY = false;
      atlasTex.minFilter = THREE.LinearFilter;
      atlasTex.magFilter = THREE.LinearFilter;
      const lblGeo = new THREE.BufferGeometry();
      lblGeo.setAttribute('position', new THREE.Float32BufferAttribute(labelPositions, 3));
      lblGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(labelPhases, 1));
      lblGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(labelSeeds, 1));
      const lblMat = new THREE.ShaderMaterial({
        uniforms: {
          uOpening: opening,
          uLastTrace: material.uniforms.uLastTrace,
          uWireLight: wireLight,
          uTerrainReveal: terrainReveal,
          uAtlas: { value: atlasTex },
        },
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          uniform float uOpening;
          uniform vec2 uLastTrace;
          attribute float aPhase;
          attribute float aSeed;
          varying float vAlpha;
          varying float vTile;
          varying vec2 vTerrainXZ;
          void main() {
            float appear = smoothstep(0.0, 0.06, uOpening - aPhase);
            float fieldRise = smoothstep(0.20, 0.44, uOpening);
            float fieldFade = 1.0 - smoothstep(uLastTrace.x, uLastTrace.y, uOpening);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vec4 view = viewMatrix * wp;
            float depthGain = 1.0 - 0.60 * smoothstep(24.0, 58.0, -view.z);
            vAlpha = appear * fieldRise * fieldFade * depthGain * (.25 + .77 * aSeed);
            float progressNum = clamp((uOpening - aPhase) * 1.80 + (aSeed - 0.5) * 0.17, 0.0, 0.99);
            vTile = floor(progressNum * 63.0);
            vTerrainXZ = wp.xz;
            gl_Position = projectionMatrix * view;
            gl_PointSize = clamp(390.0 / max(-view.z, 1.0), 11.0, 17.5);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uAtlas;
          uniform float uWireLight;
          uniform float uTerrainReveal;
          varying float vAlpha;
          varying float vTile;
          varying vec2 vTerrainXZ;
          void main() {
            float radius = length(vTerrainXZ);
            float snowInset = mix(-3.0, 170.0, uTerrainReveal) - radius;
            float snowCover = smoothstep(1.0, 14.0, snowInset);
            float alpha = uWireLight * vAlpha * (1.0 - snowCover);
            if (alpha < 0.01) discard;
            float col = mod(vTile, 8.0);
            float row = floor(vTile / 8.0);
            vec2 uv = (vec2(col, row) + gl_PointCoord) / 8.0;
            float mask = texture2D(uAtlas, uv).a;
            if (mask < 0.06) discard;
            gl_FragColor = vec4(0.95, 0.98, 1.0, min(1.0, mask * alpha * 1.15));
          }`,
      });
      const lblPoints = new THREE.Points(lblGeo, lblMat);
      lblPoints.frustumCulled = false;
      lblPoints.renderOrder = 5;
      latticeGroup.add(lblPoints);
    }
  }

  const crown = domeBounds.isEmpty() ? new THREE.Vector3(0, 4.18, 0) : domeBounds.getCenter(new THREE.Vector3());
  crown.y = domeBounds.isEmpty() ? 4.18 : domeBounds.max.y;
  return { lines: latticeGroup, clockTime, fadeEnd, crown, survey, depthShell: masonryDepth(bricks, opening, shellHeight) };
}

// The shelter and terrain factories install their authored materials after the
// intro geometry is built. Bind only their existing opening uniforms, once the
// scene is assembled and before the renderer compiles those materials.
function bindOpeningUniforms(asset, uniforms) {
  const materials = new Set();
  asset?.scene?.traverse(mesh => {
    if (mesh.isMesh) {
      for (const material of [].concat(mesh.material)) materials.add(material);
    }
  });
  const bindings = Object.entries(uniforms);
  for (const material of materials) {
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      for (const [name, uniform] of bindings) {
        if (name in shader.uniforms) shader.uniforms[name] = uniform;
      }
    };
  }
}

export function createIntroEffects(terrainReveal, terrainGltf = null, iglooGltf = null, snowFrontLead = { value: 0 }) {
  const group = new THREE.Group();
  const opening = { value: 0 };
  const pulse = { value: 0 };
  const wireLight = { value: 0 };
  const daylight = { value: 0 }, faceGlow = { value: 0 }, crownFlash = { value: 0 };
  const mistHorizon = new THREE.Color(), litHorizon = new THREE.Color();
  let horizon;
  const { lines: lattice, clockTime, fadeEnd, crown, survey, depthShell } =
    scanLines(opening, wireLight, terrainReveal, terrainGltf, iglooGltf, snowFrontLead);
  const light = new THREE.PointLight('#f4f7ff', 0, 3.4, 2);
  light.position.copy(crown);
  light.position.y += .85;
  // The terrain shader draws its reveal edge directly on the landscape.
  group.add(lattice, light);
  if (depthShell) group.add(depthShell);
  const seated = worldPhase(3.08);

  function bindLighting() {
    const sky = group.parent?.children.find(child => child.material?.uniforms?.uOpeningSky);
    if (sky) {
      const uniforms = sky.material.uniforms;
      // The sky retains its own clock in main.js so it stays neutral until the snow spreads.
      horizon = uniforms.uHorizon?.value;
      if (horizon) {
        litHorizon.copy(horizon);
        mistHorizon.copy(uniforms.uOpeningSky.value).lerp(litHorizon, .18);
      }
    }
    bindOpeningUniforms(terrainGltf, { uDaybreak: daylight });
    bindOpeningUniforms(iglooGltf, { uGateGlow: daylight, uFormedEdges: faceGlow, uCrownFlash: crownFlash });
    group.removeEventListener('added', bindLighting);
  }
  group.addEventListener('added', bindLighting);

  function update(fraction) {
    opening.value = fraction;
    clockTime.value = fraction * introDuration;
    const smooth = THREE.MathUtils.smoothstep;
    daylight.value = daybreak(fraction);
    // At #225 the island is lit while the area beyond it is still grey.
    // Bring up the distant horizon as the snow reaches the slopes behind it.
    if (horizon) horizon.lerpColors(mistHorizon, litHorizon, smooth(terrainReveal.value, .032, .22));
    // Keep the flash on the upper scan band. Luminous frosted seams carry Masonry/Foot (#189)
    // and linger delicately down through Descent (#285) before vanishing cleanly before Settled.
    crownFlash.value = 2.1 * smooth(fraction, .354, .396) * (1 - smooth(fraction, .471, .527));
    faceGlow.value = .34 * smooth(fraction, .35, .425) * (1 - smooth(fraction, .60, .926));
    wireLight.value = 1.26 * smooth(fraction, .118, .245);
    pulse.value = smooth(fraction, .351, .421) * (1 - smooth(fraction, .452, .503));
    light.intensity = 18 * pulse.value;
    lattice.visible = fraction > .118 && fraction < fadeEnd;
    if (survey) survey.visible = fraction > .47 && fraction < .72 && terrainReveal.value < .075;
    if (depthShell) depthShell.visible = fraction > .128 && fraction < seated;
  }

  return { group, pulse, wireLight, update };
}
