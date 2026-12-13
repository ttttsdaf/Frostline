import {cavityLight} from './hand.js';
import {articulate} from './extraction.js';
import {breathPeriod, sampleBreath} from './breath.js';
import { firn } from './firn.js';
const originalSnow=typeof __FROSTLINE_STATIC_ASSETS__ !== 'undefined' && __FROSTLINE_STATIC_ASSETS__ && new URLSearchParams(globalThis.location?.search).has('rime');
import { stratified } from './rime.js';
import { snowLight } from './snow-light.js';
import * as THREE from 'three';
import kinematics from './shelter-kinematics.json';

const sectionSteps = 40;

// Match EdgesGeometry's four-decimal weld across normal and UV seams. Sixteen
// bits per local coordinate fit exactly in a JS number; larger meshes use strings.
function weldKey(x, y, z) {
  x = Math.round(x * 1e4);
  y = Math.round(y * 1e4);
  z = Math.round(z * 1e4);
  if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < 32768) {
    return (x * 65536 + y) * 65536 + z;
  }
  return `${x},${y},${z}`;
}

function weldGeometry(position) {
  const ids = new Uint32Array(position.count);
  const welds = new Map();
  const representatives = [];
  let exact = true;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const key = weldKey(x, y, z);
    let id = welds.get(key);
    if (id === undefined) {
      id = welds.size;
      welds.set(key, id);
      representatives.push(i);
    } else if (exact) {
      const j = representatives[id];
      exact = x === position.getX(j) && y === position.getY(j) && z === position.getZ(j);
    }
    ids[i] = id;
  }
  // A wire weld can merge positions within 1e-4. Only exact duplicates are
  // interchangeable for the measured arch profile and the fixed base cutoff.
  return { ids, count: welds.size, representatives: exact ? representatives : null };
}

function forEachWireEdge(geometry, welds, emit) {
  const position = geometry.attributes.position;
  const index = geometry.index;
  const count = index ? index.count : position.count;
  const vertexAt = index ? corner => index.getX(corner) : corner => corner;
  const ids = welds.ids;
  const stride = welds.count;
  const edgeKey = stride * stride <= Number.MAX_SAFE_INTEGER
    ? (a, b) => a * stride + b : (a, b) => `${a},${b}`;
  const edges = new Map();
  const normals = new Float64Array(count);
  const triangle = new THREE.Triangle();
  const normal = new THREE.Vector3(), siblingNormal = new THREE.Vector3();
  // Sculpted bricks use rounded multi-segment bevels (~18-24 deg per shoulder), so 15 deg
  // reliably extracts every dome & portal brick contour for the opening wireframe without interior noise.
  const threshold = Math.cos(15 * THREE.MathUtils.DEG2RAD);
  function visit(corner, a, b) {
    const reverse = edgeKey(ids[b], ids[a]);
    const sibling = edges.get(reverse);
    if (sibling !== undefined && sibling >= 0) {
      siblingNormal.fromArray(normals, sibling - sibling % 3);
      if (normal.dot(siblingNormal) <= threshold) emit(a, b);
      // Keep the key so a third face observes the same consumed edge as Three.js.
      edges.set(reverse, -1);
    } else {
      const key = edgeKey(ids[a], ids[b]);
      if (!edges.has(key)) edges.set(key, corner);
    }
  }

  for (let i = 0; i < count; i += 3) {
    const a = vertexAt(i), b = vertexAt(i + 1), c = vertexAt(i + 2);
    if (ids[a] === ids[b] || ids[b] === ids[c] || ids[c] === ids[a]) continue;
    triangle.setFromAttributeAndIndices(position, a, b, c).getNormal(normal);
    normal.toArray(normals, i);
    visit(i, a, b);
    visit(i + 1, b, c);
    visit(i + 2, c, a);
  }
  // Boundary edges follow all creases, in their original insertion order.
  for (const corner of edges.values()) {
    if (corner >= 0) {
      const next = corner % 3 === 2 ? corner - 2 : corner + 1;
      emit(vertexAt(corner), vertexAt(next));
    }
  }
}

// Intersect triangle edges with evenly spaced sections. Recording both envelopes
// preserves thick, non-elliptical masonry. Interpolate only genuinely empty joints.
function sampleSections(bricks, start, end, project, minimumDepth = -Infinity) {
  const sections = Array.from({ length: sectionSteps + 1 }, () =>
    new THREE.Vector4(Infinity, -Infinity, Infinity, -Infinity));
  function add(i, radius, depth) {
    if (depth < minimumDepth) return;
    const s = sections[i];
    s.set(Math.min(s.x, radius), Math.max(s.y, radius), Math.min(s.z, depth), Math.max(s.w, depth));
  }
  for (const b of bricks) {
    const coords = new Float64Array(b.vertices.count * 3);
    const p = new THREE.Vector3();
    for (let i = 0; i < b.vertices.count; i++) {
      project(p.fromBufferAttribute(b.vertices, i));
      p.x = (p.x - start) * sectionSteps / (end - start);
      p.toArray(coords, i * 3);
    }
    function edge(a, c) {
      if (coords[a] > coords[c]) [a, c] = [c, a];
      const lo = coords[a], hi = coords[c];
      for (let i = Math.max(0, Math.ceil(lo)); i <= Math.min(sectionSteps, hi); i++) {
        const t = hi > lo ? (i - lo) / (hi - lo) : 0;
        add(i, THREE.MathUtils.lerp(coords[a + 1], coords[c + 1], t),
          THREE.MathUtils.lerp(coords[a + 2], coords[c + 2], t));
      }
    }
    for (let i = 0; i + 2 < b.cornerCount; i += 3) {
      const a = 3 * b.vertexAt(i);
      const c = 3 * b.vertexAt(i + 1);
      const d = 3 * b.vertexAt(i + 2);
      edge(a, c);
      edge(c, d);
      edge(d, a);
    }
  }
  let previous = -1;
  for (let i = 0; i < sections.length; i++) {
    if (!Number.isFinite(sections[i].x)) continue;
    for (let j = previous + 1; j < i; j++) {
      if (previous < 0) sections[j].copy(sections[i]);
      else sections[j].lerpVectors(sections[previous], sections[i], (j - previous) / (i - previous));
    }
    previous = i;
  }
  if (previous < 0) return null;
  for (let j = previous + 1; j < sections.length; j++) sections[j].copy(sections[previous]);
  return sections;
}

// The two piers supply large vertical planes even when their toes converge
// or one side of the mouth projects farther forward. Weight by triangle area.
function pierPlaneNormal(piers, axis, bothSides) {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const sum = new THREE.Vector2();
  for (const { vertices, vertexAt, cornerCount } of piers) {
    for (let i = 0; i + 2 < cornerCount; i += 3) {
      a.fromBufferAttribute(vertices, vertexAt(i));
      b.fromBufferAttribute(vertices, vertexAt(i + 1)).sub(a);
      c.fromBufferAttribute(vertices, vertexAt(i + 2)).sub(a);
      b.cross(c);
      const dot = b.x * axis.x + b.z * axis.y;
      if ((bothSides ? Math.abs(dot) : dot) <= 0.96 * b.length()) continue;
      sum.x += Math.sign(dot) * b.x;
      sum.y += Math.sign(dot) * b.z;
    }
  }
  return sum.lengthSq() ? sum.normalize() : axis;
}

function measureShelter(brickGroup, geometryWelds) {
  const entries = [];
  brickGroup.traverse(mesh => {
    if (!mesh.isMesh || !mesh.name.startsWith('brick_')) return;
    // The group is still unparented. These coordinates are the shelter's seated frame.
    const position = mesh.geometry.attributes.position, index = mesh.geometry.index;
    let welds = geometryWelds.get(mesh.geometry);
    if (!welds) {
      welds = weldGeometry(position);
      geometryWelds.set(mesh.geometry, welds);
    }
    const source = welds.representatives;
    const vertices = new THREE.BufferAttribute(new Float32Array(3 * (source?.length ?? position.count)), 3);
    const p = new THREE.Vector3();
    for (let i = 0; i < vertices.count; i++) {
      p.fromBufferAttribute(position, source ? source[i] : i).applyMatrix4(mesh.matrixWorld);
      vertices.setXYZ(i, p.x, p.y, p.z);
    }
    const corner = index ? i => index.getX(i) : i => i;
    const vertexAt = source ? i => welds.ids[corner(i)] : corner;
    entries.push({ mesh, vertices, vertexAt, cornerCount: index?.count ?? position.count,
      box: new THREE.Box3().setFromBufferAttribute(vertices),
      center: mesh.getWorldPosition(new THREE.Vector3()), course: Number(mesh.userData.course ?? 0),
      movable: Number(mesh.userData.movable) === 1, arch: Number(mesh.userData.isArch) === 1 });
  });
  const dome = entries.filter(b => !b.arch);
  const moving = dome.filter(b => b.movable);
  const fixed = dome.filter(b => !b.movable);
  const arch = entries.filter(b => b.arch);
  const piers = arch.filter(b => !b.movable);
  const bounds = new THREE.Box3();
  for (const b of dome) bounds.union(b.box);
  if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1));
  const center = bounds.getCenter(new THREE.Vector3());
  // Horizontal projections of the exported outward directions intersect at the axis.
  // Unlike an AABB midpoint, this remains centered when a sector is cut out for the gate.
  let xx = 0, xz = 0, zz = 0, bx = 0, bz = 0;
  const n = new THREE.Vector3();
  for (const b of dome) {
    if (!b.mesh.userData.radialDir) continue;
    n.fromArray(b.mesh.userData.radialDir).transformDirection(b.mesh.parent.matrixWorld);
    const nx = -n.z, nz = n.x, h = nx * b.center.x + nz * b.center.z;
    xx += nx * nx; xz += nx * nz; zz += nz * nz;
    bx += nx * h; bz += nz * h;
  }
  const det = xx * zz - xz * xz;
  if (det > 1e-6 * (xx + zz) ** 2) {
    center.x = (zz * bx - xz * bz) / det;
    center.z = (xx * bz - xz * bx) / det;
  }
  const fixedTopY = fixed.length ? Math.max(...fixed.map(b => b.box.max.y)) : bounds.min.y;
  const top = Math.max(bounds.max.y, fixedTopY + 1e-5);
  const domeSections = moving.length && sampleSections(moving, fixedTopY, top, p =>
    p.set(p.y, Math.hypot(p.x - center.x, p.z - center.z), 0));
  const radius = domeSections ? Math.max(...domeSections.map(s => s.y))
    : Math.max(1e-4, (bounds.max.x - bounds.min.x) / 2);
  const pickPoints = [];
  const slopes = [];
  if (domeSections) {
    const dy = (top - fixedTopY) / sectionSteps;
    for (let i = 0; i <= sectionSteps; i++) {
      pickPoints.push(new THREE.Vector2(domeSections[i].y, fixedTopY + i * dy));
      const lo = Math.max(0, i - 1), hi = Math.min(sectionSteps, i + 1);
      slopes.push((domeSections[lo].y - domeSections[hi].y) / ((hi - lo) * dy));
    }
    pickPoints.push(new THREE.Vector2(0, top));
  }
  const courses = [...new Set(moving.map(b => b.course))].sort((a, b) => a - b);
  // The flank light follows the first movable bed joint beside the arch shoulder.
  const lower = moving.filter(b => b.course === courses[0]);
  const upper = moving.filter(b => b.course === courses[1]);
  const joint = upper.length ? (Math.max(...lower.map(b => b.box.max.y))
    + Math.min(...upper.map(b => b.box.min.y))) / 2 : fixedTopY;
  center.y = joint;
  const forward = new THREE.Vector2(0, 1);
  const origin = center.clone();
  const supports = piers.length ? piers : arch;
  if (supports.length) {
    origin.set(0, 0, 0);
    for (const b of supports) origin.add(b.center);
    origin.divideScalar(supports.length);
    forward.set(origin.x - center.x, origin.z - center.z).normalize();
    if (!forward.lengthSq()) forward.set(0, 1);
  }
  if (piers.length === 2) {
    const d = piers[1].center.clone().sub(piers[0].center);
    const normal = new THREE.Vector2(-d.z, d.x).normalize();
    if (normal.dot(forward) < 0) normal.negate();
    if (normal.lengthSq()) forward.copy(normal);
  }
  const across = pierPlaneNormal(piers, new THREE.Vector2(forward.y, -forward.x), true);
  forward.set(-across.y, across.x);
  const mouthNormal = pierPlaneNormal(piers, forward, false);
  const mouthSkew = -mouthNormal.dot(across) / Math.max(0.01, mouthNormal.dot(forward));
  const pierTop = piers.length ? Math.max(...piers.map(b => b.box.max.y)) : fixedTopY;
  const voussoirs = arch.filter(b => b.movable);
  origin.y = voussoirs.length ? (pierTop + Math.min(...voussoirs.map(b => b.box.min.y))) / 2 : pierTop;
  // Polar sections follow both sides of an asymmetric horseshoe and its raked mouth.
  function archCoordinates(p) {
    const x = p.x - origin.x, z = p.z - origin.z;
    const lateral = x * across.x + z * across.y, rise = Math.max(0, p.y - origin.y);
    return p.set(Math.atan2(rise, lateral), Math.hypot(lateral, rise),
      x * forward.x + z * forward.y - mouthSkew * lateral);
  }
  const archSections = arch.length && sampleSections(arch, 0, Math.PI, archCoordinates);
  // In a tapered tunnel the smallest radius anywhere along the run can sit
  // behind the lip. Classify the glowing contour from the front bevel alone.
  const frontDepth = archSections && Math.max(...archSections.map(s => s.w));
  const mouthSections = archSections && sampleSections(arch, 0, Math.PI, archCoordinates,
    frontDepth - 0.10 * archSections[0].x);
  return { center, radius, fixedTopY, top, bottom: bounds.min.y, pickPoints, slopes,
    crown: courses.at(-1), origin, pierTop, forward, across, archSections, mouthSkew,
    mouthSections: mouthSections || archSections, hasArch: voussoirs.length > 0 };
}

// Close the angular joints on the seated arch while preserving the hollow opening.
function archPickGeometry({ archSections: sections, mouthSections, mouthSkew, origin, forward, across }) {
  const positions = [], indices = [];
  for (let i = 0; i < sections.length; i++) {
    const { x: inner, y: outer, z: rear } = sections[i];
    const mouth = mouthSections[i];
    const angle = Math.PI * i / sectionSteps;
    for (const [r, depth] of [[mouth.x, mouth.w], [mouth.y, mouth.w], [outer, rear], [inner, rear]]) {
      const x = r * Math.cos(angle);
      const along = depth + mouthSkew * x;
      positions.push(origin.x + across.x * x + forward.x * along, origin.y + r * Math.sin(angle),
        origin.z + across.y * x + forward.y * along);
    }
    if (!i) continue;
    for (let k = 0; k < 4; k++) {
      const a = (i - 1) * 4 + k, b = (i - 1) * 4 + (k + 1) % 4;
      indices.push(a, b, a + 4, b, b + 4, a + 4);
    }
  }
  const last = sectionSteps * 4;
  indices.push(0, 2, 1, 0, 3, 2, last, last + 1, last + 2, last, last + 2, last + 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Sculpted Igloo V2 shelter integrated into Frostline's full opening,
 * wireframe/sparks materialization, HDR crown flash, hover lift + cavity Bloom,
 * and sound/annotation contracts.
 */
// Estimate relative inertia once from the closed cut geometry, not the
// projected size of a tilted brick. The reference volume is a mid-course block.
function massRatio(geometry) {
  const p=geometry.attributes.position,index=geometry.index;
  if(!index) return 1;
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  let sixVolume=0;
  for(let i=0;i<index.count;i+=3) {
    a.fromBufferAttribute(p,index.getX(i));
    b.fromBufferAttribute(p,index.getX(i+1));
    c.fromBufferAttribute(p,index.getX(i+2));
    sixVolume+=a.dot(b.cross(c));
  }
  return THREE.MathUtils.clamp(Math.abs(sixVolume)/(6*.51),.78,1.65);
}

// Analytic damped oscillator, goal held for dt. Velocity is carried over
// on ray reversal, so a short impulse crests after the hand has moved on.
export function createV2Shelter(iglooGltf, textures, pixelRatio, pulse, wireLight, options = {}) {
  const group = new THREE.Group();
  const progress = { value: 0 };
  const reveal = {
    front: { value: 0 },
    edges: { value: 0 },
    rim: { value: 0 },
    flash: { value: 0 },
  };
  const glow = { value: 0 };
  const domeHover = { value: 0 };
  const coupling={amount:0,velocity:0};
  const timedCuts = options.strata && options.petals &&
    new URLSearchParams(globalThis.location?.search).get('cutTime') !== 'off';
  let stillContact = 0, wasOnCut = false;
  const redistribute=options.petals && new URLSearchParams(globalThis.location?.search).get('portalMotion')!=='off';
  let jambLoad=0, archReaction=null;
  const bakedBrickPack = options.bakedBrickPack || null;
  const bakedBrickTarget = options.bakedBrickId ?? 16;
  const appliedBakedBrickIds = [];
  const lookdevUniforms = {
    uLookdevShadowGain: { value: 0.689 },
    uLookdevMidGain: { value: 0.746 },
    uLookdevLitGain: { value: 0.816 },
    uLookdevFrostGain: { value: 0.596 },
    uLookdevCrystalGain: { value: 0.734 },
    uLookdevSssGain: { value: 0.058 },
    uLookdevRoughBias: { value: -0.168 },
    uLookdevBakedBlend: { value: 0.42 },
    uLookdevAoFloor: { value: 0.256 },
    uLookdevUvScale: { value: 1.391 },
    uLookdevSeamLight: { value: 0.761 },
  };
  const sharedUniforms = {
    uTime: { value: 0 },
    uSeamBoost: { value: 1.143 },
    uHoverWorld: { value: new THREE.Vector3(0, -100, 0) },
    uHoverStrength: { value: 0 },
    uIdleFocusWorld: { value: new THREE.Vector3(0, -100, 0) },
    uIdleStrength: { value: 0 },
    uBreathPhase: { value: 0 },
    uPortalOpen: { value: 0 },
    ...lookdevUniforms,
  };
  const brickMaterials = [];

  const bricks = [];
  const fixedOccluders = [];
  let cavityMesh = null;
  let interiorMesh = null;

  // Build the solid wireframe and assembly sparks from the sculpted bricks.
  const wirePositions = [];
  const wireDists = [];
  const wirePhases = [];
  const wireSeeds = [];
  const sparkPositions = [];
  const sparkStarts = [];
  const sparkPhases = [];
  const sparkSeeds = [];

  let rngSeed = 77421;
  const rand = () => {
    rngSeed = (Math.imul(rngSeed, 1664525) + 1013904223) >>> 0;
    return rngSeed / 4294967296;
  };

  const brickGroup = iglooGltf.scene;
  brickGroup.updateMatrixWorld(true);
  const geometryWelds = new Map();
  const shape = measureShelter(brickGroup, geometryWelds);
  const skylight=cavityLight();
  const diffuseCavity=new URLSearchParams(globalThis.location?.search).get('inside')!=='off';
  const geometryUniforms = {
    uContactSun: {value:0},
    uSkylight: {value:new THREE.Vector4(0,0,0,0)},
    uDomeCenter: { value: shape.center },
    uDomeOuterRadius: { value: shape.radius },
    uDomeSpan: { value: new THREE.Vector2(shape.fixedTopY, shape.top) },
    uDomeSlope: { value: shape.slopes.length ? shape.slopes : Array(sectionSteps + 1).fill(0) },
    uArchOrigin: { value: shape.origin },
    uArchPierTopY: { value: shape.pierTop },
    uMouthSkew: { value: shape.mouthSkew },
    uGateForward: { value: shape.forward },
    uArchSection: { value: shape.mouthSections || Array.from({ length: sectionSteps + 1 },
      () => new THREE.Vector4(shape.radius / 4, shape.radius / 2, 0, shape.radius / 2)) },
    uWorldToShelter: { value: new THREE.Matrix4() },
    uHoverRay: { value: new THREE.Vector3() },
  };
  const scanHeight = shape.top - shape.bottom;
  const scanStart = shape.top + 0.05 * scanHeight;
  const scanEnd = shape.bottom - 0.035 * scanHeight;
  reveal.front.value = scanStart;

  brickGroup.traverse((child) => {
    if (!child.isMesh) return;

    if (child.name === 'igloo_cavity') {
      // Luminous internal glacial ice furnace core matching Igloo Live:
      // - Rest state: deep moody slate cold-trap in the open doorway mouth, subtle cold-white radiance
      //   peeking through narrow 1.8 cm outer brick seams.
      // - Hover / Idle wave: incandescent HDR cold-white core (2.1-2.75 linear) with subtle etched masonry
      //   course lines blazing through opened gaps behind dark floating outer bricks!
      cavityMesh = child;
      const cavityToShelter = child.matrixWorld.clone();
      const cavityMat = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          ...geometryUniforms,
          uCavityToShelter: { value: cavityToShelter },
          uFrostFront: reveal.front,
          uGateGlow: glow,
          uTime: sharedUniforms.uTime,
          uHoverWorld: sharedUniforms.uHoverWorld,
          uHoverStrength: sharedUniforms.uHoverStrength,
          uIdleFocusWorld: sharedUniforms.uIdleFocusWorld,
          uIdleStrength: sharedUniforms.uIdleStrength,
          uPortalOpen: sharedUniforms.uPortalOpen,
        },
        vertexShader: /* glsl */ `
          uniform mat4 uCavityToShelter;
          varying vec3 vRestPos;
          varying vec3 vWorldPos;
          void main() {
            vRestPos = (uCavityToShelter * vec4(position, 1.0)).xyz;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uDomeCenter;
          uniform float uDomeOuterRadius;
          uniform vec3 uArchOrigin;
          uniform vec2 uGateForward;
          uniform float uFrostFront;
          uniform float uGateGlow;
          uniform float uTime;
          uniform vec3 uHoverWorld;
          uniform float uHoverStrength;
          uniform vec3 uIdleFocusWorld;
          uniform float uIdleStrength;
          uniform float uPortalOpen;
          varying vec3 vRestPos;
          varying vec3 vWorldPos;
          void main() {
            if (vRestPos.y < uFrostFront + 0.06) discard;
            vec2 fromAxis = vRestPos.xz - uDomeCenter.xz;
            float az = atan(fromAxis.y, fromAxis.x);

            // Subtle etched course grid lines inside the glowing glacial core (explicit squaring avoids GLSL pow(neg, 2.0) UB)
            float d0 = (vRestPos.y - 0.76) / 0.048;
            float d1 = (vRestPos.y - 1.62) / 0.048;
            float d2 = (vRestPos.y - 2.50) / 0.048;
            float d3 = (vRestPos.y - 3.33) / 0.048;
            float d4 = (vRestPos.y - 4.04) / 0.048;
            float hGrid = clamp(exp(-d0 * d0) + exp(-d1 * d1) + exp(-d2 * d2) + exp(-d3 * d3) + exp(-d4 * d4), 0.0, 1.0);
            float vGrid = pow(abs(cos(az * 6.0)), 22.0) * smoothstep(0.3, 1.2, length(fromAxis));
            float gridBoost = 0.86 + 0.24 * clamp(hGrid + 0.65 * vGrid, 0.0, 1.0);

            // Doorway cold-trap occlusion: keep the lower interior seen straight through the resting
            // portal mouth deep polar slate shadow; ignite smoothly only when portal/collar lifts!
            vec2 gateAcross = vec2(uGateForward.y, -uGateForward.x);
            vec2 fromGate = vRestPos.xz - uArchOrigin.xz;
            float across = dot(fromGate, gateAcross);
            float along = dot(fromGate, uGateForward);
            float lowThroat = 1.0 - smoothstep(0.78, 1.48, vRestPos.y);
            float midVault = (1.0 - lowThroat) * (1.0 - smoothstep(1.48, 2.15, vRestPos.y));
            float openFade = smoothstep(0.08, 0.46, uPortalOpen);
            float mouthCorridor = (1.0 - smoothstep(0.55, 1.75, abs(across))) * smoothstep(-3.8, 0.6, along);
            float coldTrap = mouthCorridor * (lowThroat * mix(1.0, 0.88, openFade) + midVault * (1.0 - openFade));

            // Dynamic glacial furnace radiance driven by hover + living idle wave
            float hoverDist = length(vWorldPos - uHoverWorld) / max(uDomeOuterRadius, 0.5);
            float idleDist = length(vWorldPos - uIdleFocusWorld) / max(uDomeOuterRadius, 0.5);
            float hoverHeat = exp(-hoverDist * hoverDist * 2.15) * uHoverStrength;
            float idleHeat = exp(-idleDist * idleDist * 1.90) * uIdleStrength * 0.78;
            float shimmer = 0.92 + 0.08 * sin(vRestPos.y * 4.2 - uTime * 1.6 + az * 2.0);
            float energy = clamp(max(hoverHeat, idleHeat), 0.0, 1.0);

            // Rest seam backing (crisp cool ice light gleaming inside rounded masonry joints)
            float upperDome = smoothstep(0.35, 1.65, vRestPos.y);
            vec3 restCore = mix(vec3(0.045, 0.062, 0.100), vec3(0.92, 1.02, 1.18), upperDome * 0.80 + 0.20);
            // Controlled luminous glacial white-blue core when bricks separate (keeps floating brick silhouettes crisp!)
            vec3 hotCore = vec3(1.16, 1.30, 1.54) * gridBoost * shimmer;
            vec3 coreCol = mix(restCore * gridBoost, hotCore, smoothstep(0.04, 0.72, energy));
            coreCol = mix(coreCol, vec3(0.036, 0.050, 0.082), coldTrap * 0.96);
            coreCol *= mix(0.10, 1.0, uGateGlow);
            gl_FragColor = vec4(coreCol, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      });
      child.material = cavityMat;
      child.visible = false;
      return;
    }

    if (child.name === 'igloo_interior_dark') {
      // Truly hollow igloo: hide the opaque inner dark dome wall so opposite bricks are visible through gaps!
      interiorMesh = child;
      child.visible = false;
      return;
    }

    if (!child.name.startsWith('brick_')) return;

    // Extract wireframe edges and assembly sparks in rest world coordinates.
    const bPos = child.geometry.attributes.position;
    const vTmp = new THREE.Vector3();
    const vTmpB = new THREE.Vector3();
    function wirePoint(i, point) {
      point.fromBufferAttribute(bPos, i);
      // The original line buffer stored local Float32 endpoints before the world transform.
      point.set(Math.fround(point.x), Math.fround(point.y), Math.fround(point.z)).applyMatrix4(child.matrixWorld);
    }
    forEachWireEdge(child.geometry, geometryWelds.get(child.geometry), (a, b) => {
      wirePoint(a, vTmp);
      wirePoint(b, vTmpB);
      const segLen = vTmp.distanceTo(vTmpB);
      const fromGate = Math.abs(Math.atan2(vTmp.x, vTmp.z));
      const phase = THREE.MathUtils.clamp(0.14 + 0.055 * Math.min(1, fromGate / 2.7) + ((vTmp.y - shape.bottom) / scanHeight) * 0.095, 0.12, 0.32);
      wirePositions.push(vTmp.x, vTmp.y, vTmp.z, vTmpB.x, vTmpB.y, vTmpB.z);
      wireDists.push(0, segLen);
      wirePhases.push(phase, phase);
      const edgeSeed = rand();
      wireSeeds.push(edgeSeed, edgeSeed);
    });

    // Sample ~14 sparks per brick
    const stride = Math.max(1, Math.floor(bPos.count / 14));
    for (let i = 0; i < bPos.count; i += stride) {
      vTmp.fromBufferAttribute(bPos, i).applyMatrix4(child.matrixWorld);
      const s = rand();
      const ang = rand() * Math.PI * 2;
      const dist = 3.2 + rand() * 5.2;
      const fromGate = Math.abs(Math.atan2(vTmp.x, vTmp.z));
      sparkPositions.push(vTmp.x, vTmp.y, vTmp.z);
      sparkStarts.push(vTmp.x + Math.cos(ang) * dist, vTmp.y + 1.4 + rand() * 3.8, vTmp.z + Math.sin(ang) * dist);
      sparkPhases.push(THREE.MathUtils.clamp(0.328 + 0.068 * Math.min(1, fromGate / 2.7) + ((vTmp.y - shape.bottom) / scanHeight) * 0.10 + s * 0.02, 0.328, 0.52));
      sparkSeeds.push(s);
    }

    const uLift = { value: 0 };
    const joints = { uHigher:{value:new THREE.Matrix4()},uLower:{value:new THREE.Matrix4()},uLeftBed:{value:new THREE.Matrix4()}, uRightBed:{value:new THREE.Matrix4()},
      uCutPlane:{value:new THREE.Vector4()} };
    const uGlowTrail = { value: 0 };
    const cutContact = { value: 0 };
    const uCutGain = { value: 1 };
    const restPos = child.position.clone();
    const restMatrix = child.matrixWorld.clone();
    const restCenter = new THREE.Vector3().setFromMatrixPosition(restMatrix);
    const brickId = Number(child.userData.brickId ?? bricks.length);
    const weathering = ((brickId + 1) * 0.61803398875) % 1;
    const isArch = Number(child.userData.isArch || 0) === 1;

    const useSingleBakedOverride = Boolean(
      bakedBrickPack && (bakedBrickTarget === 'all' || Number(bakedBrickTarget) === brickId)
    );
    const hasTileableBrickMaps = Boolean(textures.brickSnowNormal && textures.brickSnowAlbedo && textures.brickSnowArm);
    const useBakedBrick = useSingleBakedOverride || hasTileableBrickMaps;
    if (useSingleBakedOverride) appliedBakedBrickIds.push(brickId);
    const activeNormalMap = useSingleBakedOverride
      ? bakedBrickPack.normal
      : (hasTileableBrickMaps ? textures.brickSnowNormal : textures.snow02Nor);
    const activeAlbedoMap = useSingleBakedOverride ? bakedBrickPack.albedo : textures.brickSnowAlbedo;
    const activeArmMap = useSingleBakedOverride ? bakedBrickPack.arm : textures.brickSnowArm;
    const baseNormalScale = useBakedBrick ? (0.42 + 0.08 * weathering) : (0.34 + 0.06 * weathering);
    const brickMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#96a1b5'),
      roughness: 0.82,
      metalness: 0.0,
      vertexColors: true,
      normalMap: activeNormalMap,
      normalScale: new THREE.Vector2(1, 1).multiplyScalar(baseNormalScale * 0.841),
    });
    brickMaterials.push({ mat: brickMat, baseNormalScale });

    brickMat.onBeforeCompile = (shader) => {
      const layered=options.strata && !!child.geometry.attributes.edgeData;
      if(layered) shader.uniforms.uSnow02NorStudy={value:textures.snow02Nor};
      shader.uniforms.uLift = uLift;
      Object.assign(shader.uniforms,joints);
      shader.uniforms.uGlowTrail = uGlowTrail;
      shader.uniforms.uCutGain = uCutGain;
      Object.assign(shader.uniforms, geometryUniforms);
      Object.assign(shader.uniforms, lookdevUniforms);
      shader.uniforms.uBrickToShelter = { value: restMatrix };
      shader.uniforms.uBrickNormalToShelter = { value: new THREE.Matrix3().getNormalMatrix(restMatrix) };
      shader.uniforms.uWeathering = { value: weathering };
      shader.uniforms.uIsCrown = { value: Number(!isArch && Number(child.userData.course) === shape.crown) };
      shader.uniforms.uIsArch = { value: isArch ? 1.0 : 0.0 };
      shader.uniforms.uTime = sharedUniforms.uTime;
      shader.uniforms.uSeamBoost = sharedUniforms.uSeamBoost;
      shader.uniforms.uHoverWorld = sharedUniforms.uHoverWorld;
      shader.uniforms.uHoverStrength = isArch || !movable ? sharedUniforms.uHoverStrength : cutContact;
      shader.uniforms.uDomeHover = domeHover;
      shader.uniforms.uPortalOpen = sharedUniforms.uPortalOpen;
      shader.uniforms.uIdleFocusWorld = sharedUniforms.uIdleFocusWorld;
      shader.uniforms.uIdleStrength = sharedUniforms.uIdleStrength;
      shader.uniforms.uFrostFront = reveal.front;
      shader.uniforms.uFormedEdges = reveal.edges;
      shader.uniforms.uRevealRim = reveal.rim;
      shader.uniforms.uCrownFlash = reveal.flash;
      shader.uniforms.uGateGlow = glow;
      shader.uniforms.uFlare = pulse;
      shader.uniforms.uPackedNormal = { value: textures.rockNor };
      shader.uniforms.uSnow02Diff = { value: textures.snow02Diff };
      shader.uniforms.uSnow02Trans = { value: textures.snow02Trans };
      shader.uniforms.uSnow014Diff = { value: textures.snow014Diff };
      if (useBakedBrick) {
        shader.uniforms.uBakedAlbedo = { value: activeAlbedoMap };
        shader.uniforms.uBakedArm = { value: activeArmMap };
      }

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', /* glsl */ `
          #include <common>
          ${layered?'attribute vec3 edgeData; varying vec3 vEdge;':''}
          uniform mat4 uBrickToShelter;
          uniform mat3 uBrickNormalToShelter;
          uniform float uWeathering;
          uniform float uLookdevUvScale;
          varying vec3 vBrickRest;
          varying vec3 vIceWorld;
          varying vec3 vRestNormal;
          varying vec3 vBrickNorm;
          varying vec3 vBakedData;
          varying vec2 vBrickUv;
        `)
        .replace('#include <uv_vertex>', /* glsl */ `
          #include <uv_vertex>
          ${useBakedBrick && !useSingleBakedOverride ? `
          #ifdef USE_NORMALMAP
            vNormalMapUv = uv * uLookdevUvScale + uWeathering * vec2(0.73, 0.41);
          #endif
          ` : ''}
        `)
        .replace('#include <color_vertex>', /* glsl */ `
          #include <color_vertex>
          vBrickUv = uv;
          ${layered?'vEdge = edgeData;':''}
          #if defined( USE_COLOR_ALPHA )
            vBakedData = color.rgb;
          #elif defined( USE_COLOR )
            vBakedData = color.rgb;
          #else
            vBakedData = vec3(1.0, 0.5, 0.6);
          #endif
        `)
        .replace('#include <worldpos_vertex>', /* glsl */ `
          #include <worldpos_vertex>
          vBrickRest = (uBrickToShelter * vec4(position, 1.0)).xyz;
          vIceWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vRestNormal = uBrickNormalToShelter * objectNormal;
          vBrickNorm = normalize(mat3(modelMatrix) * objectNormal);
        `);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */ `
          #include <common>
          ${layered?'uniform sampler2D uSnow02NorStudy; varying vec3 vEdge;':''}
          uniform float uLift;
          #define BED_CONTACT
          uniform mat4 uHigher, uLower;
          uniform mat4 uLeftBed;
          uniform mat4 uRightBed;
          uniform vec4 uCutPlane;
          uniform float uGlowTrail;
          uniform float uCutGain;
          uniform vec4 uSkylight;
          uniform float uContactSun;
          uniform float uTime;
          uniform float uWeathering;
          uniform float uIsCrown;
          uniform float uIsArch;
          uniform float uSeamBoost;
          uniform vec3 uDomeCenter;
          uniform float uDomeOuterRadius;
          uniform vec2 uDomeSpan;
          uniform float uDomeSlope[${sectionSteps + 1}];
          uniform vec3 uArchOrigin;
          uniform float uArchPierTopY;
          uniform float uMouthSkew;
          uniform vec2 uGateForward;
          uniform vec4 uArchSection[${sectionSteps + 1}];
          uniform mat4 uWorldToShelter;
          uniform vec3 uHoverRay;
          uniform vec3 uHoverWorld;
          uniform float uHoverStrength;
          uniform float uDomeHover;
          uniform float uPortalOpen;
          uniform vec3 uIdleFocusWorld;
          uniform float uIdleStrength;
          uniform float uFrostFront;
          uniform float uFormedEdges;
          uniform float uRevealRim;
          uniform float uCrownFlash;
          uniform float uGateGlow;
          uniform float uFlare;
          uniform sampler2D uPackedNormal;
          uniform sampler2D uSnow02Diff;
          uniform sampler2D uSnow02Trans;
          uniform sampler2D uSnow014Diff;
          uniform float uLookdevShadowGain;
          uniform float uLookdevMidGain;
          uniform float uLookdevLitGain;
          uniform float uLookdevFrostGain;
          uniform float uLookdevCrystalGain;
          uniform float uLookdevSssGain;
          uniform float uLookdevRoughBias;
          uniform float uLookdevBakedBlend;
          uniform float uLookdevAoFloor;
          uniform float uLookdevUvScale;
          uniform float uLookdevSeamLight;
          ${useBakedBrick ? 'uniform sampler2D uBakedAlbedo;\nuniform sampler2D uBakedArm;' : ''}
          varying vec3 vBrickRest;
          varying vec3 vIceWorld;
          varying vec3 vRestNormal;
          varying vec3 vBrickNorm;
          varying vec3 vBakedData;
          varying vec2 vBrickUv;

        `);
      // Firn owns its main(). Don't assemble and discard the old lighting code.
      if(layered && !originalSnow && !useSingleBakedOverride){
        shader.uniforms.uSlab={value:textures.slab};
        shader.fragmentShader=firn(shader.fragmentShader);
        return;
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', /* glsl */ `
          // Opening top-down descending materialization reveal
          float rimDistance = vBrickRest.y - uFrostFront;
          if (rimDistance < 0.0) discard;

          float bakedAO = clamp(vBakedData.r, 0.0, 1.0);
          float bakedThick = clamp(vBakedData.g, 0.0, 1.0);
          ${useBakedBrick ? `
          vec2 carvedUv = ${useSingleBakedOverride ? 'vBrickUv' : 'vBrickUv * uLookdevUvScale + uWeathering * vec2(0.73, 0.41)'};
          vec3 bakedArmSample = texture2D(uBakedArm, carvedUv).rgb;
          float bakedMapRough = bakedArmSample.r;
          bakedAO = mix(bakedAO, bakedAO * clamp(bakedArmSample.g, 0.35, 1.0), uLookdevBakedBlend);
          bakedThick = mix(bakedThick, clamp(bakedArmSample.b, 0.0, 1.0), uLookdevBakedBlend);
          ` : ''}

          // Classify the sculpted faces in their seated pose so the masks rotate with the brick.
          vec3 restNormal = normalize(vRestNormal);
          vec2 gateAcross = vec2(uGateForward.y, -uGateForward.x);
          vec2 fromGate = vBrickRest.xz - uArchOrigin.xz;
          vec2 fromAxis = vBrickRest.xz - uDomeCenter.xz;
          float across = dot(fromGate, gateAcross);
          float along = dot(fromGate, uGateForward) - uMouthSkew * across;
          float outFacing;
          float backFacing;
          float archRim = 0.0;
          float tunnelWall = 0.0;
          float flankSlit = 0.0;
          float seamPath = (3.8 * across + 1.7 * along) / uDomeOuterRadius;
          if (uIsArch > 0.5) {
            vec2 profile = vec2(across, max(vBrickRest.y - uArchOrigin.y, 0.0));
            float angle = atan(profile.y, profile.x);
            float bin = clamp(angle / PI, 0.0, 1.0) * ${sectionSteps}.0;
            int k = min(int(bin), ${sectionSteps - 1});
            vec4 section = mix(uArchSection[k], uArchSection[k + 1], bin - float(k));
            float profileDistance = abs(length(profile) - section.x);
            // The mouth is an arch with vertical jambs. Derivatives of the
            // sampled profile jump at each wedge boundary and the piers.
            // Use a continuous elliptical normal for material classification.
            vec2 radial = vec2(cos(angle), sin(angle));
            vec2 profileNormal = normalize(vec2(profile.x, .74 * profile.y));
            float crossFacing = dot(vec2(dot(restNormal.xz, gateAcross), restNormal.y), profileNormal);
            float frontFacing = dot(restNormal.xz, uGateForward);
            outFacing = max(frontFacing, crossFacing);
            backFacing = frontFacing;
            tunnelWall = 1.0 - smoothstep(-0.83, -0.27, crossFacing);

            float width = max(0.0001, uArchSection[0].x);
            // Continue the arc down both jambs and along the depth of the pier joint.
            seamPath = angle + cos(angle) * min(vBrickRest.y - uArchOrigin.y, 0.0) / width
                     + 0.88 * (along - section.w) / width;
            float mouth = smoothstep(-0.34, -0.02, (along - section.w) / width);
            // Crisp razor-thin luminous ice lip + delicate outer aura (no thick painted white plaster band!)
            float innerLipCore = 1.0 - smoothstep(0.008, 0.050, profileDistance / width);
            float innerLipAura = 1.0 - smoothstep(0.026, 0.112, profileDistance / width);
            float innerLip = innerLipCore + 0.24 * innerLipAura;
            float lipLight = smoothstep(-0.78, 0.78, dot(radial, vec2(0.70, 0.71)));
            float horseshoe = mouth * innerLip * mix(0.78, 1.18, lipLight);

            // Iconic glowing icy-white doorway horseshoe rim, horizontal pier-top tunnel seam,
            // mid-tunnel depth-ring joint (two-ring Igloo portal!), and top outer arch ridge.
            float springCore = 1.0 - smoothstep(0.012, 0.052, abs(vBrickRest.y - uArchPierTopY) / width);
            float springAura = 1.0 - smoothstep(0.028, 0.095, abs(vBrickRest.y - uArchPierTopY) / width);
            float springJoint = (springCore + 0.24 * springAura)*smoothstep(.15,.8,across);
            float tunnelDepthMask = smoothstep(-1.62, -0.05, (along - section.w) / width);
            float tunnelJoint = springJoint * tunnelDepthMask * (0.44 + 0.18 * innerLipCore) * 0.48 * (1.0 - 0.22 * tunnelWall);

            // Mid-tunnel ring seam at w ~ 0.50 separating inner and outer portal courses
            float midDepth = mix(section.z, section.w, 0.50);
            float midRingDist = abs(along - midDepth) / width;
            float midRingSeam = (1.0 - smoothstep(0.012, 0.058, midRingDist)) * (0.48 + 0.52 * tunnelWall) * 0.34;

            // Distance to the rounded intersection of the raked mouth and the measured outer arch.
            vec2 ridgeOffset = vec2(length(profile) - section.y, along - section.w) / width;
            float ridgeCore = 1.0 - smoothstep(0.010, 0.056, length(ridgeOffset));
            float ridgeAura = 1.0 - smoothstep(0.032, 0.110, length(ridgeOffset));
            float ridge = ridgeCore + 0.22 * ridgeAura;
            float crownCatch = ridge * smoothstep(0.14, 0.86, radial.y) * (1.08 + 0.20 * bakedAO);
            archRim = max(max(horseshoe * 1.12 * (1.0 - 0.24 * tunnelWall), max(tunnelJoint, midRingSeam)), crownCatch) * smoothstep(-.7, .5, across);
          } else {
            // Annular bricks have horizontal bed faces, even under the sloped upper courses.
            float bin = clamp((vBrickRest.y - uDomeSpan.x) / (uDomeSpan.y - uDomeSpan.x), 0.0, 1.0) * ${sectionSteps}.0;
            int k = min(int(bin), ${sectionSteps - 1});
            float slope = mix(uDomeSlope[k], uDomeSlope[k + 1], bin - float(k));
            vec2 radial = fromAxis / max(length(fromAxis), 0.00001);
            vec3 domeOut = normalize(vec3(radial.x, slope, radial.y) + vec3(0.0, 0.00001, 0.0));
            float radialFacing = dot(restNormal.xz, radial)
                               / max(length(domeOut.xz), 0.45);
            outFacing = mix(radialFacing, dot(restNormal, domeOut), uIsCrown);
            backFacing = outFacing;

            float shoulderX = across / max(0.0001, uArchSection[${sectionSteps}].y);
            float shoulder = smoothstep(-1.52, -1.38, shoulderX) * (1.0 - smoothstep(-0.88, -0.78, shoulderX));
            float outerLip = smoothstep(0.921, 0.958, length(fromAxis) / uDomeOuterRadius);
            flankSlit = shoulder * outerLip * smoothstep(0.55, 0.65, dot(fromAxis, uGateForward) / uDomeOuterRadius)
                      * (1.0 - smoothstep(0.0054, 0.0175, abs(vBrickRest.y - uDomeCenter.y) / uDomeOuterRadius));
          }
          float cutWall = 1.0 - smoothstep(0.12, 0.73, outFacing);
          float backInner = (1.0 - smoothstep(-0.78, -0.34, backFacing)) * cutWall;
          float sideWall = clamp(cutWall - backInner, 0.0, 1.0);
          float outerFace = 1.0 - cutWall;

          // Wind packs broad streaks & painterly hand-carved frost mottling across each snow block.
          vec2 driftUv = vBrickUv * vec2(0.77, 0.49) + uWeathering * vec2(0.53, -0.31);
          vec2 macroPatchUv = (vBrickRest.xy * vec2(0.38, 0.46) + vBrickRest.zy * vec2(0.32, -0.26)) + uWeathering * vec2(0.41, 0.67);
          float windSnow = texture2D(uSnow02Diff, driftUv, 1.0).r;
          float macroPatch = texture2D(uSnow02Diff, macroPatchUv, 0.25).r;
          float fineSnow = texture2D(uSnow014Diff, vBrickUv * 1.48 + vec2(0.31, 0.17)).r;
          float transTex = texture2D(uSnow02Trans, vBrickUv * 1.25).r;
          float drift = smoothstep(0.22, 0.60, windSnow * 0.54 + macroPatch * 0.46 + 0.26 * (fineSnow - 0.43));
          float grain = 0.82 + 0.36 * (drift - 0.5);

          vec3 shadowIce = vec3(0.155, 0.165, 0.195) * uLookdevShadowGain;
          vec3 midIce    = vec3(0.285, 0.298, 0.335) * uLookdevMidGain;
          vec3 litSnow   = vec3(0.60, 0.61, 0.65) * uLookdevLitGain;
          float normLight = dot(normalize(vBrickNorm), normalize(vec3(0.84, 0.44, 0.12)));
          float macroRight = smoothstep(-0.12, 0.88, fromAxis.x / uDomeOuterRadius);
          float lightMix = clamp(normLight * 0.72 + macroRight * 0.44, -0.5, 1.0);

          vec3 col = mix(shadowIce, midIce, smoothstep(-0.46, 0.34, lightMix));
          col = mix(col, litSnow, smoothstep(0.14, 0.80, lightMix));
          col *= grain * mix(vec3(0.80, 0.85, 0.98), vec3(1.18, 1.14, 1.08), uWeathering);
          float height = (vBrickRest.y - uDomeCenter.y) / uDomeOuterRadius;
          float skyExposure = clamp(vBakedData.b / max(bakedAO, 0.12), 0.0, 1.0);
          // Macro hemisphere mask for sunlit upper-right snow-packed joints (independent of recessed side-wall normal!)
          float domeSunSide = smoothstep(-0.02, 0.64, fromAxis.x / uDomeOuterRadius) * smoothstep(-0.02, 0.58, height);
          float sunlitSeam = domeSunSide * (1.0 - tunnelWall) * (1.0 - 0.64 * uIsArch);
          float deposition = drift * mix(0.24, 1.0, smoothstep(-0.18, 0.46, height))
                           * (0.24 + 0.76 * max(skyExposure, 0.88 * macroRight));
          vec3 powder = mix(vec3(0.28, 0.31, 0.42), vec3(0.74, 0.76, 0.85), smoothstep(-0.06, 0.72, lightMix));
          col = mix(col, powder, 0.68 * deposition);
          col *= 1.0 + 0.46 * smoothstep(0.04, 0.68, lightMix);
          float aoFactor = mix(uLookdevAoFloor, 1.0, smoothstep(0.06, 0.92, bakedAO));
          // Sunlit upper-right snow blocks pack bright frost right into their joints instead of dark AO grooves.
          aoFactor = mix(aoFactor, max(aoFactor, 0.92), 0.86 * sunlitSeam);
          float crystals = 2.0 * smoothstep(0.30, 0.56, fineSnow) - 1.0;
          col *= aoFactor * (1.0 + mix(0.14, 0.07, smoothstep(0.03, 0.50, lightMix)) * crystals * uLookdevCrystalGain);
          float bakedFrostPatch = 0.5;
          ${useBakedBrick ? `
          vec3 bakedCol = texture2D(uBakedAlbedo, carvedUv).rgb;
          bakedFrostPatch = clamp(dot(bakedCol, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
          // Subtle compacted-snow density variation (velvet-matte packed snow, NOT rough rocky stone!)
          col = mix(col, col * mix(vec3(0.84, 0.86, 0.90), vec3(1.18, 1.20, 1.24), bakedCol), uLookdevBakedBlend);
          // Gentle powdery snow drift across face shoulders (clean compacted snow feel like Igloo Ref!)
          float faceFrost = smoothstep(0.52, 0.86, bakedFrostPatch * 0.58 + drift * 0.42)
                          * (0.24 + 0.76 * max(skyExposure, smoothstep(-0.22, 0.65, lightMix)));
          col = mix(col, mix(vec3(0.46, 0.51, 0.62), vec3(0.96, 0.98, 1.02), smoothstep(-0.10, 0.68, lightMix)), 0.28 * faceFrost * outerFace);
          ` : ''}

          // Organic noise-broken powdery frosted bevel shoulders across both sunlit and shaded ice blocks.
          float bevel = max(4.0 * outerFace * (1.0 - outerFace),
                            0.72 * smoothstep(0.38, 0.84, outFacing) * (1.0 - smoothstep(0.84, 0.988, outFacing)));
          float frostAoGate = mix(smoothstep(0.16, 0.84, bakedAO), 1.0, 0.88 * sunlitSeam);
          float dirFrostCatch = smoothstep(-0.18, 0.72, normLight * 0.62 + skyExposure * 0.45 + sunlitSeam * 0.72);
          float noisyEdge = smoothstep(0.20, 0.78, bakedFrostPatch * 0.54 + drift * 0.46);
          float edgeFrost = bevel * frostAoGate * mix(0.30, 1.0, noisyEdge) * (0.42 + 0.58 * dirFrostCatch);
          vec3 viewDirW = normalize(cameraPosition - vIceWorld);
          float grazingSheen = pow(1.0 - clamp(abs(dot(normalize(vBrickNorm), viewDirW)), 0.0, 1.0), 2.3)
                             * outerFace * (0.24 + 0.76 * noisyEdge) * (0.34 + 0.66 * smoothstep(-0.20, 0.70, lightMix));
          // Cool recessed crevices on left shadow flank; deep polar-slate tunnel throat; sunlit upper-right snow-packed joints.
          vec3 coolMortar = mix(vec3(0.064, 0.084, 0.138), vec3(0.068, 0.086, 0.136), tunnelWall);
          vec3 snowMortar = vec3(0.88, 0.93, 1.00);
          vec3 cutIceColor = mix(coolMortar, snowMortar, 0.90 * sunlitSeam) * uLookdevSeamLight;
          cutIceColor *= mix(mix(0.46, 1.00, bakedAO), 1.12, 0.88 * sunlitSeam) * mix(0.88, 1.10, grain);
          vec3 baseSurface = mix(cutIceColor, col, outerFace)
                           + vec3(0.36, 0.41, 0.50) * edgeFrost * uLookdevFrostGain
                           + vec3(0.26, 0.31, 0.40) * grazingSheen * uLookdevFrostGain;
          // During opening Masonry/Foot (#189) -> Descent (#285), freshly frozen bricks carry bright frosted ice albedo.
          float openingFrostFace = clamp(uFormedEdges * 1.45, 0.0, 1.0) * smoothstep(0.04, 0.38, rimDistance) * (1.0 - tunnelWall);
          diffuseColor.rgb = mix(baseSurface, mix(vec3(0.68, 0.74, 0.84), vec3(0.92, 0.95, 0.99), smoothstep(-0.20, 0.75, lightMix)), 0.44 * openingFrostFace);
        `)
        .replace('#include <roughnessmap_fragment>', /* glsl */ `
          #include <roughnessmap_fragment>
          ${useBakedBrick ? 'roughnessFactor = mix(roughnessFactor, clamp(bakedMapRough, 0.28, 0.94), uLookdevBakedBlend);' : ''}
          roughnessFactor = clamp(roughnessFactor + uLookdevRoughBias + 0.035 * (uWeathering - 0.5)
                                 + 0.055 * deposition * outerFace - 0.22 * edgeFrost - 0.14 * cutWall * uLift, 0.36, 0.92);
          // Keep outer front faces velvet-matte compacted snow (0.82..0.92) while rounded bevels stay softly frosted.
          roughnessFactor = max(roughnessFactor, mix(0.46, 0.82, outerFace * (1.0 - 0.30 * edgeFrost)));
        `)
        .replace('#include <emissivemap_fragment>', /* glsl */ `
          #include <emissivemap_fragment>
          if (uRevealRim + uCrownFlash + uFormedEdges > 0.0) {
            float rd = rimDistance * 3.7;
            float scanBand = exp(-rd * rd) * uRevealRim * 2.45;
            float crownBurst = uCrownFlash * 3.20 * (1.0 - smoothstep(0.30, 1.60, rimDistance)) + uFormedEdges * (.18 + .84 * smoothstep(-.18,.8,normLight));
            totalEmissiveRadiance += vec3(0.96, 0.985, 1.0) * (scanBand + crownBurst);

            // Behind the scan, only the rounded turn into a joint keeps the light.
            float seam = smoothstep(0.30, 0.89, bevel);
            float seamCatch = 0.56 + 0.44 * max(skyExposure, max(0.0, normLight));
            float formedWave = smoothstep(0.05, 0.42, rimDistance) * uFormedEdges;
            totalEmissiveRadiance += vec3(0.91, 0.97, 1.0) * (1.55 * seam * seamCatch * formedWave);
          }

          // Subtle ignition pulse
          totalEmissiveRadiance += vec3(0.14, 0.20, 0.30) * uFlare * 0.18;

          // A short scattering path on the convex roll & joint softens the shadow into translucent packed snow.
          float thinIce = 1.0 - smoothstep(0.18, 0.72, bakedThick);
          float bevelFeather = 1.0 - smoothstep(0.16, 0.56, outFacing);
          float innerGlowGate = 1.0 - smoothstep(0.04, 0.69, outerFace);
          float glowState = max(uLift, uGlowTrail);
          float seamBounce = (0.52 * edgeFrost + 0.38 * sideWall * (1.0 - tunnelWall)) * (0.48 + 0.52 * thinIce);
          totalEmissiveRadiance += vec3(0.048, 0.068, 0.102) * seamBounce * uGateGlow * uLookdevSssGain;
          // Clean calm-trough seams at rest (no artificial white-outline overfitting; crisp light wakes strictly during pulse/hover).
          float globalRest = 1.0 - smoothstep(0.05, 0.35, uHoverStrength);
          float restSeamCore = smoothstep(0.22, 0.86, 0.42 * bevel + 0.75 * sideWall);
          totalEmissiveRadiance += vec3(0.16, 0.20, 0.26) * sunlitSeam * restSeamCore * uGateGlow;
          float domeSeamHeight = mix(smoothstep(0.16, 0.64, height), 0.70, uIsArch) * (1.0 - tunnelWall);
          float restMortarPeep = smoothstep(0.32, 0.86, 0.86 * sideWall + 0.20 * bevel) * domeSeamHeight * (1.0 - 0.96 * outerFace);
          totalEmissiveRadiance += vec3(0.10, 0.13, 0.18) * restMortarPeep * (0.80 + 0.50 * thinIce) * uGateGlow;
          // Retreating scroll-pullback seam luminescence (driven when main.js lifts uSeamBoost > 1.88 during scroll)
          float scrollSeam = max(0.0, uSeamBoost - 1.88) * (0.62 * sideWall + 0.38 * smoothstep(0.32, 0.88, bevel)) * (1.0 - 0.75 * tunnelWall);
          totalEmissiveRadiance += vec3(0.68, 0.80, 0.96) * scrollSeam * uGateGlow;
          // Subtle icy silver contour along lifted brick outer chamfers during active hover
          totalEmissiveRadiance += vec3(0.18, 0.24, 0.34) * bevel * outerFace * smoothstep(0.10, 0.50, uLift) * uGateGlow;

          float exposed = 0.0;
          if (uGateGlow > 0.0) {
            // Sample one continuous animated ice-light volume inside the hollow cavity.
            // Moving the cursor or lifting bricks sweeps living caustic light across inner walls & cut bevels.
            vec3 posShelter = (uWorldToShelter * vec4(vIceWorld, 1.0)).xyz;
            vec3 p = (posShelter - uDomeCenter) / uDomeOuterRadius;
            float undercurrent = sin(dot(p, vec3(-3.7, 5.2, 2.8)) + 0.72 * uTime);
            float auroraWave = 0.5 + 0.5 * sin(p.y * 5.8 - uTime * 1.15 + 1.4 * sin(p.x * 3.1 - p.z * 2.7 + 0.52 * uTime));
            float flow = 0.45 + 0.28 * sin(dot(p, vec3(4.3, 3.8, -5.1)) - 1.08 * uTime + 0.88 * undercurrent)
                             + 0.17 * undercurrent + 0.20 * auroraWave;
            float coreWave = flow;
            float prox = 0.0;
            float coreEnergy = 0.0;
            if (uHoverStrength > 0.0) {
              vec3 toHover = (mat3(uWorldToShelter) * (vIceWorld - uHoverWorld)) / uDomeOuterRadius;
              float depth = dot(toHover, uHoverRay);
              vec3 offRay = toHover - depth * uHoverRay;
              prox = exp(-3.4 * dot(toHover, toHover)) * uHoverStrength;
              float throughGap = smoothstep(0.14, 0.75, depth) * exp(-4.2 * dot(offRay, offRay))
                               * min(uDomeHover, uHoverStrength) * (1.0 - uIsArch);
              coreEnergy = max(prox, throughGap);
              coreWave = 0.5 + 0.5 * sin(9.6 * length(toHover) - 2.35 * uTime + 0.65 * undercurrent);
            }
            if (uIdleStrength > 0.001) {
              vec3 toIdle = (mat3(uWorldToShelter) * (vIceWorld - uIdleFocusWorld)) / uDomeOuterRadius;
              float idleProx = exp(-1.50 * dot(toIdle, toIdle)) * uIdleStrength * (1.0 - 0.25 * uIsArch);
              coreEnergy = max(coreEnergy, idleProx * 2.75);
              // Crisp Igloo.inc-style breathing seam laser pulse along joints without exploding brick geometry
              float idleSeamMask = smoothstep(0.16, 0.76, 0.88 * sideWall + 0.42 * bevel) * (1.0 - 0.88 * outerFace) * (1.0 - tunnelWall);
              totalEmissiveRadiance += vec3(1.38, 1.44, 1.54) * idleSeamMask * idleProx * 2.95 * uGateGlow;
            }
            float shimmer = clamp(mix(flow, coreWave, 0.68 * coreEnergy), 0.0, 1.35);
            float brickLiftGlow = smoothstep(0.015, 0.42, glowState);
            float domeLift = brickLiftGlow * mix(1.0, 0.88, uIsArch);
            exposed = max(domeLift, smoothstep(0.015, 0.62, max(glowState, 0.68 * prox * (1.0 - uIsArch))));

            // Fast Subsurface Scattering from the hollow ice core through beveled edges (no hard outFacing cutoff).
            vec3 innerLightLocal = normalize(uDomeCenter - posShelter);
            vec3 normLocal = normalize(mat3(uWorldToShelter) * normalize(vBrickNorm));
            vec3 viewLocal = normalize(mat3(uWorldToShelter) * viewDirW);
            vec3 ltLight = normalize(innerLightLocal + normLocal * 0.42);
            float ltDot = pow(clamp(dot(viewLocal, -ltLight), 0.0, 1.0), 2.6);
            float sss = (ltDot * 0.65 + 0.35 * thinIce) * bevelFeather * glowState;

          // Depth-graded hollow cavity radiance: truly hollow igloo — opposite bricks' inner faces
          // and lifted cut walls catch crisp glacial white-blue light through opened gaps (no solid inner ball!).
          float cavityDepth = 1.0 - smoothstep(0.42, 1.04, length(p.xz));
          float lowerInterior = 1.0 - smoothstep(0.72, 1.85, vBrickRest.y);
          float seatedBase = mix(0.06, 0.14, sunlitSeam) * (1.0 - uIsArch) * mix(1.0, 0.08, lowerInterior);
          float seatedRestBoost = mix(0.04, 0.10, sunlitSeam) * (1.0 - 0.65 * uIsArch) * mix(1.0, 0.05, lowerInterior) * globalRest;
          float seatedIce = seatedBase + seatedRestBoost;
          float backGlow = backInner * seatedIce;
          float sideGlow = 0.0;
          if (exposed + coreEnergy + sss > 0.0) {
            float scatter = 0.42 * smoothstep(0.54, 0.78, transTex) + 0.34 * smoothstep(-0.60, 0.75, normLight)
                          + 0.24 * drift;
            // Keep lower base/portal body restrained during hover (avoid base_portal washout) while boosting upper crown radiance
            float hoverHeightProfile = mix(0.76, 1.38, smoothstep(0.28, 0.85, height));
            float crownBoost = mix(1.0, hoverHeightProfile, smoothstep(0.12, 0.65, uHoverStrength));
            float cutIce = mix(1.38, 2.18, scatter) * (1.02 + 0.28 * cavityDepth) * mix(1.0, 1.32, uIsArch) * crownBoost;
            float rearReveal = max(exposed, 0.95 * coreEnergy);
            float innerSeamRelief = mix(0.84, 1.22, smoothstep(0.16, 0.85, bakedAO));
            float archLiftMask = smoothstep(0.16, 0.44, uLift);
            float tunnelSoften = mix(1.0 - 0.88 * tunnelWall, 1.0 - 0.72 * tunnelWall, archLiftMask);
            backGlow = backInner * mix(seatedIce, cutIce * 1.18 * innerSeamRelief, rearReveal) * tunnelSoften;
              float cutLip = bevelFeather * (1.0 - cutWall) * innerGlowGate;
              float liftedBevelHalo = 0.56 * bevelFeather * innerGlowGate * domeLift * tunnelSoften;
              float sssGlow = 0.66 * sss * innerGlowGate * mix(1.0 - 0.86 * tunnelWall, 1.0 - 0.68 * tunnelWall, archLiftMask) * uLookdevSssGain;
              sideGlow = cutIce * (sideWall * exposed * mix(tunnelSoften, 1.0, 0.55 * uIsArch * (1.0 - tunnelWall)) + 0.58 * cutLip * domeLift * tunnelSoften + liftedBevelHalo * 0.44) + sssGlow;
            }
            float iceGlow = (backGlow + sideGlow) * (0.84 + 0.46 * shimmer + 0.28 * coreEnergy * coreWave);

            float seamPulse = 0.5 + 0.33 * sin(2.8 * seamPath - 0.92 * uTime + 0.48 * undercurrent)
                                  + 0.17 * sin(1.3 * seamPath + 0.42 * uTime);
            float archRestScale = mix(0.26, 1.58, smoothstep(0.02, 0.40, glowState));
            float rimGlow = max(archRestScale * archRim, mix(0.16, 0.78, smoothstep(0.04, 0.40, glowState)) * uSeamBoost * flankSlit)
                          * (0.88 + 0.22 * seamPulse + 0.16 * coreEnergy * coreWave);
            float trailCool = mix(0.45, 1.0, smoothstep(0.03, 0.52, max(glowState, coreEnergy)));
            float tintMix = clamp(mix(shimmer * 0.60 + 0.24 * coreEnergy * coreWave, seamPulse * 0.66, smoothstep(-0.08, 0.08, rimGlow - iceGlow)) * mix(0.60, 1.0, trailCool), 0.0, 1.0);
            vec3 iceTint = mix(vec3(0.76, 0.89, 1.08), vec3(1.06, 1.12, 1.20), tintMix);
            float rawGlow = max(iceGlow, rimGlow * mix(0.28, 1.0, innerGlowGate));
            float upperCrownCap = mix(1.56, 2.18, smoothstep(0.30, 0.85, height));
            float activeDrive = max(smoothstep(0.12, 0.60, uHoverStrength), smoothstep(0.28, 0.88, glowState));
            float activeGlowCap = mix(1.48, upperCrownCap, activeDrive);
            float shapedGlow = activeGlowCap * (rawGlow / (rawGlow + 0.72));
            totalEmissiveRadiance += iceTint * shapedGlow * uGateGlow * mix(0.008, 1.0, innerGlowGate);
          }
        `)
        .replace('#include <opaque_fragment>', layered?stratified:snowLight)
        .replace('#include <aomap_fragment>', /* glsl */ `
          #include <aomap_fragment>
          // The baked contact value also occludes environment reflections inside a seated joint.
          float contact = cutWall * (1.0 - exposed) * (1.0 - bakedAO);
          reflectedLight.indirectSpecular *= 1.0 - 0.48 * contact;
          reflectedLight.directSpecular *= 1.0 - 0.42 * contact;
        `);
    };
    brickMat.customProgramCacheKey = () => options.strata && child.geometry.attributes.edgeData ? (useSingleBakedOverride ? 'frostline-strata-baked' : originalSnow ? 'frostline-strata' : 'frostline-firn') : (
      useSingleBakedOverride
        ? 'frostline-v2-sculpted-brick-override'
        : (useBakedBrick ? 'frostline-v2-sculpted-brick-baked' : 'frostline-v2-sculpted-brick')
    );
    child.material = brickMat;

    const restQuat = child.quaternion.clone();
    const radialDir = child.userData.radialDir
      ? new THREE.Vector3().fromArray(child.userData.radialDir).transformDirection(child.parent.matrixWorld)
      : new THREE.Vector3().subVectors(restCenter, shape.center).normalize();
    // Prevent archway voussoirs from clipping backward into the dome or into adjacent wedges on lift/tilt:
    // bias arch lift outward along the entrance forward vector and restrain tilt/stroke near the arch junction.
    const gateForward3 = new THREE.Vector3(shape.forward.x, 0, shape.forward.y);
    const fromDomeCenter = new THREE.Vector3().subVectors(restCenter, shape.center);
    const acrossCenter = (restCenter.x - shape.origin.x) * shape.across.x + (restCenter.z - shape.origin.z) * shape.across.y;
    const nearArchJunction = !isArch
      && (fromDomeCenter.x * shape.forward.x + fromDomeCenter.z * shape.forward.y) > shape.radius * kinematics.nearJunc.forwardFactor
      && restCenter.y < shape.origin.y + (shape.archSections?.[Math.floor(sectionSteps / 2)]?.y ?? 1.8) + 0.55;
    const behindArch = nearArchJunction
      && (fromDomeCenter.x * shape.forward.x + fromDomeCenter.z * shape.forward.y) > shape.radius * kinematics.nearJunc.behindForwardFactor
      && Math.abs(acrossCenter) < kinematics.nearJunc.behindAcrossMax;
    // Bias arch extraction cleanly forward+slightly upward out of the portal socket so arch voussoirs
    // NEVER clip the dome collar or flat pier tops at ANY intermediate lift (0..1); diverge dome collar bricks away.
    const upDir = new THREE.Vector3(0, 1, 0);
    if (isArch) {
      // Fan arch voussoirs radially upward & sideways around the portal rather than translating straight at camera
      radialDir.addScaledVector(gateForward3, kinematics.archExtraction.forwardBias);
      radialDir.y += (child.name.endsWith('_00') || child.name.endsWith('_04'))
        ? kinematics.archExtraction.haunchUpBias
        : kinematics.archExtraction.voussoirUpBias;
      radialDir.normalize();
    } else if (behindArch) {
      radialDir.lerp(upDir, kinematics.nearJunc.behindLerpUp ?? 0.64).normalize();
    } else if (nearArchJunction) {
      radialDir.lerp(upDir, Number(child.userData.course || 0) === 2 ? kinematics.nearJunc.lerpUp2 : kinematics.nearJunc.lerpUpHigh).normalize();
    }
    const movable = Number(child.userData.movable || 0) === 1;
    const course = Number(child.userData.course || 0);
    if (!isArch && course >= kinematics.crownPetal.minCourse) {
      // Fan cap blocks radially outward before projecting localDisplacement so they open like petals instead of flattening
      const horiz = Math.hypot(radialDir.x, radialDir.z);
      const outX = radialDir.x || (restCenter.x - shape.center.x);
      const outZ = radialDir.z || (restCenter.z - shape.center.z);
      const outLen = Math.hypot(outX, outZ) || 1;
      if (horiz < kinematics.crownPetal.horizMax) {
        const outScale = course === 5 ? kinematics.crownPetal.outScale5 : kinematics.crownPetal.outScale4;
        radialDir.x += (outX / outLen) * outScale;
        radialDir.z += (outZ / outLen) * outScale;
        radialDir.normalize();
      }
    }
    // Keep the direction between the two radial cuts of each curved bed.
    if(options.petals && !isArch && course>=1){
      const lat=[0,.026,.182,.465,.808,1.29][course];
      radialDir.copy(restCenter).sub(shape.center);
      radialDir.y=0;
      radialDir.normalize().multiplyScalar(Math.cos(lat));
      radialDir.y=Math.sin(lat);
    }
    const inverseParent = child.parent.matrixWorld.clone().invert();
    const invParentMat3 = new THREE.Matrix3().setFromMatrix4(inverseParent);
    const localDisplacement = radialDir.clone().applyMatrix3(invParentMat3);
    // Orthogonal local trajectory basis so each brick follows its own curved 3D arc once clear of its joint
    const worldTangent = new THREE.Vector3(-radialDir.z, 0, radialDir.x);
    if (worldTangent.lengthSq() < 1e-4) worldTangent.set(1, 0, 0);
    worldTangent.normalize();
    const worldUpArc = new THREE.Vector3().crossVectors(worldTangent, radialDir).normalize();
    const localTangent = worldTangent.clone().applyMatrix3(invParentMat3).normalize();
    const localUpArc = worldUpArc.clone().applyMatrix3(invParentMat3).normalize();
    // Organic 3D crystal tumble biased forward-sideways (avoid tipping upper cap edges flat/backward away from camera)
    const tumbleYaw = (weathering - 0.5) * kinematics.tiltAxis.yawSpan;
    const tumblePitch = (((brickId * 37) % 100) / 100 - 0.5) * kinematics.tiltAxis.pitchSpan;
    const tiltAxis = new THREE.Vector3(
      radialDir.z * kinematics.tiltAxis.radialWeight + tumblePitch * kinematics.tiltAxis.pitchWeightX,
      kinematics.tiltAxis.yawMult * tumbleYaw,
      -radialDir.x * kinematics.tiltAxis.radialWeight + tumblePitch * kinematics.tiltAxis.pitchWeightZ,
    )
      .normalize()
      .transformDirection(inverseParent);
    const courseKey = String(course <= 1 ? 1 : Math.min(5, course));
    // Independent per-brick personality hashes so lift, tilt direction/amount, hover sensitivity,
    // and spring inertia vary independently across neighboring bricks (no uniform rubber-sheet wave).
    const hLift = (((brickId * 2654435761) >>> 0) % 1000) / 1000;
    const hTilt = ((((brickId + 17) * 1597334677) >>> 0) % 1000) / 1000;
    const hSpeed = ((((brickId + 41) * 2246822519) >>> 0) % 1000) / 1000;
    const hSens = ((((brickId + 73) * 3266489917) >>> 0) % 1000) / 1000;
    const hArcSide = ((((brickId + 109) * 374761393) >>> 0) % 1000) / 1000;
    const hArcUp = ((((brickId + 149) * 668265263) >>> 0) % 1000) / 1000;
    const courseArcMult = isArch ? 0.42 : (nearArchJunction ? 0.36 : (course <= 1 ? 0.55 : (course >= 4 ? 1.05 : 0.85)));
    const courseLiftMult = kinematics.courseLiftBase[courseKey]
      * (kinematics.courseLiftWeather.base + kinematics.courseLiftWeather.span * hLift);
    const courseTiltMult = kinematics.courseTiltMult[courseKey];
    const courseRollMult = kinematics.courseRollMult[courseKey];
    const portalStrokeScale = kinematics.portalStrokeScale;
    // Secondary orthogonal wobble axis gives each floating block organic zero-G roll once clear of its joint
    const rollAxis = new THREE.Vector3(radialDir.x, radialDir.y, radialDir.z).normalize().transformDirection(inverseParent);
    // ~24% of dome bricks stay nearly level (like Igloo's #24), while others fan outward with varied tilt & distinct left/right roll
    const tiltStrength = hTilt > 0.36 && hTilt < 0.60 ? (0.18 + 0.22 * ((hTilt - 0.36) / 0.24)) : (0.64 + 0.44 * ((hTilt * 1.73) % 1));

    const isHaunch = child.name.endsWith('_00') || child.name.endsWith('_04');
    const inertia=movable ? Math.sqrt(massRatio(child.geometry)) : 1;
    // The key crosses the dome from +X. These weights follow the masonry
    // in shelter space, not its current projection or the camera azimuth.
    const side = fromDomeCenter.x / shape.radius;
    const high = THREE.MathUtils.smoothstep(fromDomeCenter.y / shape.radius,.39,.81);
    const entry = {
      mesh: child,
      uCutGain, high, cutContact, rise:0, load:0,
      shadeSide: 1-THREE.MathUtils.smoothstep(side,-.62,-.08),
      sunSide: THREE.MathUtils.smoothstep(side,.12,.53)*(1-high*.80),
      id: brickId,
      archSpan:isArch && movable ? 1-Number(child.name.slice(-2))*.5 : 0,
      course,
      code: 12 + ((brickId * 19) % 83),
      weathering,
      hLift,
      hTilt,
      hSpeed,
      hSens,
      hoverSigmaScale: 0.78 + 0.46 * hSens,
      hoverGain: 0.82 + 0.36 * hLift,
      hoverDeadzone: 0.06 * ((hSens * 1.91) % 1),
      riseOmega: 4.8 + 3.4 * hSpeed,
      fallOmega: 2.2 + 1.45 * (((hSpeed * 1.618) + 0.27) % 1),
      holdDuration: 0.05 + 0.11 * (((hLift * 1.37) + 0.19) % 1),
      bobFreq: 1.05 + 0.65 * hSens,
      bobAmp: 0.050 + 0.055 * hLift,
      movable,
      isArch,
      nearArchJunction,
      behindArch,
      restPos,
      restCenter,
      restQuat,
      radialDir,
      // Outward from the actual dome, even for a nearly vertical cap normal.
      freeAxis:new THREE.Vector3(restCenter.x-shape.center.x,0,restCenter.z-shape.center.z)
        .normalize().applyMatrix3(invParentMat3),
      localDisplacement,
      localTangent,
      localUpArc,
      arcSide: (hArcSide * 2 - 1) * 0.085 * shape.radius * courseArcMult,
      arcUp: (hArcUp * 1.45 - 0.35) * 0.070 * shape.radius * courseArcMult,
      arcHyst: ((brickId % 2 === 0 ? 1 : -1) * (0.018 + 0.020 * hSens)) * shape.radius * courseArcMult,
      tiltAxis,
      rollAxis,
      liftScale: isArch
        ? (isHaunch ? kinematics.archLiftScale.haunch : kinematics.archLiftScale.voussoir) * portalStrokeScale * (0.94 + 0.12 * hLift)
        : (behindArch
          ? (course <= 1 ? kinematics.behindArchLiftScale['1'] : kinematics.behindArchLiftScale.high) * portalStrokeScale * (0.95 + 0.10 * hLift)
          : (nearArchJunction ? (course <= 1 ? kinematics.nearJuncLiftScale['1'] : kinematics.nearJuncLiftScale.high) * portalStrokeScale * (0.95 + 0.10 * hLift) : courseLiftMult)),
      maxTilt: isArch
        ? (isHaunch
          ? (kinematics.archMaxTilt.haunchBase + kinematics.archMaxTilt.haunchWeather * hTilt)
          : (kinematics.archMaxTilt.voussoirBase + kinematics.archMaxTilt.voussoirWeather * hTilt)) * (0.55 + 0.50 * ((hTilt * 1.73) % 1))
        : (nearArchJunction ? (kinematics.juncMaxTilt.base + kinematics.juncMaxTilt.weather * hTilt) * (0.55 + 0.45 * hTilt)
          : (kinematics.domeMaxTilt.base + kinematics.domeMaxTilt.weather * weathering) * courseTiltMult * tiltStrength),
      maxRoll: isArch
        ? (isHaunch
          ? ((brickId % 2 === 0 ? 1 : -1) * kinematics.archMaxRoll.haunch) : ((brickId % 2 === 0 ? 1 : -1) * (kinematics.archMaxRoll.voussoirBase + kinematics.archMaxRoll.voussoirWeather * hTilt)))
        : (nearArchJunction ? ((brickId % 2 === 0 ? 1 : -1) * kinematics.juncMaxTilt.roll)
          : (((hTilt * 3.1) % 1 < 0.5 ? 1 : -1) * (kinematics.domeMaxRoll.base + kinematics.domeMaxRoll.weather * hSens) * courseRollMult * (hTilt > 0.36 && hTilt < 0.56 ? 0.12 : 1.0))),
      cursorBias: 0,
      frequency: (isArch?5.25:4.86)*(.92+.16*hSpeed)/inertia,
      pressure: 0, pressureRate: 0, preload: 0,
      slip: 0, slide: 0, slideRate: 0, pickup: 1,
      loadRate: (isArch?16.8:8.9)/inertia,
      swayPhase: (2.3 * (restCenter.x - shape.center.x) + 1.5 * (restCenter.z - shape.center.z)
        + restCenter.y - shape.center.y) / shape.radius + 0.45 * weathering,
      lowerSupports: [],
      targetLift: 0,
      hoverComponent: 0,
      drive: 0,
      holdValue: 0,
      holdTimer: 0,
      lift: 0,
      liftVel: 0,
      glowTrail: 0,
      tiltAngle: 0,
      tiltVel: 0,
      rollAngle: 0,
      rollVel: 0,
      uLift, joints, 
      bedTransform: movable ? new THREE.Matrix4() : null,
      inverseBind: movable ? restMatrix.clone().invert() : null,
      uGlowTrail,
    };
    bricks.push(entry);
    if (!movable) fixedOccluders.push(child);
  });

  // Build physical upward buoyancy graph: when a lower dome course lifts, the overhanging course
  // immediately above buoys along a distance-attenuated threshold so no lower brick clips upward
  // while breaking whole-dome accordion synchronization.
  const movableDomeSorted = bricks
    .filter((b) => b.movable && !b.isArch)
    .sort((a, b) => a.course - b.course);
  const brickAzim = (b) => Math.atan2(-(b.restCenter.z - shape.center.z), b.restCenter.x - shape.center.x);
  const threshByCourse = kinematics.threshByCourse;
  const activeThreshByCourse = kinematics.activeThreshByCourse;
  const weightByCourse = kinematics.weightByCourse;
  const safeByCourse = kinematics.safeByCourse;
  for (const upper of movableDomeSorted) {
    if (upper.course <= 1) continue;
    const au = brickAzim(upper);
    const thresh = threshByCourse[upper.course] ?? 0.72;
    const activeThresh = activeThreshByCourse[upper.course] ?? 0.40;
    const [wHigh, wLow] = weightByCourse[upper.course] ?? [0.32, 0.24];
    const [sHigh, sLow] = safeByCourse[upper.course] ?? [0.74, 0.68];
    for (const lower of movableDomeSorted) {
      if (lower.course !== upper.course - 1) continue;
      let diff = ((au - brickAzim(lower) + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      if (Math.abs(diff) < thresh) {
        const absDiff = Math.abs(diff);
        const tActive = THREE.MathUtils.smoothstep(absDiff, activeThresh * 0.45, activeThresh);
        const weight = absDiff < activeThresh ? (wHigh - (wHigh - wLow) * tActive) : 0;
        const tEdge = THREE.MathUtils.smoothstep(absDiff, thresh * 0.45, thresh);
        let safeRatio = sHigh - (sHigh - sLow) * tEdge;
        if (upper.mesh.name === 'brick_c2_01' && lower.mesh.name === 'brick_c1_01') {
          safeRatio = Math.max(safeRatio, 0.94);
        }
        if (lower.nearArchJunction && (upper.course === 2 || upper.course === 3)) {
          safeRatio = Math.max(safeRatio, 0.97);
        }
        upper.lowerSupports.push({ lower, weight, safeRatio });
      }
    }
  }

  // Forward clearance links: when near-arch collar dome bricks lift, adjacent movable arch voussoirs
  // gently buoy forward-upward ahead of them (matches build_igloo_scene.py archCollarSafeRatio = 0.52).
  const movableArch = bricks.filter((b) => b.movable && b.isArch);
  // A shared rigid map for each neighbour. The plane through the stone's
  // pivot separates its two radial beds, with fixed springers at both ends.
  const ordered=[...movableArch].sort((a,b)=>a.archSpan-b.archSpan);
  ordered.forEach((b,i)=>{
    const l=ordered[i-1],r=ordered[i+1];
    if(l)b.joints.uLeftBed.value=l.bedTransform;
    if(r)b.joints.uRightBed.value=r.bedTransform;
    const axis=new THREE.Vector3().subVectors((r||b).restCenter,(l||b).restCenter).normalize();
    b.joints.uCutPlane.value.set(axis.x,axis.y,axis.z,-axis.dot(b.restCenter));
  });
  // The upper and lower joints of a staggered course see different neighbours.
  // Approximate each bed by the closest supporting block; end faces use
  // the next brick around the same ring. Fixed supports retain identity.
  const dome=bricks.filter(b=>!b.isArch);
  for(const b of dome) {
    const tangent=new THREE.Vector3(b.restCenter.z-shape.center.z,0,shape.center.x-b.restCenter.x).normalize();
    const dist=c=>c.restCenter.distanceToSquared(b.restCenter);
    const closest=(slot,dc,side=0)=>{
      const n=dome.filter(c=>c!==b&&c.course===b.course+dc&&(!side||
        side*(tangent.dot(c.restCenter)-tangent.dot(b.restCenter))>0))
        .sort((a,c)=>dist(a)-dist(c))[0];
      if(n?.movable&&dist(n)<6.25)b.joints[slot].value=n.bedTransform;
    };
    closest('uLower',-1);closest('uHigher',1);
    closest('uLeftBed',0,-1);closest('uRightBed',0,1);
    b.joints.uCutPlane.value.set(tangent.x,0,tangent.z,-tangent.dot(b.restCenter));
  }
  const articulated=bricks.filter(b=>b.movable);
  function updateJoints(){
    for(const b of articulated){
      b.mesh.updateMatrix();
      b.bedTransform.multiplyMatrices(b.mesh.parent.matrix,b.mesh.matrix).multiply(b.inverseBind);
    }
  }
  const collarDome = movableDomeSorted.filter((b) => b.nearArchJunction);
  const archCollarLinks = movableArch.map((archBrick) => ({
    arch: archBrick,
    collars: collarDome.filter((c) => c.restCenter.distanceTo(archBrick.restCenter) < 1.85),
  }));

  geometryWelds.clear();
  const pickMaterial = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  const pickDomeGeo = shape.pickPoints.length ? new THREE.LatheGeometry(shape.pickPoints, 96) : new THREE.BufferGeometry();
  const pickDomeMesh = new THREE.Mesh(pickDomeGeo, pickMaterial);
  pickDomeMesh.name = 'pick_dome';
  pickDomeMesh.position.set(shape.center.x, 0, shape.center.z);
  const movablePickSet = new Set();
  if (shape.pickPoints.length) movablePickSet.add(pickDomeMesh);
  const pickArch = shape.hasArch && shape.archSections
    ? new THREE.Mesh(archPickGeometry(shape), pickMaterial)
    : null;
  if (pickArch) {
    pickArch.name = 'pick_arch';
    movablePickSet.add(pickArch);
    // Remove only the gate socket on the entrance side. Rays through its aperture
    // can hit real masonry on the opposite side, including the fixed bottom course.
    const local = new THREE.Vector3();
    const worldToRest = new THREE.Matrix4();
    const domeHits = [];
    pickDomeMesh.raycast = function (ray, hits) {
      domeHits.length = 0;
      THREE.Mesh.prototype.raycast.call(this, ray, domeHits);
      worldToRest.copy(group.matrixWorld).invert();
      for (const hit of domeHits) {
        local.copy(hit.point).applyMatrix4(worldToRest).sub(shape.origin);
        const across = local.x * shape.across.x + local.z * shape.across.y;
        const along = local.x * shape.forward.x + local.z * shape.forward.y - shape.mouthSkew * across;
        const rise = Math.max(0, local.y);
        const bin = Math.atan2(rise, across) * sectionSteps / Math.PI;
        const k = Math.min(sectionSteps - 1, Math.floor(bin));
        const a = shape.archSections[k], b = shape.archSections[k + 1];
        if (along >= THREE.MathUtils.lerp(a.z, b.z, bin - k) &&
            Math.hypot(across, rise) < THREE.MathUtils.lerp(a.y, b.y, bin - k)) continue;
        hits.push(hit);
      }
    };
  }
  const rayTargets = [...fixedOccluders, ...movablePickSet];

  // Opening WHITE GLOWING SOLID wireframe mesh (brighter than scan light; stays visible until full materialization!)
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePositions, 3));
  wireGeo.setAttribute('aLineDist', new THREE.Float32BufferAttribute(wireDists, 1));
  wireGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(wirePhases, 1));
  wireGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(wireSeeds, 1));
  const wireOpening = { value: 0 };
  group.userData.frostlineOpening = wireOpening;
  const wireMat = new THREE.ShaderMaterial({
    uniforms: { uOpening: wireOpening, uWireLight: wireLight, uTime: sharedUniforms.uTime },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aLineDist;
      attribute float aPhase;
      attribute float aSeed;
      varying float vPhase;
      varying float vSeed;
      varying float vLineDist;
      void main() {
        vPhase = aPhase;
        vSeed = aSeed;
        vLineDist = aLineDist;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpening;
      uniform float uWireLight;
      uniform float uTime;
      varying float vPhase;
      varying float vSeed;
      varying float vLineDist;
      void main() {
        // High-contrast directional traveling pulse racing along each brick contour edge.
        float appear = smoothstep(0.0, 0.08, uOpening - vPhase);
        float vanish = 1.0 - smoothstep(0.625, 0.735, uOpening);
        float tClock = uTime > 0.0 ? uTime : uOpening * 7.8;
        float pulseCoord = fract(vLineDist * 0.85 - tClock * 1.18 + vSeed * 3.17);
        float head = smoothstep(0.0, 0.10, pulseCoord) * exp(-max(0.0, pulseCoord - 0.10) * 5.2);
        float travelWave = 0.70 + 1.1 * head;
        float alpha = uWireLight * appear * vanish * min(1.35, travelWave * 0.16);
        if (alpha < 0.005) discard;
        vec3 col = mix(vec3(0.95, 1.06, 1.24), vec3(1.95, 2.12, 2.38), clamp(head * 1.35, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const wires = new THREE.LineSegments(wireGeo, wireMat);
  wires.renderOrder = 2;

  // Opening swirling sparks mesh
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.Float32BufferAttribute(sparkPositions, 3));
  sparkGeo.setAttribute('aStart', new THREE.Float32BufferAttribute(sparkStarts, 3));
  sparkGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(sparkPhases, 1));
  sparkGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(sparkSeeds, 1));
  const sparkMat = new THREE.ShaderMaterial({
    uniforms: { uAssembly: progress, uPixelRatio: pixelRatio, uWireLight: wireLight },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aStart;
      attribute float aPhase;
      attribute float aSeed;
      uniform float uAssembly;
      uniform float uPixelRatio;
      varying float vOpacity;
      varying float vSeed;
      void main() {
        float age = uAssembly - aPhase;
        float travel = smoothstep(-0.18, 0.045 + aSeed * 0.035, age);
        float curve = (1.0 - travel) * (0.42 + aSeed * 0.62);
        vec3 current = mix(aStart, position, travel);
        current.xz = mat2(cos(curve), sin(curve), -sin(curve), cos(curve)) * current.xz;
        vOpacity = smoothstep(-0.18, -0.095, age) * (1.0 - smoothstep(0.02, 0.13, age));
        vSeed = aSeed;
        vec4 mv = modelViewMatrix * vec4(current, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uPixelRatio * clamp((16.0 + 32.0 * aSeed) / max(-mv.z, 1.0), 1.0, 6.5);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uWireLight;
      varying float vOpacity;
      varying float vSeed;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float soft = 1.0 - smoothstep(0.06, 1.0, r);
        vec3 hue = mix(vec3(0.46, 0.74, 1.0), vec3(0.95, 0.98, 1.0), vSeed);
        gl_FragColor = vec4(hue, uWireLight * soft * vOpacity * (0.36 + vSeed * 0.52));
      }
    `,
  });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.renderOrder = 3;

  group.add(brickGroup, pickDomeMesh, wires, sparks);
  if (pickArch) group.add(pickArch);
  group.updateMatrixWorld(true);

  // Hover state
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  let mouseField=false;
  const hoverWorldTarget = new THREE.Vector3();
  const hoverWorldSmooth = new THREE.Vector3();
  const hoverWorldVelocity = new THREE.Vector3();
  const cursorStep = new THREE.Vector3();
  const worldToLocalVelocity = new THREE.Matrix3();
  const wakeDirection = new THREE.Vector3();
  const wakeOffset = new THREE.Vector3();
  const hoverLocal = new THREE.Vector3();
  const eyeLocal = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const rayDirection = geometryUniforms.uHoverRay.value;
  const hits = [];
  const tmpQuat = new THREE.Quaternion();
  const tmpRollQuat = new THREE.Quaternion();
  const tmpProj = new THREE.Vector3();
  const tmpToEye = new THREE.Vector3();
  let hoverStrengthSmooth = 0;
  let glowTrailMax = 0;
  let hoverGlowTrailMax = 0;
  let idleGlowMax = 0;
  let maxBrickLift = 0;
  const voice={id:-1,strength:0};
  let idleBreathBlend = 0;
  let idleClock = 0;
  let hoverSettling = false;
  let hoverLightingEnabled = true;
  let hoverHasOrigin = false, lastDome = false;
  let currentPickMode = 'none';

  function update(fraction, time, openingFraction = fraction) {
    progress.value = fraction;
    wireOpening.value = openingFraction;
    sharedUniforms.uTime.value = time;

    // Grounded top-down descending light scan reaching base cleanly before wireframe fades
    const scan = THREE.MathUtils.smoothstep(openingFraction, 0.420, 0.645);
    reveal.front.value = THREE.MathUtils.lerp(scanStart, scanEnd, scan);
    reveal.edges.value = THREE.MathUtils.smoothstep(openingFraction, 0.440, 0.485)
      * (1 - THREE.MathUtils.smoothstep(openingFraction, 0.652, 0.74));
    const ignite = THREE.MathUtils.smoothstep(openingFraction, 0.420, 0.455);
    reveal.flash.value = ignite * (1 - THREE.MathUtils.smoothstep(openingFraction, 0.56, 0.65));
    reveal.rim.value = ignite * (1 - THREE.MathUtils.smoothstep(openingFraction, 0.626, 0.693));

    glow.value = THREE.MathUtils.smoothstep(openingFraction, 0.58, 0.85);

    const solidVisible = openingFraction > 0.420;
    brickGroup.visible = solidVisible;
    // Truly hollow igloo: keep opaque inner cavity shell hidden so gaps reveal real opposite/rear bricks!
    if (cavityMesh) cavityMesh.visible = false;
    if (interiorMesh) interiorMesh.visible = false;
    wires.visible = openingFraction < 0.78;
    sparks.visible = fraction < 0.80;
  }

  function clearHover() {
    voice.strength=0;
    hoverStrengthSmooth = 0;
    glowTrailMax = 0;
    hoverGlowTrailMax = 0;
    idleGlowMax = 0;
    maxBrickLift = 0;
    idleBreathBlend = 0;
    idleClock = 0;
    hoverSettling = false;
    hoverHasOrigin = false;
    mouseField=false;
    hoverWorldVelocity.set(0, 0, 0);
    currentPickMode = 'none';
    sharedUniforms.uHoverStrength.value = 0;
    sharedUniforms.uIdleStrength.value = 0;
    sharedUniforms.uBreathPhase.value = 0;
    sharedUniforms.uPortalOpen.value = 0;
    geometryUniforms.uSkylight.value.set(0,0,0,0);
    geometryUniforms.uContactSun.value = 0;
    domeHover.value = 0;
    coupling.amount=coupling.velocity=0;
    stillContact=0;
    wasOnCut=false;
    jambLoad=0;
    archReaction=null;
    for (const b of bricks) {
      b.pressure=b.pressureRate=b.preload=0;
      b.slide=b.slip=b.slideRate=0;
      b.targetLift = 0;
      b.hoverComponent = 0;
      b.drive = 0;
      b.holdValue = 0;
      b.holdTimer = 0;
      b.lift = 0;
      b.liftVel = 0;
      b.freeLift = null;
      b.glowTrail = 0;
      b.hoverGlowTrail = 0;
      b.idleGlow = 0;
      b.tiltAngle = 0;
      b.tiltVel = 0;
      b.rollAngle = 0;
      b.rollVel = 0;
      b.cursorBias = 0;
      b.heading=b.carriedHeight=0;
      b.uLift.value = 0;
      b.uGlowTrail.value = 0;
      b.rise=b.load=b.cutContact.value=0;
      b.uCutGain.value = 1;
      b.bedTransform?.identity();
      b.mesh.position.copy(b.restPos);
      b.mesh.quaternion.copy(b.restQuat);
    }
    brickGroup.updateMatrixWorld(true);
  }

  function setHoverLighting(enabled) {
    hoverLightingEnabled = Boolean(enabled);
  }

  function updateFrames(camera) {
    camera.updateWorldMatrix(true, false);
    group.updateWorldMatrix(true, false);
    const inverse = geometryUniforms.uWorldToShelter.value.copy(group.matrixWorld).invert();
    eyeLocal.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
  }

  function computeRotGate(b, lift) {
    const g = kinematics.rotGate;
    const [lo, hi] = b.isArch ? g.arch : (b.nearArchJunction ? g.junc : (g[String(b.course)] || g.default));
    return THREE.MathUtils.smoothstep(lift, lo, hi);
  }

  function applyBrickLift(b, time = 0, reduced = false) {
    // Provide clearance over the second course next to the portal shoulder.
    const reach = options.petals ? (b.isArch ? 1.06 : [1,.94,1.13,1.11,1.07,.91][b.course]) :
      !options.radialStudy ? 1 : b.isArch ? 1.14 :
      [1,1.04,.93,.86,.80,.71][b.course];
    const distance = reach * b.lift * shape.radius * kinematics.runtimeStrokeRatio * (b.liftScale ?? 1.0)
      * (!b.isArch && b.course === 3 && b.nearArchJunction ? 1.14 : 1);
    b.uLift.value = b.lift;
    b.mesh.position.copy(b.restPos).addScaledVector(b.localDisplacement, distance);
    // Clearance-gated 3D curved trajectory: bricks extract cleanly straight out of masonry joints
    // first (lift < 0.22), then curve along their own side/up arc with subtle rise-vs-return hysteresis!
    const arcGate = THREE.MathUtils.smoothstep(b.lift, 0.22, 0.86);
    if (arcGate > 0 && !options.petals) {
      const hyst = reduced ? 0 : THREE.MathUtils.clamp(b.liftVel * 0.16, -0.45, 0.45);
      const driftS = reduced ? 0 : 0.012 * shape.radius * Math.sin(time * b.bobFreq + b.swayPhase * 1.7);
      const driftU = reduced ? 0 : 0.010 * shape.radius * Math.cos(time * (b.bobFreq * 0.78) + b.swayPhase * 2.3);
      const sideOffset = (b.arcSide * arcGate) + (b.arcHyst * hyst * arcGate) + driftS * arcGate;
      const upOffset = (b.arcUp * arcGate) + (Math.abs(b.arcHyst) * 0.65 * hyst * arcGate) + driftU * arcGate;
      b.mesh.position.addScaledVector(b.localTangent, sideOffset);
      b.mesh.position.addScaledVector(b.localUpArc, upOffset);
    }
    if(options.petals){
      articulate(b,distance,time,reduced);
      return distance;
    }
    tmpQuat.setFromAxisAngle(b.tiltAxis, b.tiltAngle);
    if (options.radialStudy && !b.isArch && !b.nearArchJunction) {
      const spin = .24 * Math.sin(b.id*4.63 + .3) * THREE.MathUtils.smoothstep(b.lift, .16,.59);
      tmpRollQuat.setFromAxisAngle(b.rollAxis, spin);
      tmpQuat.premultiply(tmpRollQuat);
    }
    if (b.rollAngle) {
      tmpRollQuat.setFromAxisAngle(b.rollAxis, b.rollAngle);
      tmpQuat.premultiply(tmpRollQuat);
    }
    b.mesh.quaternion.copy(b.restQuat).premultiply(tmpQuat);
    return distance;
  }

  function liftAtOffset(p, weathering = 0.5, isArch = false, nearJunc = false, isCollarSeal = false, isBehind = false, sigmaScale = 1.0) {
    const distanceSq = p.lengthSq();
    const dist = Math.sqrt(distanceSq);
    const depth = p.dot(rayDirection);
    const transverse = Math.sqrt(Math.max(0, distanceSq - depth * depth));
    const jitterBlend = THREE.MathUtils.smoothstep(dist, 0.08, 0.30);
    const effDist = dist * (1 + jitterBlend * (weathering - 0.5) * 0.28);
    if (isArch) {
      const sigmaArch = 0.46 * sigmaScale;
      const front = Math.exp(-(effDist * effDist) / (2 * sigmaArch * sigmaArch));
      const wideArch = 0.30 * Math.exp(-(effDist * effDist) / (2 * (0.58 * sigmaScale) * (0.58 * sigmaScale)));
      const rearArchSigma = 0.42 * sigmaScale;
      const rear = 0.78 * THREE.MathUtils.smoothstep(depth, 0.06, 0.30)
        * (1 - THREE.MathUtils.smoothstep(depth, 0.72, 1.18))
        * Math.exp(-(transverse * transverse) / (2 * rearArchSigma * rearArchSigma));
      return Math.max(front, wideArch, rear);
    }
    const sigma = (isCollarSeal ? 0.36 : (nearJunc ? 0.38 : 0.38)) * sigmaScale;
    const corePeak = Math.exp(-(effDist * effDist) / (2 * sigma * sigma));
    const wideHalo = 0.32 * Math.exp(-(effDist * effDist) / (2 * (0.54 * sigmaScale) * (0.54 * sigmaScale)));
    const front = (nearJunc ? 0.96 : 1.00) * Math.max(corePeak, wideHalo);
    const behindShoulder = isBehind
      ? 0.72 * THREE.MathUtils.smoothstep(depth, 0.08, 0.32)
        * (1 - THREE.MathUtils.smoothstep(depth, 0.65, 1.05))
        * Math.exp(-(transverse * transverse) / (2 * (0.36 * sigmaScale) * (0.36 * sigmaScale)))
      : 0;
    // Ray-piercing cylindrical wake activates rear-side dome bricks along the pointer sightline (matching igloo.inc!)
    const rearSigma = 0.44 * sigmaScale;
    const rear = 0.86 * THREE.MathUtils.smoothstep(depth, 0.22, 0.68)
      * Math.exp(-(transverse * transverse) / (2 * rearSigma * rearSigma));
    return Math.max(front, behindShoulder, rear);
  }

  // Exact critically damped response over dt with a held goal. Both state
  // variables carry through a reversal, including the first frame after release.
  function stepSpring(b, position, velocity, goal, omega, decay, dt) {
    const error = b[position] - goal;
    const impulse = b[velocity] + omega * error;
    b[position] = goal + (error + dt * impulse) * decay;
    b[velocity] = (b[velocity] - dt * omega * impulse) * decay;
  }

  function updateHover(camera, pointer, delta, width, height, reduced, allowIdle, returning=0, flight=0) {
    const dt = delta > 0 ? Math.min(0.15, delta) : 0;
    let hitActive = false;
    let hitDome = false;
    updateFrames(camera);
    if (pointer?.active || reduced) mouseField=!!pointer?.mouse && !reduced;

    if (pointer?.active && brickGroup.visible) {
      pointerNDC.set(pointer.x, pointer.y);
      raycaster.setFromCamera(pointerNDC, camera);
      hits.length = 0;
      // Targets stay seated as the visible masonry lifts and tilts.
      for (const mesh of rayTargets) mesh.updateWorldMatrix(true, false);
      raycaster.intersectObjects(rayTargets, false, hits);
      if (hits.length > 0 && movablePickSet.has(hits[0].object)) {
        hitActive = true;
        hitDome = hits[0].object === pickDomeMesh;
        hoverWorldTarget.copy(hits[0].point);
      }
    }
    currentPickMode = hitActive ? 'sculpted-glb' : 'none';

    cursorStep.set(0, 0, 0);
    if (hitActive && (!hoverHasOrigin || reduced)) {
      hoverWorldSmooth.copy(hoverWorldTarget);
      hoverWorldVelocity.set(0, 0, 0);
      hoverHasOrigin = true;
    } else if (dt > 0 && hitActive) {
      cursorStep.subVectors(hoverWorldTarget, hoverWorldSmooth).multiplyScalar(1 - Math.exp(-dt * 18.0));
      hoverWorldSmooth.add(cursorStep);
      cursorStep.multiplyScalar(1 / dt);
    }
    hoverWorldVelocity.lerp(cursorStep, 1 - Math.exp(-dt * 9.0));

    const targetStrength = hitActive ? 1.0 : 0.0;
    if (reduced) {
      hoverStrengthSmooth = targetStrength;
    } else if (dt > 0) {
      hoverStrengthSmooth = THREE.MathUtils.lerp(
        hoverStrengthSmooth,
        targetStrength,
        1 - Math.exp(-dt * (hitActive ? 14.0 : 5.5))
      );
    }
    if (hoverStrengthSmooth < 0.001) {
      hoverStrengthSmooth = 0;
      if (!hitActive) hoverHasOrigin = false;
    }

    sharedUniforms.uHoverWorld.value.copy(hoverWorldSmooth);
    hoverLocal.copy(hoverWorldSmooth).applyMatrix4(geometryUniforms.uWorldToShelter.value);
    rayDirection.subVectors(hoverLocal, eyeLocal).normalize();
    worldToLocalVelocity.setFromMatrix4(geometryUniforms.uWorldToShelter.value);
    wakeDirection.copy(hoverWorldVelocity).applyMatrix3(worldToLocalVelocity).multiplyScalar(1 / shape.radius);
    // A depth change when crossing the open doorway is not a sideways cursor stroke.
    wakeDirection.addScaledVector(rayDirection, -wakeDirection.dot(rayDirection));
    const sweepSpeed = wakeDirection.length();
    const wakeLength = reduced ? 0 : 0.34 * (1 - Math.exp(-1.2 * sweepSpeed));
    const speedImpulse = reduced ? 1.0 : THREE.MathUtils.clamp(0.84 + 0.28 * sweepSpeed, 0.78, 1.32);
    if (sweepSpeed > 0) wakeDirection.multiplyScalar(1 / sweepSpeed);
    sharedUniforms.uHoverStrength.value = hoverLightingEnabled ? hoverStrengthSmooth : 0;
    // A ray crossing the portal changes the hit class in one frame. Ease the
    // transfer itself, otherwise every course inherits the same discontinuity.
    if(reduced){coupling.amount=Number(hitDome);coupling.velocity=0;}
    else if(dt>0)stepSpring(coupling,'amount','velocity',Number(hitDome),13,Math.exp(-13*dt),dt);
    const domeHoverTarget = hitDome ? 1.0 : (hitActive ? 0.72 : 0.0);
    domeHover.value = reduced ? domeHoverTarget
      : THREE.MathUtils.damp(domeHover.value, domeHoverTarget, hitActive ? 28.0 : 10.0, dt);
    if (!hoverStrengthSmooth && !hitActive) domeHover.value = 0;

    // Continue the clock through a hover. Releasing the pointer reveals
    // the current phase instead of beginning a new cycle at the cursor.
    hoverSettling = hoverStrengthSmooth > .015;
    const breathTime = sharedUniforms.uTime.value;
    if (reduced) {
      idleClock = idleBreathBlend = 0;
    } else if (dt > 0) {
      if (allowIdle) idleClock = (idleClock + dt) % breathPeriod;
      const goal = !allowIdle ? 0 : hitActive ? (hitDome ? .29 : .72) : 1;
      idleBreathBlend = THREE.MathUtils.damp(idleBreathBlend, goal, hitActive ? 10 : 6, dt);
      if (idleBreathBlend < .001) idleBreathBlend = 0;
    }
    const phase = idleClock;
    const sweep = THREE.MathUtils.smoothstep(phase, .4, 2.3);
    const echo = THREE.MathUtils.smoothstep(phase, 2.35, 3.3);
    sharedUniforms.uIdleFocusWorld.value.set(-2.1+4.15*sweep-3.6*echo,
      2.2+1.5*Math.sin(Math.PI*sweep),1.98).applyMatrix4(group.matrixWorld);
    sharedUniforms.uIdleStrength.value = hoverLightingEnabled ? idleBreathBlend * (
      .37*Math.max(0,1-((phase-1.65)/1.5)**2)**2 + .14*Math.max(0,1-((phase-3.4)/1.1)**2)**2) : 0;

    if (reduced) sharedUniforms.uBreathPhase.value=0;
    else if (progress.value>=1) sharedUniforms.uBreathPhase.value=(sharedUniforms.uBreathPhase.value+dt)%breathPeriod;
    // Pass 1: compute per-brick hover + wake + idle target lifts
    for (const b of bricks) {
      if (!b.movable) continue;
      let target = 0;
      let hoverComponent = 0;
      b.idleGlow = 0;
      if (hoverStrengthSmooth > 0) {
        offset.subVectors(b.restCenter, hoverLocal).multiplyScalar(1 / shape.radius);
        const isCollarSeal = b.behindArch || (b.nearArchJunction && b.course <= 1);
        hoverComponent = liftAtOffset(offset, b.weathering, b.isArch, b.nearArchJunction, isCollarSeal, b.behindArch, b.hoverSigmaScale);
        const trail = Math.min(wakeLength, -offset.dot(wakeDirection));
        if (trail > 0) {
          wakeOffset.copy(offset).addScaledVector(wakeDirection, trail);
          const trailingLift = liftAtOffset(wakeOffset, b.weathering, b.isArch, b.nearArchJunction, isCollarSeal, b.behindArch, b.hoverSigmaScale);
          const taper = 0.90 - 0.26 * trail / wakeLength;
          hoverComponent += taper * Math.max(0, trailingLift - hoverComponent);
        }
        // Per-brick deadzone + response gain so adjacent bricks engage at different thresholds & depths
        if (hoverComponent > b.hoverDeadzone) {
          hoverComponent = Math.min(1.0, ((hoverComponent - b.hoverDeadzone) / (1.0 - b.hoverDeadzone)) * b.hoverGain);
        } else {
          hoverComponent = 0;
        }
        // Directional cursor leverage: cursor sitting left/right/above/below nudges each brick's tilt differently
        const cursorLeverage = THREE.MathUtils.clamp(
          (offset.x * b.radialDir.z - offset.z * b.radialDir.x) * 1.45 + offset.y * 0.85,
          -0.65,
          0.65
        );
        b.cursorBias = THREE.MathUtils.lerp(b.cursorBias, cursorLeverage, dt > 0 ? (1 - Math.exp(-dt * 12.0)) : 1);
        if (hoverComponent > 0 && !reduced) {
          const phase = b.swayPhase + breathTime * b.bobFreq;
          const floatBob = (1.0 - b.bobAmp) + b.bobAmp * Math.sin(phase);
          hoverComponent *= floatBob * (0.95 + 0.05 * Math.sin(breathTime * (1.7 + 0.9 * b.hSpeed) - offset.length() * 4.5 + b.weathering * 6.283));
        }
        hoverComponent = Math.min(1.0, hoverComponent * speedImpulse) * hoverStrengthSmooth;
        // When hovering the portal arch, couple radiant buoyancy up into the upper-right crown courses (safe within [0..1] BVH envelope)
        if (!hitDome && !b.isArch && b.course >= 3) {
          const crx = (b.restCenter.x - shape.center.x) / shape.radius;
          const cry = (b.restCenter.y - shape.center.y) / shape.radius;
          const crz = (b.restCenter.z - shape.center.z) / shape.radius;
          const dCrown = Math.hypot(crx - 0.38, cry - 0.68, crz - 0.48);
          const portalCrown = Math.exp(-(dCrown * dCrown) / 0.42) * 0.43 * hoverStrengthSmooth;
          hoverComponent = Math.max(hoverComponent, portalCrown);
        }
        // A direct hit leads the lift. Reduce synchronised travel at the cap.
        if (options.petals && hitDome && !b.isArch && b.course>=2) {
          // Wind travels up from the contact along the near meridian. Limit the rear echo.
          const dx=offset.x, dy=offset.y, dz=offset.z;
          const envelope=Math.exp(-(dx*dx+dz*dz)*1.49 - dy*dy*1.02);
          hoverComponent=Math.max(hoverComponent,.79*envelope*hoverStrengthSmooth);
        }
        if(options.petals && !hitDome && b.isArch){
          // Fan the neighbouring wedges once the pointing ray is inside the arch.
          const reach = Math.exp(-offset.lengthSq()/.54);
          const buoyancy = reduced ? 1 : .93+.07*Math.sin(b.swayPhase+breathTime*b.bobFreq);
          hoverComponent=Math.max(hoverComponent, .92*buoyancy*reach*hoverStrengthSmooth);
        }
        const stroke = options.petals ? (b.isArch?1.08:b.course>=3?1.12:1) : b.isArch ? .82 : b.course >= 4 ? .72 : 1.0;
        hoverComponent *= stroke * (.76 + .24 * b.weathering);
        // The far springer is drawn out less strongly than the wedges above it.
        if(options.petals && b.isArch && Math.abs(b.archSpan)===1)
          hoverComponent *= .69+.31*Math.exp(-offset.lengthSq()/.20);
        target = hoverComponent;
      } else if (dt > 0) {
        b.cursorBias *= Math.exp(-dt * 5.0);
      }
      if (idleBreathBlend > 0) {
        const idle = idleBreathBlend * sampleBreath(b,phase);
        b.idleGlow = Math.min(.76, idle * (b.isArch ? 1.47 : 1.63));
        target = Math.max(target, idle);
      }
      // Roll the upper courses out along the proven support axes while the
      // lens is still over the pedestal. Let their springs bring them home.
      if (returning && !reduced && !b.isArch && b.course>=2) {
        const side=THREE.MathUtils.clamp(b.restCenter.x*.32,-1,1);
        const delay=.032*side+.041*(b.weathering-.5);
        const lift=THREE.MathUtils.smoothstep(returning,4.35,4.54+delay)
          *(1-THREE.MathUtils.smoothstep(returning,4.65+delay,4.89+delay));
        const force=[0,0,.17,.50,.80,.97][b.course]||0;
        target=Math.max(target,force*lift*(.78+.22*b.weathering));
      }
      b.hoverComponent = hoverComponent;
      b.targetLift = target;
    }

    // Pass 2: attenuated local upward buoyancy propagation along courses (1 -> 2 -> 3 -> 4 -> cap)
    for (const upper of movableDomeSorted) {
      for (const { lower, weight } of upper.lowerSupports) {
        if (weight <= 0) continue;
        const effLower = Math.max(0, lower.lift - 0.060);
        const drive = reduced ? lower.targetLift : Math.min(lower.targetLift, effLower * 0.45);
        const candTarget = drive * weight;
        if (candTarget > upper.targetLift) upper.targetLift = candTarget;
        const candHover = Math.min(lower.hoverComponent, drive) * weight;
        if (candHover > upper.hoverComponent) upper.hoverComponent = candHover;
      }
    }

    // Pass 3A: zero-G magnetic-levitation lift spring with per-brick hang-time inertia
    // (silky ~0.5-0.8s buoyant rise, brief hover hang-time trail, graceful ~1.8-2.8s magnetic settle matching igloo.inc)
    for (const b of bricks) {
      if (!b.movable) continue;
      const target = b.targetLift;
      if (reduced) {
        b.drive = target;
        b.holdValue = target;
        b.holdTimer = 0;
        b.lift = target;
        b.liftVel = 0;
      } else if (dt > 0 && (target || b.holdValue || b.holdTimer || b.drive || b.lift || b.liftVel)) {
        if (target >= b.holdValue) {
          b.holdValue = target;
          if (target > 0.08) b.holdTimer = b.holdDuration;
        } else if (b.holdTimer > 0) {
          b.holdTimer = Math.max(0, b.holdTimer - dt);
          b.holdValue = Math.max(target, b.holdValue * Math.exp(-dt * 0.45));
        } else {
          b.holdValue = target;
        }
        const effectiveGoal = Math.max(target, b.holdValue);
        b.drive = effectiveGoal;
        const rising = effectiveGoal >= b.lift;
        const omegaL = !hitActive && !hoverStrengthSmooth && allowIdle ? (rising ? 7.7 : 6.9) : rising
          ? b.riseOmega * (options.petals && b.isArch ? .63 : 1)
          : (b.isArch ? (b.fallOmega * 1.18) : b.fallOmega);
        stepSpring(b, 'lift', 'liftVel', effectiveGoal, omegaL, Math.exp(-omegaL * dt), dt);
      }
    }

    // Pass 3B: gentle anti-penetration clamp allowing staggered multi-tier radial separation
    const clampDzByCourse = kinematics.clampDzByCourse;
    for (const upper of movableDomeSorted) {
      const baseDz = clampDzByCourse[upper.course] ?? 0.018;
      for (const { lower, safeRatio } of upper.lowerSupports) {
        const dz = (lower.nearArchJunction || (upper.mesh.name === 'brick_c2_01' && lower.mesh.name === 'brick_c1_01')) ? 0.0 : baseDz;
        const transfer = options.petals ? (upper.course===2 ? 1 : .67+.15*coupling.amount) : options.radialStudy && !lower.nearArchJunction ? (upper.course>2?.75:.90) : 1;
        const minLift = Math.min(1.0, Math.max(0, lower.lift - dz) * safeRatio * transfer);
        if (upper.lift < minLift) {
          upper.lift = minLift;
          if (upper.drive < minLift) upper.drive = minLift;
          const minVel = reduced ? 0 : lower.liftVel * safeRatio * transfer;
          if (upper.liftVel < minVel) upper.liftVel = minVel;
        }
      }
    }
    // Arch forward clearance clamp when adjacent collar dome bricks lift (matches build_igloo_scene.py)
    const archCollarRatio = options.petals ? .88 : kinematics.archCollarSafeRatio ?? 0.52;
    for (const { arch, collars } of archCollarLinks) {
      for (const collar of collars) {
        const ratio = options.petals && arch.mesh.name.endsWith('_03') ? 1.09 : archCollarRatio;
        const minArch = Math.min(1.0, collar.lift * ratio);
        if (arch.lift < minArch) {
          arch.lift = minArch;
          if (arch.drive < minArch) arch.drive = minArch;
          const minVel = reduced ? 0 : collar.liftVel * ratio;
          if (arch.liftVel < minVel) arch.liftVel = minVel;
        }
      }
    }

    for(const b of articulated)b.rise=0;
    if (flight>0 && !reduced && options.petals) {
      // The masonry lifts into open air from the top down. Above each
      // joint gravity brings down the overhang last. A weak pulse or a
      // reversal cannot launch a block still locked between its neighbours.
      for(const b of movableDomeSorted){
        if(b.course<2)continue;
        const gain=b.course===5?2.94:b.course===4?1.34:b.course===3?.60:.19;
        const freed=THREE.MathUtils.smoothstep(b.lift,.045,.20);
        const carried=gain*flight*freed*(.51+.64*b.weathering+.35*b.hSpeed);
        // The hand is inactive during gathering. Keep the two independent
        // offsets from doubling if the user brushes a falling stone.
        b.rise=Math.max(b.rise,carried);
        for(const {lower} of b.lowerSupports)b.rise=Math.max(b.rise,lower.rise);
      }
    }

    // Pass 3C: clearance-gated 3D tilt & roll springs (post-clamp b.lift) + independent glowTrail + mesh application
    const markers = [];
    glowTrailMax = 0;
    hoverGlowTrailMax = 0;
    idleGlowMax = 0;
    maxBrickLift = 0;
    let portalOpenMax = 0;
    voice.strength=0;
    for (const b of bricks) {
      if (!b.movable) continue;
      const target = b.targetLift;
      const hoverComponent = b.hoverComponent;
      if (reduced) {
        const rotGate = computeRotGate(b, b.lift);
        b.tiltAngle = rotGate * b.maxTilt;
        b.rollAngle = rotGate * b.maxRoll;
        b.tiltVel = b.rollVel = 0;
        b.glowTrail = b.lift;
      } else {
        if (dt > 0 && (target || b.holdValue || b.holdTimer || b.drive || b.lift || b.tiltAngle || b.rollAngle || b.liftVel || b.tiltVel || b.rollVel)) {
          const phase = b.swayPhase + breathTime * b.bobFreq;
          const rising = b.drive >= b.lift;
          const rotGate = computeRotGate(b, b.lift);
          const crosswind = wakeDirection.x * b.radialDir.z - wakeDirection.z * b.radialDir.x;
          const tiltFactor = hoverComponent > 0.02 ? 1.0 : 0.90;
          const tiltGoal = (b.maxTilt * (1 + 0.24 * Math.sin(phase + 1.1) + 0.28 * Math.min(0.75, wakeLength) * crosswind) + 0.065 * b.cursorBias * (b.isArch ? 0.55 : 1.0)) * rotGate * tiltFactor;
          const omegaT = rising ? (b.riseOmega * 0.85) : (b.isArch ? (b.fallOmega * 1.15) : (b.fallOmega * 0.95));
          stepSpring(b, 'tiltAngle', 'tiltVel', tiltGoal, omegaT, Math.exp(-omegaT * dt), dt);
          const rollGoal = (b.maxRoll * (0.72 + 0.28 * Math.sin(phase * 0.90 + b.weathering * 6.283)) + 0.045 * b.cursorBias) * rotGate;
          const omegaR = rising ? (b.riseOmega * 0.78) : (b.isArch ? (b.fallOmega * 1.10) : (b.fallOmega * 0.90));
          stepSpring(b, 'rollAngle', 'rollVel', rollGoal, omegaR, Math.exp(-omegaR * dt), dt);
          if (Math.abs(b.lift) < 0.0004 && Math.abs(b.liftVel) < 0.002 &&
              Math.abs(b.drive) < 0.0004 && Math.abs(b.holdValue) < 0.0004 &&
              Math.abs(b.tiltAngle) < 0.0004 && Math.abs(b.rollAngle) < 0.0004 &&
              target === 0) {
            b.drive = b.holdValue = b.holdTimer = b.lift = b.liftVel = b.tiltAngle = b.tiltVel = b.rollAngle = b.rollVel = 0;
          }
        }
        if (dt > 0) {
          const hoverDrive = Math.min(1, b.hoverComponent * 1.05);
          const prevHoverTrail = b.hoverGlowTrail || 0;
          b.hoverGlowTrail = hoverDrive >= prevHoverTrail
            ? prevHoverTrail + (hoverDrive - prevHoverTrail) * (1 - Math.exp(-dt * 14.0))
            : prevHoverTrail * Math.exp(-(b.isArch ? 2.35 : 1.65) * dt);
          if (b.hoverGlowTrail < 0.0005) b.hoverGlowTrail = 0;

          const glowDrive = Math.min(1.0, Math.max(b.lift * 1.12, Math.min(1.0, hoverComponent * 0.92, .05+b.lift*1.35), b.idleGlow || 0));
          if (glowDrive >= b.glowTrail) {
            b.glowTrail += (glowDrive - b.glowTrail) * (1 - Math.exp(-dt * 14.0));
          } else {
            b.glowTrail *= Math.exp(-(b.isArch ? 2.35 : 1.65) * dt);
            if (b.glowTrail < 0.0005) b.glowTrail = 0;
          }
        }
      }
      b.uGlowTrail.value = b.glowTrail;
      // Preserve light only on moving cuts with residual hand pressure.
      // The exterior and the idle animation keep their own levels.
      b.load=Math.min(b.lift,b.hoverGlowTrail||0);
      const exposure=THREE.MathUtils.smoothstep(b.load,.028,.18)*THREE.MathUtils.smoothstep(b.lift,.05,.31);
      b.cutContact.value=hoverLightingEnabled ? Math.max(hoverStrengthSmooth,exposure) : 0;
      if (b.glowTrail > glowTrailMax) glowTrailMax = b.glowTrail;
      if ((b.hoverGlowTrail || 0) > hoverGlowTrailMax) hoverGlowTrailMax = b.hoverGlowTrail || 0;
      if ((b.idleGlow || 0) > idleGlowMax) idleGlowMax = b.idleGlow || 0;
      if (b.lift > maxBrickLift) maxBrickLift = b.lift;
      if ((b.isArch || b.nearArchJunction) && b.lift > portalOpenMax) portalOpenMax = b.lift;
      const disp = applyBrickLift(b, breathTime, reduced);
      b.mesh.position.y+=b.rise;
      if (flight>0 && !reduced && !b.isArch && b.course>=4) {
        const free=flight*THREE.MathUtils.smoothstep(b.lift,.38,.81);
        // Splay only in clear air. Grounded stones never receive this impulse.
        const radial=free*(b.course===5?1.55:.46)*(.81+.56*b.hSens);
        b.mesh.position.addScaledVector(b.freeAxis,radial);
        tmpQuat.setFromAxisAngle(b.tiltAxis,free*(b.weathering-.5)*1.56);
        tmpRollQuat.setFromAxisAngle(b.rollAxis,free*(b.hTilt-.5)*1.58);
        b.mesh.quaternion.premultiply(tmpQuat).premultiply(tmpRollQuat);
      }
      // Select a physical contact before projecting or filtering labels.
      const contact=Math.min(b.lift,hoverComponent);
      if(hitActive && contact > voice.strength){
        voice.strength=contact;
        voice.id=b.id;
      }

      // Reserve HUD brick markers strictly for active hover & release hang-time (keep idle breathing visually serene)
      const markerStrength = Math.min(Math.max(b.lift, (b.hoverGlowTrail || 0) * .65), b.lift*1.45,
        Math.max(hoverComponent, b.hoverGlowTrail || 0) * 1.16);
      const activeHoverMarker = (hoverStrengthSmooth > 0.02 && hoverComponent > 0.02) || (hoverSettling && hoverStrengthSmooth > .085 && (b.hoverGlowTrail || 0) > 0.14);
      if (activeHoverMarker && markerStrength > 0.05) {
        tmpProj.copy(b.mesh.position).applyMatrix4(b.mesh.parent.matrix);
        tmpToEye.subVectors(eyeLocal, tmpProj).normalize();
        if (b.radialDir.dot(tmpToEye) > -0.15) {
          tmpProj.addScaledVector(b.radialDir, shape.radius * 0.114).applyMatrix4(group.matrixWorld).project(camera);
          if (tmpProj.z > -1 && tmpProj.z < 1) {
            // The physical response reaches the crown. Keep callouts local
            // to the hand even when a passing idle crest is higher.
            const proximity = pointer?.active ? Math.hypot(
              (tmpProj.x-pointer.x)*width, (tmpProj.y-pointer.y)*height
            ) / (2*Math.min(width,height)) : 0;
            if (proximity > .30) continue;
            markers.push({
              id: b.id,
              code: Math.round(b.lift * 100),
              x: (tmpProj.x * 0.5 + 0.5) * width,
              y: (-tmpProj.y * 0.5 + 0.5) * height,
              strength: markerStrength,
              selected: markerStrength > 0.14 && (hitActive || hoverSettling),
              priority: markerStrength * .44 + hoverComponent * .56 - proximity,
              displacement: disp,
              rest: b.restCenter,
            });
          }
        }
      }
    }
    updateJoints();
    sharedUniforms.uPortalOpen.value = portalOpenMax;
    // Fade the new direct-light response with the last moving cut. Idle, touch
    // and reduced-motion poses keep the established diffuse illumination.
    geometryUniforms.uContactSun.value = mouseField && hoverLightingEnabled && !reduced
      ? THREE.MathUtils.smoothstep(Math.max(hoverStrengthSmooth,hoverGlowTrailMax),.01,.09) : 0;
    skylight(movableDomeSorted,shape.center,geometryUniforms.uSkylight.value,
      diffuseCavity && !reduced && hoverLightingEnabled);

    markers.sort((a, b) => b.priority - a.priority);
    const maxCount = (hoverStrengthSmooth > 0.02 || hoverSettling) ? 6 : 3;
    return markers.slice(0, maxCount);
  }

  function inspectBrick({ view, pose, brickId }, camera, width, height) {
    clearHover();
    updateFrames(camera);
    const b = bricks.find((item) => item.id === brickId) || bricks.find((item) => item.movable) || bricks[0];
    const lift = b.movable ? (pose === 'peak' ? 1 : pose === 'settling' ? 0.375 : 0) : 0;
    hoverWorldSmooth.copy(b.restCenter).applyMatrix4(group.matrixWorld);
    rayDirection.subVectors(b.restCenter, eyeLocal).normalize();
    hoverHasOrigin = lift > 0;
    hoverStrengthSmooth = lift;
    sharedUniforms.uHoverWorld.value.copy(hoverWorldSmooth);
    sharedUniforms.uHoverStrength.value = lift;
    domeHover.value = b.isArch ? 0 : lift;
    b.lift = lift;
    b.glowTrail = lift;
    b.uGlowTrail.value = lift;
    b.cutContact.value = lift;
    const rotGate = computeRotGate(b, lift);
    b.tiltAngle = rotGate * b.maxTilt;
    b.rollAngle = rotGate * b.maxRoll;
    applyBrickLift(b);
    updateJoints();
    tmpProj.copy(hoverWorldSmooth).project(camera);
    const rx = (tmpProj.x * 0.5 + 0.5) * width;
    const ry = (-tmpProj.y * 0.5 + 0.5) * height;
    brickGroup.updateMatrixWorld(true);
    tmpProj.copy(b.mesh.position).applyMatrix4(b.mesh.parent.matrix)
      .applyMatrix4(group.matrixWorld).project(camera);
    const cx = (tmpProj.x * 0.5 + 0.5) * width;
    const cy = (-tmpProj.y * 0.5 + 0.5) * height;
    return {
      view,
      pose,
      brickId: b.id,
      center: { x: cx, y: cy },
      restCenter: { x: rx, y: ry },
      bounds: { left: cx - 40, right: cx + 40, top: cy - 30, bottom: cy + 30 },
      outline: [],
      lift,
      pixelRatio: pixelRatio.value,
    };
  }

  function dispose() {
    pickDomeGeo.dispose();
    pickArch?.geometry.dispose();
    pickMaterial.dispose();
    wireGeo.dispose();
    wireMat.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
    brickGroup.traverse((child) => {
      if (child.isMesh) {
        child.geometry?.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material?.dispose();
      }
    });
  }

  function setIcePreset(preset = {}) {
    if (!preset || typeof preset !== 'object') return;
    const map = {
      shadowGain: 'uLookdevShadowGain',
      midGain: 'uLookdevMidGain',
      litGain: 'uLookdevLitGain',
      frostGain: 'uLookdevFrostGain',
      crystalGain: 'uLookdevCrystalGain',
      sssGain: 'uLookdevSssGain',
      roughBias: 'uLookdevRoughBias',
      bakedBlend: 'uLookdevBakedBlend',
      aoFloor: 'uLookdevAoFloor',
      uvScale: 'uLookdevUvScale',
      seamLight: 'uLookdevSeamLight',
    };
    for (const [k, uName] of Object.entries(map)) {
      if (typeof preset[k] === 'number' && Number.isFinite(preset[k])) {
        lookdevUniforms[uName].value = preset[k];
      }
    }
    if (typeof preset.seamBoost === 'number' && Number.isFinite(preset.seamBoost)) {
      sharedUniforms.uSeamBoost.value = preset.seamBoost;
    }
    if (typeof preset.normalGain === 'number' && Number.isFinite(preset.normalGain)) {
      const g = THREE.MathUtils.clamp(preset.normalGain, 0.1, 3.0);
      for (const { mat, baseNormalScale } of brickMaterials) {
        mat.normalScale.set(baseNormalScale * g, baseNormalScale * g);
      }
    }
  }

  return {
    group,
    rayTargets, movablePickSet, reveal, glow, progress,
    hoverUniforms: sharedUniforms,
    appliedBakedBrickIds,
    getBricksSummary: () => bricks.map((b) => ({ id: b.id, code: b.code, isArch: b.isArch, movable: b.movable })),
    update,
    setIcePreset,
    inspectBrick,
    clearHover,
    setHoverLighting,
    updateHover,
    step: updateHover,
    dispose,
    get hoverVoice() {return voice.strength>0 ? voice : null;},
    get maxBrickLift() { return maxBrickLift; },
    get contactSun() { return geometryUniforms.uContactSun.value; },
    get hoverLightLevel() { return Math.min(1, Math.max(hoverStrengthSmooth, hoverGlowTrailMax * 0.88, idleGlowMax * 0.45)); },
    get pickMode() { return currentPickMode; },
  };
}
