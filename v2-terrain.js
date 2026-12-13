import * as THREE from 'three';
import { makeLeanTerrainMaterial } from './lean-terrain.js';

// The control keeps the original ground shader and the same material inputs.
const groundOptions = new URLSearchParams(globalThis.location?.search);
const groundMode = typeof __FROSTLINE_STATIC_ASSETS__ !== 'undefined' && __FROSTLINE_STATIC_ASSETS__ ? groundOptions.get('ground') ?? 'lean' : 'lean';
const lean = groundMode === 'lean';
const alpine = groundMode === 'alpine' || lean;
const localBounce = groundMode !== 'old';
const drift = groundMode === 'drift' || alpine;
const valley = groundMode === 'valley' || drift;

// Three.js XZ axes of the wind-carved foreground ridge.
export const polarWindGLSL = /* glsl */ `
  const vec2 ridgeAxis = vec2(0.85, -0.52);
  const vec2 windAlong = normalize(ridgeAxis);
  const vec2 streamAcross = vec2(-windAlong.y, windAlong.x);
  float windTravel(float time) {
    return time * 1.65 + 0.85 * sin(time * 0.72) + 0.29 * sin(time * 1.31);
  }
`;

const windMinX = -22, windMaxX = 22, windMinZ = -14, windMaxZ = 18;
const samplesPerMetre = 8;

// Keep the scan lattice, drifting snow and rendered surface on one mesh.
// Work in metres in the terrain asset's local XZ plane. Do not move the apron.
const shaped = new WeakSet();
export function prepareTerrain(terrainGltf) {
  const smooth = THREE.MathUtils.smoothstep;
  const hill = (x, z) => Math.exp(-x * x - z * z);
  terrainGltf.scene.traverse(({geometry}) => {
    if (!geometry || shaped.has(geometry)) return;
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      // Coordinates along and across the valley. A second distant massif
      // peeks out from behind the saddle on the eastern horizon.
      const a = 0.975 * x + 0.226 * z - 0.88;
      const b = 0.975 * z - 0.226 * x + 0.2;
      const r = Math.hypot(x, z);
      if (r < 3.1) continue;
      let y = p.getY(i);
      const ripples = Math.sin(2.7 * x + 0.7 * z) * Math.sin(1.8 * z - x)
        + 0.61 * Math.sin(4.8 * x - 3.1 * z) + 0.31 * Math.cos(8.6 * z + 2.3 * x);
      if (b < -18) {
        y += 13.2 * hill((a - 18.2) / 23, (b + 102) / 20);
        y += 1.2 * hill((a - 26.2) / 11, (b + 100) / 12);
        y -= 0.75 * hill((a + 21) / 16, (b + 53) / 9);
        y += 2.8 * hill((a - 14.9) / 9.8, (b + 34) / 7.8);
        y += 1.6 * hill((a - 12.0) / 4.5, (b + 38) / 5.5);
        y += 7.2 * hill((a + 4.5) / 20, (b + 40) / 9.5);
        y += 0.75 * hill((a + 4) / 16, (b + 60) / 8);
        y += smooth(-b, 18, 40) * 0.08 * ripples;
        if (valley) {
          // A projecting shoulder interrupts the continuous slope. Arc and
          // secondary ribs taper into the old saddle on either side.
          const shelf = b + 37.7 + .12 * a + .61 * Math.sin(.29 * a);
          const spur = hill((a + 8.5) / 13, shelf / 2.15);
          const ribs = Math.sin(.73*a-.58*b+Math.sin(.83*b)) * Math.cos(.42*a+.31*b);
          y += spur * ((drift ? 1.18 : 2.18) + .27 * ribs) + hill((a + 14) / 8, (b + 44) / 7) * .35 * ribs;
          y += .94 * hill((a - 12.8) / 5.5, (b + 33) / 3.4);
          if (alpine) {
            // Open sky between the two ridgelines and bring the dark
            // saddle forward, leaving a snow-filled basin in the overlap.
            y -= 1.46 * hill((a - 28) / 23, (b + 99) / 20);
            y += .62 * hill((a - 11) / 12, (b + 99) / 20);
            y -= 1.39 * hill((a + 8) / 15, (b + 52) / 14);
            y += (2.98 + .19 * ribs) * hill((a - 2.5) / 8.8, (shelf + .9) / 2.96);
            y += 1.25 * hill((a - 9) / 5.8, (b + 33) / 4.1);
          }
        }
      } else if (r < 25) {
        // Carve a low passage past the shelter and build a small snow lip
        // across the foreground. Keep the left base clear at eye level.
        const apron = Math.abs(0.89579 * (x + .196) - 0.444478 * (z - .285) - .176);
        const clearance = z > 0 ? Math.max(smooth(apron, 1.6, 2.2), smooth(r, 4.8, 5.9)) : 1;
        const rim = smooth(r, 3.15, 4.3) * (1 - smooth(r, 16, 25)) * clearance;
        const fore = smooth(b, 2.0, 6.8);
        const ridge = hill((a + 4.05) / 1.35, (b - 7.7) / 1.65);
        const west = hill((a + 5.38) / 0.95, (b + 1.7) / 1.8);
        const east = hill((a - 4.8) / 1.9, (b + 3.95) / 1.9);
        const outcrop = hill((a - 11) / 4.5, (b + 11.5) / 4.2);
        y += rim * (-0.50 * fore * Math.max(0, y) + 0.54 * ridge +
          0.54 * west + 0.46 * east + 0.82 * outcrop +
          ripples * (0.013 + 0.062 * west + 0.026 * ridge + 0.11 * outcrop));
        if (valley) {
          // A narrow cornice crossing the old rounded mound obliquely.
          const cross = b - 8.95 - .53 * (a + 1.9) - .08 * Math.sin(4.28 * a);
          const lip = hill((a + 1.85) / 2.08, cross / .73);
          y += rim * ((.37 + .019 * ripples) * lip + .11 * hill((a + 4.95) / .63, (b + 1.3) / .9)
            - .36 * hill((a - 9.25) / 3.08, (b + 10.0) / 4.68));
          if (drift) {
            y -= rim * (.16 * hill((a + 2.86) / 1.46, (b - 8.62) / 1.34)
              + .50 * hill((a - 6.1) / 2.44, (b + 2.68) / 1.92));
            if (alpine) {
              const lee = hill((a + 1.4) / 2.3, (cross + .39) / .42);
              const pocket = hill((a - 8.4) / 3.24, (b + 10.8) / 3.12);
              const spur = hill((a + 5.86) / .72, (b + .4) / 1.07);
              y += rim * (.050 * lee - .38 * pocket - .165 * spur +
                .04 * ripples * (pocket + spur) - .07 * ridge);
            }
          }
        }
      }
      // Glacial cirque. Lower the long west shoulder to show two planes,
      // and terrace the spur rather than retaining a continuous dome.
      if (b < -18) {
        const gully = a + 9.1 + .37 * (b + 42) + .51 * Math.sin(.76 * b);
        const spur = hill((a+8.4)/18,(b+44)/12);
        const runnel = Math.cos(.84*gully) + .42*Math.sin(2.5*gully+.42*b);
        y += spur * (-.66 + .102*runnel);
        y -= 1.6*hill((a+16)/9,(b+58)/10);
        // Cut an oblique col through the previous flat-topped western ridge.
        y -= 1.53*hill((a+19)/7,(b+40)/9);
        y += 1.1*hill((a+14)/6.5,(b+40)/7);
        // Broad catchment behind the near cirque. Flatten the pass,
        // leave a higher western watershed, erode the hanging valley.
        y += 2.65*hill((a+22)/5.7,(b+50)/5.1);
        y -= 3.29*hill((a+4)/9.9,(b+54)/8.6);
        y -= 2.2*hill((a+17)/6.8,(b+24)/5.2);
        y += 1.17*hill((a-15)/3.4,(b+35)/4.3);
        y += 1.2*hill((a-12)/12,(b+99)/8);
        y -= 1.99*hill((a-1.7)/9.4,(b+38)/5.4);
        y -= 1.32*hill((a-14)/6,(b+32)/7);
        const rake=a-.44*b+.40*Math.sin(.66*b+.27*a);
        const seam = Math.abs(Math.sin(.48*rake+.71*Math.sin(.77*rake))+.36*Math.cos(1.32*rake+.63*b));
        y += smooth(-b,18,32)*(.18-.29*seam+.087*Math.sin(2.44*a+.48*b));
        y -= .70*hill((a-14)/8,(b+35)/6);
        y += 1.04*hill((a-24)/9,(b+35)/10);
      } else if(r>4 && r<23){
        const ridgeZ=b-.53*a;
        const ridgeMask=hill((a+3.8)/3,(ridgeZ-9.5)/1.25);
        const knoll=hill((a+5.04)/1.12,(b+1.08)/1.45);
        const shelf=hill((a-8.6)/4.4,(b+4.6)/5.3);
        const outcrop=hill((a-13.25)/4.9,(b+5.5)/3.3);
        const pocket=hill((a-7.9)/3.1,(b-1.25)/3.2);
        const channel=hill((a-3.25)/2.3,(b-4.7)/3.5);
        y+=smooth(r,4.7,6.1)*(1-smooth(r,17,23))*(
          ridgeMask*(.082+.037*ripples+.032*Math.sin(8*ridgeZ+1.3*a))+knoll*(.17+.044*ripples)
          +.073*ripples*(outcrop+shelf)+1.11*outcrop
          -.52*pocket-.18*channel-.48*hill((a-7.4)/1.92,(b+2.35)/4.1));
      }
      p.setY(i, y);
    }
    p.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    shaped.add(geometry);
  });
}

// Rasterize the decoded, apron-corrected mesh. The exported lattice is nonuniform
// and Draco can reorder indices, so preserve each triangle's actual diagonal.
function makeWindHeightfield(root) {
  const width = (windMaxX - windMinX) * samplesPerMetre + 1;
  const height = (windMaxZ - windMinZ) * samplesPerMetre + 1;
  const data = new Uint16Array(width * height);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const positions = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.index;
    const count = index ? index.count : positions.count;
    function readVertex(out, i) {
      out.fromBufferAttribute(positions, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      out.x = (out.x - windMinX) * samplesPerMetre;
      out.z = (out.z - windMinZ) * samplesPerMetre;
    }
    for (let i = 0; i < count; i += 3) {
      readVertex(a, i);
      readVertex(b, i + 1);
      readVertex(c, i + 2);
      const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)));
      const x1 = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x)));
      const z0 = Math.max(0, Math.ceil(Math.min(a.z, b.z, c.z)));
      const z1 = Math.min(height - 1, Math.floor(Math.max(a.z, b.z, c.z)));
      if (x0 > x1 || z0 > z1) continue;
      const bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z;
      const det = bx * cz - bz * cx;
      if (Math.abs(det) < 1e-10) continue;
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const u = ((x - a.x) * cz - (z - a.z) * cx) / det;
          const v = ((z - a.z) * bx - (x - a.x) * bz) / det;
          if (u < -1e-7 || v < -1e-7 || u + v > 1.0000001) continue;
          data[z * width + x] = THREE.DataUtils.toHalfFloat(a.y + u * (b.y - a.y) + v * (c.y - a.y));
        }
      }
    }
  });
  const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat, THREE.HalfFloatType);
  texture.name = 'Wind surface height (world metres)';
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function makeWindNoise() {
  const data = new Uint8Array(64 * 64);
  let seed = 731;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const texture = new THREE.DataTexture(data, 64, 64, THREE.RedFormat);
  texture.name = 'Spindrift gust noise';
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Two filtered octaves of advected noise. The broad lobe leads the fine tail;
// both the airborne veil and its thin dusting on the ground follow this field.
const gustGLSL = /* glsl */ `
  uniform sampler2D uWindNoise;
  float gustDensity(vec2 xz, float travel) {
    vec2 flow = vec2(dot(xz, windAlong) - travel, dot(xz, streamAcross));
    float bank = texture2D(uWindNoise, flow * vec2(0.30, 0.94) / 64.0).r;
    flow.y += (bank - 0.5) * 0.52;
    float filament = texture2D(uWindNoise, (flow * vec2(0.76, 4.6) + vec2(19.3, 7.7)) / 64.0).r;
    return smoothstep(0.36, 0.79, 0.62 * bank + 0.38 * filament);
  }
`;

// Shared by the full and the lightweight shader so the moving snow front
// reveals the same triangle centers and uses identical timing in both.
const freezeNoiseGLSL = /* glsl */ `
  float frostHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float frostNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(frostHash(i), frostHash(i + vec2(1.0, 0.0)), f.x),
      mix(frostHash(i + vec2(0.0, 1.0)), frostHash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float frostFbm(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 r = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += a * frostNoise(p);
      p = r * p * 2.08 + vec2(13.7, 7.3);
      a *= 0.50;
    }
    return v;
  }
`;
const freezeFrontGLSL = /* glsl */ `
  // Radial opening snow reveal wave expanding outward from the igloo base
  float radialDist = length(vWorldPos.xz);
  float revealRadius = mix(-3.0, 220.0, uLandscapeReveal);
  float leadRadius = revealRadius + uSnowFrontLead;
  float frontEdge = 0.0;
  float frostSheet = 0.0;
  float revealMistFeather = 0.0;
  if (uLandscapeReveal < 0.999) {
    // A corrugated freeze front advances one triangular facet at a time.
    // Once the ridge passes, shading remains continuous across facets.
    vec2 lattice = vWorldPos.xz / 0.48;
    lattice.y *= 1.15470054;
    lattice.x -= 0.5 * lattice.y;
    vec2 cell = floor(lattice) + (1.0 + step(1.0, dot(fract(lattice), vec2(1.0)))) / 3.0;
    vec2 center = vec2(cell.x + 0.5 * cell.y, 0.8660254 * cell.y) * 0.48;
    float facets = smoothstep(1.25, 3.35, leadRadius) * (1.0 - smoothstep(17.0, 30.0, leadRadius));
    vec2 frontPos = mix(vWorldPos.xz, center, facets);
    vec2 flow = vec2(dot(frontPos, windAlong), dot(frontPos, streamAcross));
    float nCoarse = frostFbm(flow * 0.34);
    float nFine = frostFbm(flow * 1.12 + vec2(nCoarse * 1.4, -nCoarse * 1.1));
    float farCalm = 1.0 - smoothstep(14.0, 28.0, radialDist);
    float stepWarp = ((nCoarse - 0.5) * 2.15 + (nFine - 0.5) * 0.95) * mix(0.24, 1.0, smoothstep(2.6, 5.8, leadRadius)) * farCalm;
    // A single arrival time for the fractured edge and the band of fresh snow.
    // The wind stretches lobes along the two lattice axes. A ridge delays its lee.
    vec2 fp=abs(flow*vec2(.98,1.04));
    float axis=max(fp.x,fp.y)+.31*min(fp.x,fp.y);
    float lobe=smoothstep(2.5,6.,leadRadius)*(1.-smoothstep(31.,54.,leadRadius));
    float arrival=mix(length(frontPos),axis,lobe)
      +stepWarp*(1.+.26*lobe)+lobe*(.36*clamp(vWorldPos.y,-1.,1.)+.60*sin(.69*flow.y+.33*flow.x));
    float dFront=arrival-leadRadius;
    if (dFront > 0.03) discard;

    // Razor-crisp icy blue-white jagged frost rim revealing sculpted terrain cleanly inside
    float rimWidth = mix(0.23, 0.75, nFine);
    float sheetWidth = mix(1.15, 3.45, nCoarse);
    float frontFade = (1.0 - smoothstep(0.36, 0.56, uLandscapeReveal)) * (.018 + .982 * farCalm);
    frontEdge = smoothstep(-rimWidth, 0.010, dFront) * mix(1.25, 1.85, nFine) * frontFade;
    float trailing = mix(dFront,length(vWorldPos.xz)-length(frontPos)+dFront,.8);
    frostSheet = smoothstep(-sheetWidth, 0.010, trailing) * mix(0.66, 1.22, nCoarse) * frontFade;
    revealMistFeather = smoothstep(-0.04, 0.03, dFront) * frontFade;
  }
`;

import {makeGroundStreamers} from './wind7/filaments.js';
const groundVertexGLSL = /* glsl */ `
  ${polarWindGLSL}
  uniform sampler2D uWindHeight;
  uniform float uTime;
  uniform float uVisibility;
  uniform float uLandscapeReveal;
  uniform float uSnowFrontLead;
  const vec2 fieldMin = vec2(${windMinX}.0, ${windMinZ}.0);
  const vec2 fieldMax = vec2(${windMaxX}.0, ${windMaxZ}.0);
  float groundY(vec2 xz) {
    vec2 texel = (xz - fieldMin) * ${samplesPerMetre}.0 + 0.5;
    return texture2D(uWindHeight, texel / vec2(textureSize(uWindHeight, 0))).r;
  }
  vec2 apronStream(float along, float side) {
    // Split the stream around the dome. exp(-q) >= 1-q keeps its radius >= 3.05 m.
    const float radiusSq = 3.05 * 3.05;
    float offset = sqrt(side * side + radiusSq * exp(-along * along / radiusSq));
    return along * windAlong + (side < 0.0 ? -offset : offset) * streamAcross;
  }
  float groundFade(vec2 xz, float depth) {
    vec2 edge = min(xz - fieldMin, fieldMax - xz);
    float dist = length(xz);
    // Exclude the entrance archway footprint (along ENTRANCE_ANGLE = -63.61 deg out to r = 4.4 m)
    // so blowing spindrift veils NEVER slice across the bottom of the left/right arch piers!
    const vec2 porchFwd = vec2(0.444478, 0.895790);
    const vec2 porchRight = vec2(porchFwd.y, -porchFwd.x);
    vec2 pRel = xz - vec2(-0.196, 0.285);
    float pAlong = dot(pRel, porchFwd);
    float pAcross = abs(dot(pRel, porchRight) - 0.176);
    float porchBlock = (1.0 - smoothstep(1.35, 1.95, pAcross))
                     * smoothstep(1.65, 2.25, pAlong) * (1.0 - smoothstep(4.25, 4.90, pAlong));
    float front = mix(-3.0, 170.0, uLandscapeReveal) + uSnowFrontLead;
    return uVisibility * (1.0 - porchBlock) * smoothstep(0.0, 1.8, min(edge.x, edge.y))
         * smoothstep(3.05, 3.55, dist) * smoothstep(1.4, 3.2, front - dist)
         * smoothstep(0.65, 2.3, depth) * (1.0 - smoothstep(25.0, 43.0, depth));
  }
`;

function makeGroundPowder(uniforms) {
  const count = 4200;
  const positions = new Float32Array(count * 3);
  let state = 3989421;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  for (let i = 0; i < count; i++) {
    positions[3 * i] = windMinX + (windMaxX - windMinX) * random();
    positions[3 * i + 1] = random(); // immutable seed; world Y comes from the height texture
    positions[3 * i + 2] = windMinZ + (windMaxZ - windMinZ) * random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      ${groundVertexGLSL}
      uniform float uPixelRatio;
      varying vec2 vAxis;
      varying float vStretch;
      varying float vOpacity;
      void main() {
        float seed = position.y;
        float phase = seed * 83.0;
        float travel = windTravel(uTime) * (1.28 + 0.78 * seed);
        vec2 path = fieldMin + mod(position.xz - fieldMin + windAlong * travel, fieldMax - fieldMin);
        vec2 xz = apronStream(dot(path, windAlong), dot(path, streamAcross));
        float eddy = sin(phase + uTime * 1.55 + dot(xz, windAlong) * 0.63);
        xz += streamAcross * (0.16 * eddy * smoothstep(3.25, 4.65, length(xz)));
        float h = groundY(xz);
        float ahead = groundY(xz + 0.22 * windAlong) - h;
        float loft = seed * seed * 0.86 + 0.14 * (0.5 + 0.5 * eddy)
                   + 0.12 * smoothstep(0.005, 0.09, ahead);
        vec4 view = modelViewMatrix * vec4(xz.x, h + mix(0.035, 0.42, loft), xz.y, 1.0);
        gl_Position = projectionMatrix * view;
        vec3 tangent = mat3(modelViewMatrix) * vec3(windAlong.x, ahead / 0.22, windAlong.y);
        vec2 axis = tangent.xy * -view.z + view.xy * tangent.z;
        vAxis = axis / max(length(axis), 0.0001);
        float streak = smoothstep(0.20, 0.88, fract(phase));
        vStretch = 4.2 + streak * 6.2;
        gl_PointSize = uPixelRatio * clamp((50.0 + seed * 36.0) / max(-view.z, 0.5), 3.0, 10.5)
                     * (1.0 + 1.25 * streak);
        vec2 seam = min(path - fieldMin, fieldMax - path);
        float glint = pow(max(0.0, sin(phase * 1.7 + uTime * 2.8)), 6.0);
        // Natural wind-driven ground powder skirting the foreground snow ridges (clears igloo cleanly)
        float iglooClearance = smoothstep(3.5, 5.6, length(xz));
        vOpacity = groundFade(xz, -view.z) * iglooClearance
                 * smoothstep(0.0, 1.3, min(seam.x, seam.y))
                 * (0.20 + 0.18 * seed + 0.14 * glint);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAxis;
      varying float vStretch;
      varying float vOpacity;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        q.y = -q.y;
        vec2 grain = vec2(dot(q, vAxis), dot(q, vec2(-vAxis.y, vAxis.x)) * vStretch);
        float feather = pow(1.0 - smoothstep(0.0, 0.25, dot(grain, grain)), 1.65);
        gl_FragColor = vec4(0.94, 0.97, 1.03, feather * vOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'Ground snow powder';
  points.frustumCulled = false;
  points.renderOrder = 1;
  return points;
}

function makeSpindriftVeils(uniforms) {
  // 18 terrain-hugging polar spindrift ribbons sweeping visibly across foreground ridges,
  // flanking the igloo apron, and trailing off the right snow shoulder into the misty pass.
  const lanes = [
    [-7.8, 2.2, 11.4, 1.65], [-9.4, 6.0, 11.8, 2.15], [-5.4, 4.2, 10.6, 1.75],
    [-2.8, 7.2, 11.2, 1.90], [0.8, 3.6, 10.2, 1.55], [4.2, 6.4, 11.6, 2.05],
    [7.4, 2.8, 11.0, 1.80], [8.2, -3.2, 12.2, 2.10], [-5.8, -4.4, 10.8, 1.85],
    [2.2, 10.8, 12.6, 2.45], [-0.8, -7.8, 13.4, 2.20], [-10.2, -1.0, 11.8, 1.95],
    [3.6, -1.6, 10.6, 1.65], [-6.8, 9.2, 12.0, 2.15], [6.4, 9.4, 12.2, 2.20],
    [-1.6, 5.2, 10.4, 1.55], [9.6, -0.4, 11.4, 1.90], [-4.2, 1.2, 9.8, 1.45],
  ];
  const columns = 48, rows = 6;
  const positions = [], uvs = [], indices = [];
  lanes.forEach(([along, side, length, width], lane) => {
    const first = positions.length / 3;
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        const u = column / columns, v = row / rows;
        positions.push(along + (u - 0.5) * length, lane * 2.37, side + (v - 0.5) * width);
        uvs.push(u, v);
        if (column === columns || row === rows) continue;
        const i = first + row * (columns + 1) + column;
        indices.push(i, i + columns + 1, i + 1, i + 1, i + columns + 1, i + columns + 2);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: /* glsl */ `
      ${groundVertexGLSL}
      varying vec2 vUv;
      varying vec2 vXZ;
      varying float vOpacity;
      void main() {
        vUv = uv;
        float phase = position.y;
        float along = position.x + 1.05 * sin(uTime * 0.54 + phase);
        float ripple = sin(along * 0.78 - uTime * 1.48 + phase);
        float side = position.z + 0.30 * ripple + 0.13 * sin(along * 1.57 - uTime * 1.25 + phase);
        vXZ = apronStream(along, side);
        float crest = (0.5 + 0.5 * ripple) * (1.0 - abs(uv.y * 2.0 - 1.0));
        vec4 view = modelViewMatrix * vec4(vXZ.x, groundY(vXZ) + 0.12 + 0.24 * crest, vXZ.y, 1.0);
        gl_Position = projectionMatrix * view;
        vOpacity = groundFade(vXZ, -view.z);
      }`,
    fragmentShader: /* glsl */ `
      ${polarWindGLSL}
      ${gustGLSL}
      uniform float uTime;
      varying vec2 vUv;
      varying vec2 vXZ;
      varying float vOpacity;
      void main() {
        vec2 edge = min(vUv, 1.0 - vUv);
        float feather = smoothstep(0.0, 0.24, edge.x) * smoothstep(0.0, 0.42, edge.y);
        float density = gustDensity(vXZ, windTravel(uTime) * 1.35);
        // 1:8 wind-sheared crisp polar spindrift filaments visibly skimming over dark foreground ridges
        vec2 flow = vec2(dot(vXZ, windAlong) - windTravel(uTime) * 1.75, dot(vXZ, streamAcross));
        float streak1 = texture2D(uWindNoise, flow * vec2(0.16, 1.35) / 64.0).r;
        float streak2 = texture2D(uWindNoise, (flow * vec2(0.38, 3.10) + vec2(11.3, 5.7)) / 64.0).r;
        float filaments = smoothstep(0.26, 0.78, 0.58 * streak1 + 0.42 * streak2);
        float wisp = smoothstep(0.14, 0.76, density) * (0.48 + 0.52 * filaments);
        float farVeilGate = smoothstep(5.15, 6.9, length(vXZ));
        gl_FragColor = vec4(0.90, 0.93, 0.99, 0.145 * wisp * feather * vOpacity * farVeilGate);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Surface spindrift veils';
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Single continuous hydraulically+thermally eroded glacial mountain valley terrain
 * with Cycles-baked Sun+Sky shadows, Contact AO, Right-Arch Bounce Glow,
 * World-Y Height Fog, drifting valley mist sheets, and full radial opening snow reveal.
 */
export function createV2Terrain(terrainGltf, textures, landscapeReveal, snowFrontLead, hoverUniforms, skyColors = null) {
  prepareTerrain(terrainGltf);
  const group = new THREE.Group();
  const fogScale = { value: 1.0 };
  const fogColorLow = skyColors?.horizon ?? { value: new THREE.Color('#b0b8c8') };
  const fogColorHigh = skyColors?.zenith ?? { value: new THREE.Color('#9ea7b8') };
  const daybreak = { value: 0 };
  const windTime = { value: 0 };
  const windVisibility = { value: 0 };
  const windNoise = makeWindNoise();

  const glacialTerrainMat = lean ? makeLeanTerrainMaterial(
    polarWindGLSL, gustGLSL, freezeNoiseGLSL, freezeFrontGLSL,
  ) : new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cfd6e2'),
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.14,
    normalMap: textures.snow008Nor,
    normalScale: new THREE.Vector2(1.45, 1.45),
  });

  if (localBounce) glacialTerrainMat.defines.FROSTLINE_APRON = 1;
  if (valley) glacialTerrainMat.defines.FROSTLINE_VALLEY = 1;
  if (drift) glacialTerrainMat.defines.FROSTLINE_DRIFT = 1;
  if (alpine) glacialTerrainMat.defines.FROSTLINE_ALPINE = 1;
  if (drift) glacialTerrainMat.defines.FROSTLINE_CUT = 1;
  glacialTerrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSurveySnow = {value:textures.slab};
    shader.uniforms.uTerrainBaked = { value: textures.terrainBaked };
    shader.uniforms.uTerrainErosion = { value: textures.terrainErosion };
    shader.uniforms.uSnow02Diff = { value: textures.snow02Diff };
    shader.uniforms.uSnow02Nor = { value: lean ? textures.driftNormals : textures.snow02Nor };
    shader.uniforms.uSnow008Diff = { value: textures.snow008Diff };
    shader.uniforms.uSnow008Ao = { value: textures.snow008Ao };
    shader.uniforms.uSnow014Rough = { value: textures.snow014Rough };
    shader.uniforms.uRockDiff = { value: textures.rockDiff };
    shader.uniforms.uRockNor = { value: textures.rockNor };
    shader.uniforms.uLandscapeReveal = landscapeReveal;
    shader.uniforms.uSnowFrontLead = snowFrontLead;
    shader.uniforms.uDaybreak = daybreak;
    shader.uniforms.uTime = windTime;
    shader.uniforms.uWindVisibility = windVisibility;
    shader.uniforms.uWindNoise = { value: windNoise };
    shader.uniforms.uHoverWorld = hoverUniforms.uHoverWorld;
    shader.uniforms.uHoverStrength = hoverUniforms.uHoverStrength;
    shader.uniforms.uIdleFocusWorld = hoverUniforms.uIdleFocusWorld ?? { value: new THREE.Vector3(0, -100, 0) };
    shader.uniforms.uBreathPhase = hoverUniforms.uBreathPhase ?? {value:0};
    shader.uniforms.uIdleStrength = hoverUniforms.uIdleStrength ?? { value: 0 };
    shader.uniforms.uPortalOpen = hoverUniforms.uPortalOpen ?? { value: 0 };
    shader.uniforms.uFogScale = fogScale;
    shader.uniforms.uFogColorLow = fogColorLow;
    shader.uniforms.uFogColorHigh = fogColorHigh;
    if (lean) return;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorldPos;\nvarying vec2 vMacroUv;\nvarying vec3 vWorldNorm;`)
      .replace('#include <worldpos_vertex>', /* glsl */ `
        #include <worldpos_vertex>
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vMacroUv = uv;
        vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
      `);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `
        #include <common>
        uniform sampler2D uTerrainBaked;
        uniform sampler2D uTerrainErosion;
        uniform sampler2D uSnow02Diff;
        uniform sampler2D uSnow02Nor;
        uniform sampler2D uSnow008Diff;
        uniform sampler2D uSnow008Ao;
        uniform sampler2D uSnow014Rough;
        uniform sampler2D uRockDiff;
        uniform sampler2D uRockNor;
        uniform float uLandscapeReveal;
        uniform float uSnowFrontLead;
        uniform float uDaybreak;
        uniform float uTime;
        uniform float uWindVisibility;
        ${polarWindGLSL}
        ${gustGLSL}
        uniform vec3 uHoverWorld;
        uniform float uHoverStrength;
        uniform vec3 uIdleFocusWorld;
        uniform float uIdleStrength;
        uniform float uPortalOpen;
        uniform float uFogScale;
        uniform vec3 uFogColorLow;
        uniform vec3 uFogColorHigh;
        varying vec3 vWorldPos;
        varying vec2 vMacroUv;
        varying vec3 vWorldNorm;

        ${freezeNoiseGLSL}
        // Lunar-regolith / frosted-sandblasted height field: soft lumpy mounds + shallow craters + ultra-fine mineral frost grain
        float regolithHeight(vec2 p, float fineGain) {
          float h = frostFbm(p * 0.78) * 0.58 + frostFbm(p * 2.15 + vec2(5.2, -3.7)) * 0.28;
          // Occasional small sunken lunar/wind-scoured micro-pits
          float pit = frostNoise(p * 1.45 + vec2(11.3, 4.1));
          float pitMask = 1.0 - smoothstep(0.06, 0.24, pit);
          h -= pitMask * 0.32;
          // Razor-sharp sandblasted / frosted powder micro-grain (never blurs like a stretched JPG!)
          float grain = (frostNoise(p * 7.5) * 0.55 + frostNoise(p * 17.5 + vec2(3.1, 8.7)) * 0.30 + frostNoise(p * 34.0) * 0.15);
          return h + (grain - 0.5) * 0.18 * fineGain;
        }
      `)
      .replace('#include <map_fragment>', /* glsl */ `
        ${freezeFrontGLSL}

        float camDist = length(cameraPosition - vWorldPos);
        // The opening camera starts high above the shelter. Classify the
        // local snowfield by distance to the foundation, not by camera range,
        // so it doesn't turn into smooth distant rock during the reveal.
        float nearMask = 1.0 - smoothstep(9.0, 20.0, radialDist);

        vec3 baked = texture2D(uTerrainBaked, vMacroUv).rgb;
        vec3 erode = texture2D(uTerrainErosion, vMacroUv).rgb;
        float bakedLight = baked.r;
        float contactAO  = smoothstep(0.06, 0.94, baked.g);
        float snowAccum  = erode.r;
        float gullyMask  = erode.g;
        float rockRidge  = erode.b;

        mat2 rot37 = mat2(0.7986, -0.6018, 0.6018, 0.7986);
        vec2 windAcross = vec2(ridgeAxis.y, -ridgeAxis.x);
        vec2 sastrugiUv = vec2(dot(vWorldPos.xz, ridgeAxis), dot(vWorldPos.xz, windAcross)) * vec2(0.11, 0.46);
        // Lunar-regolith / frosted-sandblasted snow: razor-sharp multi-scale matte mineral grain + shallow wind-pitted craters
        vec2 uvNearA = vWorldPos.xz * 0.24;
        vec2 uvNearB = (rot37 * vWorldPos.xz) * 0.42 + vec2(0.37, 0.19);
        #ifdef FROSTLINE_ALPINE
        // Follow slope curvature and shear each octave in a different
        // direction to avoid lining up the tile boundaries in world space.
        uvNearA += vWorldPos.y * vec2(-.14,.09) + .013 * vWorldPos.xz * vWorldPos.zx;
        uvNearB += vWorldPos.y * vec2(.16,.08);
        #endif
        vec2 uvGrit  = (rot37 * vWorldPos.xz) * 1.15 + vec2(0.13, 0.41);
        vec2 uvFarA  = vWorldPos.xz * 0.044;
        vec2 uvFarB  = (rot37 * vWorldPos.xz) * 0.092 + vec2(0.19, 0.53);

        // Distance-aware anti-aliased snow micro-grain (skipped on far mountains via nearMask early-out)
        float fineGain = 1.0 - smoothstep(8.0, 22.0, camDist);
        float regH = 0.0;
        vec2 regGrad = vec2(0.0);
        float sandGrit = 0.5;
        float lunarPit = 0.0;
        vec3 snowNear = vec3(0.75);
        float driftAO = 0.6;
        float scoopAO = 0.6;
        float snowRoughTex = 0.75;
        vec2 nXYNear = vec2(0.0);
        if (nearMask > 0.001) {
          #ifdef FROSTLINE_ALPINE
          // Photographic grain and occlusion replace three numerical height
          // evaluations per fragment. Keep both texture axes in world space.
          snowNear = mix(texture2D(uSnow02Diff, uvNearB).rgb, texture2D(uSnow008Diff, uvNearA).rgb, 0.42);
          driftAO = texture2D(uSnow008Ao, uvNearA).r;
          scoopAO = texture2D(uSnow008Ao, uvNearB * 1.15).r;
          regH = .25 + .25 * scoopAO;
          snowRoughTex = .41 + .44 * driftAO;
          #else
          regH = regolithHeight(vWorldPos.xz, fineGain);
          float regEps = mix(0.08, 0.036, fineGain);
          float regHx = regolithHeight(vWorldPos.xz + vec2(regEps, 0.0), fineGain);
          float regHz = regolithHeight(vWorldPos.xz + vec2(0.0, regEps), fineGain);
          regGrad = vec2(regH - regHx, regH - regHz) / regEps;
          sandGrit = frostNoise(vWorldPos.xz * 18.0) * 0.45
                   + frostNoise((rot37 * vWorldPos.xz) * 38.0 + vec2(4.7, 9.1)) * 0.35
                   + frostNoise(vWorldPos.xz * 72.0 + vec2(1.3, 6.2)) * 0.20;
          lunarPit = 1.0 - smoothstep(0.05, 0.22, frostNoise(vWorldPos.xz * 1.45 + vec2(11.3, 4.1)));

          snowNear = mix(texture2D(uSnow02Diff, uvNearB).rgb, texture2D(uSnow008Diff, uvNearA).rgb, 0.42);
          vec3 snowGrit = texture2D(uSnow02Diff, uvGrit).rgb;
          snowNear = mix(snowNear, snowNear * mix(vec3(0.92), vec3(1.08), snowGrit), 0.16);
          snowNear *= mix(1.0, mix(0.94, 1.06, sandGrit), fineGain * 0.22);
          driftAO = texture2D(uSnow008Ao, uvNearA).r;
          scoopAO = texture2D(uSnow008Ao, uvNearB * 1.15).r;
          snowRoughTex = texture2D(uSnow014Rough, uvNearB * 1.15).r * 0.58
                       + texture2D(uSnow014Rough, uvGrit * 0.85).r * 0.42;
          #endif
        }
        #ifdef FROSTLINE_ALPINE
        vec3 snowFar = texture2D(uSnow008Diff, uvFarB).rgb;
        #else
        vec3 snowFar  = mix(texture2D(uSnow02Diff, uvFarA).rgb, texture2D(uSnow008Diff, uvFarB).rgb, 0.42);
        #endif
        vec3 snowCol  = mix(snowFar * vec3(1.00, 1.01, 1.07), snowNear * vec3(0.44, 0.45, 0.51), nearMask);

        float granularAO = clamp(driftAO * 0.46 + scoopAO * 0.36 + clamp(regH * 1.15, 0.0, 1.0) * 0.18 - lunarPit * 0.18, 0.0, 1.0);
        float microAO = granularAO;
        // Right doorway snow slope is gentler wind-swept dust; left foreground mound has clean sculpted snow drifts.
        float rightSmooth = smoothstep(-1.2, 4.2, vWorldPos.x) * (1.0 - smoothstep(10.0, 16.0, radialDist));
        float aoFloor = mix(0.42, 0.74, rightSmooth);
        snowCol *= mix(1.0, mix(aoFloor, 1.12, smoothstep(0.10, 0.86, granularAO)), nearMask);

        // Keep rock strictly on distant steep alpine ridges & rightCrag — NEVER cobblestone gravel on foreground snow!
        vec3 rockNear = texture2D(uRockDiff, vWorldPos.xz * 0.24).rgb;
        vec3 rockFar  = texture2D(uRockDiff, vWorldPos.xz * 0.064).rgb;
        vec3 rockCol  = mix(rockFar * vec3(0.74, 0.76, 0.83), rockNear * vec3(0.36, 0.39, 0.47), nearMask);

        float knoll = nearMask * (1.0 - smoothstep(-1.8, 3.6, vWorldPos.x))
                    * smoothstep(0.8, 4.4, vWorldPos.z) * smoothstep(3.6, 5.2, radialDist);
        float rightCrag = smoothstep(5.2, 9.6, vWorldPos.x) * (1.0 - smoothstep(23.5, 29.5, vWorldPos.x))
                        * smoothstep(-15.5, -6.2, vWorldPos.z) * (1.0 - smoothstep(32.0, 50.0, camDist));
        float alpineRock = (1.0 - nearMask * 0.92) * clamp(rockRidge * 0.20 + gullyMask * 0.08 * (1.0 - snowAccum * 0.72), 0.0, 0.28);
        float knollDetail = knoll * (1.0 - smoothstep(-2.8, -1.4, vWorldPos.x));
        float exposedSlate = rightCrag * smoothstep(0.24, 0.56, rockRidge) * 0.36;
        float windSnow = knollDetail;
        float rockCover = clamp(max(alpineRock, exposedSlate), 0.0, 0.42);
        vec3 baseCol = mix(snowCol, rockCol, rockCover);
        vec3 cragRockCol = rockNear * vec3(0.38, 0.41, 0.49);
        float cragExpose = rightCrag * smoothstep(0.26, 0.62, rockRidge + 0.20 * gullyMask);
        baseCol = mix(baseCol, cragRockCol, 0.30 * cragExpose);
        baseCol *= mix(vec3(1.0), vec3(0.80, 0.82, 0.90), gullyMask * 0.22 * nearMask + gullyMask * 0.08);

        // Combine photogrammetric snow normals (soft wind-packed drifts without harsh high-freq regolith grit)
        if (nearMask > 0.001) {
          vec3 nDrift = texture2D(normalMap, uvNearA).xyz * 2.0 - 1.0;
          vec3 nPacked = texture2D(uSnow02Nor, uvNearB).xyz * 2.0 - 1.0;
          #ifdef FROSTLINE_ALPINE
          nXYNear = nDrift.xy * .63 + nPacked.xy * .83;
          nXYNear *= mix(1., .68, rightSmooth);
          #else
          vec3 nGrit = texture2D(uSnow02Nor, uvGrit).xyz * 2.0 - 1.0;
          vec3 nCrag = texture2D(uRockNor, vWorldPos.xz * 0.26 + vec2(0.13, -0.29)).xyz * 2.0 - 1.0;
          nXYNear = nDrift.xy * 0.42 + nPacked.xy * 0.71 + nGrit.xy * 0.44 + regGrad * mix(0.12, 0.18, fineGain);
          nXYNear *= mix(1.0, 0.69, rightSmooth);
          nXYNear = mix(nXYNear, nCrag.xy * 0.82 + nPacked.xy * 0.59, exposedSlate);
          #endif
        }

        vec3 nFar1 = texture2D(normalMap, uvFarA * 1.1).xyz * 2.0 - 1.0;
        vec3 nFar2 = texture2D(uSnow02Nor, uvFarB * 1.2).xyz * 2.0 - 1.0;
        // Keep compacted snow in the valley. Use the exposed rock's relief
        // only where the wind has stripped a crest above the snow line.
        float scarp = smoothstep(0.1, 0.58, 1.0 - vWorldNorm.y + 0.21 * rockRidge);
        vec2 escarpment = texture2D(uRockNor, uvFarB * 0.85 + vWorldPos.y * vec2(.016, .027)).xy * 2.0 - 1.0;
        vec2 nXYFar = nFar1.xy * 0.50 + nFar2.xy * 0.39 + scarp * escarpment * 0.21;

        // Sheltered snow on the low right shoulder has silky wind-swept softness.
        vec2 shoulderOffset = (vWorldPos.xz - vec2(8.8, -1.4)) / vec2(6.2, 6.8);
        float shoulderSnow = (1.0 - smoothstep(0.35, 1.0, length(shoulderOffset))) * snowAccum;
        vec2 nXY = mix(nXYFar, nXYNear * (1.0 - 0.26 * shoulderSnow), nearMask);
        vec3 wN = normalize(vWorldNorm);
        vec3 refAxis = abs(wN.z) < 0.99 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
        vec3 wT = normalize(cross(refAxis, wN));
        vec3 wB = normalize(cross(wN, wT));
        vec2 windUv = vec2(dot(vWorldPos.xz, ridgeAxis), dot(vWorldPos.xz, windAcross)) * vec2(0.18, 0.72);
        float windTilt = texture2D(normalMap, windUv + vec2(0.30, -0.40)).g * 2.0 - 1.0;
        vec3 crosswind = vec3(windAcross.x, 0.0, windAcross.y);
        crosswind -= wN * dot(wN, crosswind);
        float baseSkirt = 1.0 - smoothstep(2.75, 4.15, radialDist);
        vec3 perturbedW = normalize(mix(wN + wT * nXY.x + wB * nXY.y + crosswind * (0.14 * windTilt * windSnow), wN, 0.24 * baseSkirt));

        // Wind-scoured polar sastrugi hard-crust snow lighting (crisp raking ridges + deep cool-slate troughs)
        vec3 shadowTone = mix(vec3(0.82, 0.84, 0.90), vec3(0.16, 0.18, 0.24), nearMask);
        vec3 litTone = mix(vec3(1.10, 1.11, 1.18), vec3(1.22, 1.23, 1.28), nearMask);
        vec3 raytracedShade = mix(shadowTone, litTone, smoothstep(0.08, 0.84, bakedLight));
        raytracedShade = mix(raytracedShade, max(raytracedShade, vec3(0.76, 0.77, 0.83)), shoulderSnow);
        float leftBankShade = nearMask * (1.0 - smoothstep(-11.5, -0.2, vWorldPos.x)) * 0.54;
        baseCol *= raytracedShade * mix(vec3(1.0), vec3(0.50, 0.52, 0.58), leftBankShade);
        baseCol *= mix(vec3(1.0), mix(vec3(0.68, 0.71, 0.78), vec3(1.04, 1.05, 1.09), smoothstep(0.14, 0.78, bakedLight)), rightCrag * 0.42);
        float sunFace = dot(perturbedW, normalize(vec3(0.82, 0.40, -0.40)));
        // Sharper wind-scoured snow crust contrast (raking side-light carves crisp sastrugi ridges & deep shadow grooves)
        float snowWrap = pow(clamp(sunFace * 0.5 + 0.5, 0.0, 1.0), 1.80);
        float sastrugiRidge = pow(1.0 - abs(windTilt), 2.4) * smoothstep(0.35, 0.85, granularAO);
        float farAlpineContrast = (1.0 - nearMask) * smoothstep(2.0, 14.0, vWorldPos.y);
        baseCol *= mix(1.0, mix(0.84, 1.12, smoothstep(-0.14, 0.64, sunFace)), farAlpineContrast * 0.52);
        float reliefAmp = nearMask * mix(0.66, 0.27, rightSmooth);
        baseCol *= mix(vec3(1.0), mix(vec3(0.44, 0.46, 0.52), vec3(1.40, 1.42, 1.46), clamp(snowWrap * (0.44 + 0.56 * granularAO) + 0.16 * sastrugiRidge, 0.0, 1.12)), reliefAmp);
        // Subtle crisp frost brink brightening along wind-scoured sastrugi ridges
        vec3 viewDirSnow = normalize(cameraPosition - vWorldPos);
        float snowSheen = pow(1.0 - clamp(dot(perturbedW, viewDirSnow), 0.0, 1.0), 3.4) * nearMask * (1.0 - rockCover);
        baseCol += vec3(0.10, 0.11, 0.14) * snowSheen * (0.40 + 0.60 * granularAO);
        float frostCrest = smoothstep(0.28, 0.74, sunFace) * smoothstep(0.58, 0.90, granularAO);
        baseCol *= mix(vec3(1.0), mix(vec3(0.82, 0.83, 0.87), vec3(1.20, 1.22, 1.26), frostCrest), knoll);
        float windLip = smoothstep(0.010, 0.14, -windTilt) * smoothstep(0.66, 0.90, granularAO);
        baseCol *= mix(vec3(1.0), vec3(1.04, 1.05, 1.07) + vec3(0.18 * windLip - 0.06 * frostCrest), windSnow);
        // Tight contact shadow anchoring the igloo base and archway firmly onto the snow
        baseCol *= mix(vec3(0.14, 0.16, 0.23), vec3(1.0), 0.14 + 0.86 * contactAO);
        // The light bake is too coarse for the inside edge of the tunnel.
        // Measure the distance to the two piers and dome in their rest frame.
        const vec2 doorForward = vec2(0.444478, 0.895790);
        const vec2 doorRight = vec2(doorForward.y, -doorForward.x);
        vec2 local = vWorldPos.xz - vec2(-0.196, 0.285);
        float doorAlong = dot(local, doorForward);
        float lateral = dot(local, doorRight) - 0.176;
        #ifdef FROSTLINE_APRON
        // Local extents measured on the two base stones below y=10 cm.
        #ifdef FROSTLINE_CUT
        // The hand-built version flares slightly on the way out of the arch.
        float center = .11 + .12 * (doorAlong - 3.33);
        vec2 pier = abs(vec2(doorAlong - 3.33, abs(lateral - center) - .89)) - vec2(.85,.338);
        #else
        vec2 pier = abs(vec2(doorAlong - 3.33, abs(lateral) - .95)) - vec2(mix(.86,.95,step(0.,lateral)), .35);
        #endif
        float gap = max(0.0, min(length(local) - 2.68, length(max(vec2(0.0), pier))));
        #else
        vec2 pier = abs(vec2(doorAlong - 3.36, abs(lateral) - 0.94)) - vec2(0.735, 0.33);
        float gap = max(0.0, min(length(local) - 2.71, length(max(vec2(0.0), pier))));
        #endif
        float seal = 1.0 - exp(-9.5 * gap);
        float shade = exp(-1.28 * gap) * (1.0 - smoothstep(0.18, 2.0, lateral));
        float sheltered = 1.0 - smoothstep(0.0, 2.6, gap);
        baseCol *= mix(vec3(1.0), vec3(0.36, 0.39, 0.50), shade) * mix(0.36, 1.0, seal);
        float litShoulder = smoothstep(3.2, 5.5, radialDist) * (1.0 - smoothstep(6.6, 9.4, radialDist))
                          * (1.0 - smoothstep(0.0, 4.8, vWorldPos.z));
        float easternShelf = smoothstep(0.2, 3.8, vWorldPos.x) * nearMask;
        baseCol *= 1.0 + 0.27 * litShoulder + 0.22 * easternShelf;
        baseCol *= mix(1.0, 0.78, smoothstep(1.8, 6.0, vWorldPos.z) * rightSmooth);
        // Freshly crystallizing snow front keeps sharp icy-blue frost rim while exposing dark snow texture right behind it
        vec3 crystalWhite = mix(vec3(0.76, 0.86, 0.98), vec3(0.96, 0.99, 1.04), clamp(microAO, 0.0, 1.0));
        baseCol = mix(baseCol, crystalWhite, clamp(frostSheet * 0.44, 0.0, 0.46));
        diffuseColor.rgb = baseCol;
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `
        #include <roughnessmap_fragment>
        // Bone-dry lunar-regolith / frosted-sandblasted matte roughness (0.94..0.99, zero waxy plastic reflection!)
        float windCrust = clamp(smoothstep(0.28, 0.82, snowRoughTex) * 0.55 + smoothstep(0.35, 0.88, granularAO) * 0.45, 0.0, 1.0);
        float snowRough = mix(0.99, 0.92, windCrust * (0.30 + 0.70 * clamp(sunFace, 0.0, 1.0)));
        roughnessFactor = clamp(mix(snowRough, 0.96, rockCover), 0.92, 0.99);
      `)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        normal = normalize((viewMatrix * vec4(perturbedW, 0.0)).xyz);
      `)
      .replace('#include <lights_fragment_end>', /* glsl */ `
        #include <lights_fragment_end>
        // Open sky lights the knoll's shaded snow. Fade the fill out on already-lit crests.
        float diffuseLuma = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722));
        float knollSkylight = knoll * contactAO * uDaybreak * (1.0 - smoothstep(0.075, 0.17, diffuseLuma));
        float skyFill = 0.038 + 0.025 * windSnow - 0.012 * exposedSlate;
        reflectedLight.indirectDiffuse += snowCol * (skyFill * knollSkylight);
        // Sunlit ice-crystal micro-glint (hash-grid, zero texture cost, strictly gated to lit snow near camera)
        float glintCell = fract(sin(dot(floor(vWorldPos.xz * 95.0), vec2(127.1, 311.7))) * 43758.5453);
        float glint = step(0.994, glintCell) * pow(0.5 + 0.5 * sin(uTime * 4.5 + glintCell * 40.0), 3.0);
        float litGate = clamp(sunFace * 1.8 + 0.15, 0.0, 1.0) * nearMask * (1.0 - rockCover) * smoothstep(0.35, 0.90, uDaybreak) * (1.0 - sheltered) * 0.22;
        reflectedLight.directSpecular += vec3(0.85, 0.92, 1.0) * glint * litGate * 0.22;
        reflectedLight.indirectDiffuse += vec3(0.088, 0.093, 0.106)
          * (litShoulder + 0.55 * easternShelf) * uDaybreak * seal
          * (0.25 + 0.75 * granularAO) * (1.0 - 0.86 * shade);
        float apronSkylight = smoothstep(0.18, 1.85, gap) * nearMask * (1.0 - 0.58 * rightCrag);
        reflectedLight.indirectDiffuse += vec3(0.068, 0.070, 0.078) * apronSkylight
          * smoothstep(-1.4, 2.85, vWorldPos.x) * uDaybreak;
        #ifdef FROSTLINE_APRON
        // Diffuse sky seen by the shadowed floor. Keep a narrow, dark contact
        // strip, then restore snow light at a shorter range than the coarse bake.
        float recess = smoothstep(.16, 1.1, -lateral) * smoothstep(-.7, 1.0, local.y);
        float bounceArea = (1. - smoothstep(.38, 1.86, gap)) * (1. - exp(-13. * gap));
        #ifdef FROSTLINE_VALLEY
        bounceArea = (1. - smoothstep(.75, 2.05, gap)) * (1. - exp(-3.6 * gap));
        bounceArea *= .57 + .95 * clamp(sunFace, 0., 1.);
        #ifdef FROSTLINE_ALPINE
        bounceArea *= .68 + .9 * smoothstep(.10, .83, gap);
        #endif
        #endif
        reflectedLight.indirectDiffuse += vec3(.076, .081, .098) * bounceArea * recess
          * (.44 + .62 * granularAO) * uDaybreak;
        #endif
        if (nearMask * uWindVisibility > 0.001) {
          float powder = gustDensity(vWorldPos.xz, windTravel(uTime));
          float film = nearMask * uWindVisibility * smoothstep(2.95, 3.65, radialDist)
                     * (1.0 - 0.85 * rockCover) * (0.35 + 0.65 * contactAO);
          reflectedLight.indirectDiffuse += vec3(0.016, 0.018, 0.024) * powder * powder * film * (1.0 - sheltered);
        }
      `)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        #include <emissivemap_fragment>
        // Focused, luminous doorway snow bounce aligned to ENTRANCE_ANGLE = -63.61 deg (Three XZ: +0.4445, +0.8958).
        // Tight threshold radius + crisp snow crust micro-AO relief avoids flat milky apron pancake (Igloo Ref!).
        // Spill from the opening reaches the eastern bank beyond the far jamb.
        // Keep a separate small, brighter core and let it widen on interaction.
        float exteriorDoorMask = smoothstep(2.1, 3.32, doorAlong) * smoothstep(-0.5, 0.58, lateral);
        vec2 mouth = vec2(doorAlong - 3.88, lateral - 1.6);
        vec2 spillUV = mouth / vec2(2.6, 2.65);
        float mouthMask = exp(-dot(spillUV, spillUV)) * exteriorDoorMask;
        float bounceRelief = mix(0.26, 1.32, smoothstep(0.16, 0.86, granularAO)) * (0.50 + 0.50 * clamp(sunFace * 0.65 + perturbedW.y * 0.55, 0.0, 1.0));
        float bounceGlow = mouthMask * mix(0.18, 0.31, baked.b) * bounceRelief * smoothstep(0.35, 0.92, uDaybreak);
        vec2 threshUV = mouth / (vec2(0.78, 1.08) + 0.44 * uPortalOpen);
        float threshPool = exp(-dot(threshUV, threshUV)) * exteriorDoorMask * (0.90 + 0.62 * uPortalOpen)
                         * mix(0.18, 1.0, seal) * bounceRelief * smoothstep(0.35, 0.92, uDaybreak);
        #ifdef FROSTLINE_APRON
        // The far jamb blocks light on its inner face. The exterior bank
        // is lit higher up the slope and does not follow the hovering stone.
        float sunlitBank = smoothstep(.99, 1.72, lateral) * (1. - smoothstep(3.93, 5.14, doorAlong));
        vec2 bankUV = vec2(doorAlong - 3.22, lateral - 2.47) / vec2(1.04, 1.86);
        threshPool = exp(-dot(bankUV, bankUV)) * sunlitBank * (.84 + .14 * uPortalOpen)
                   * bounceRelief * smoothstep(.35,.92,uDaybreak) * seal;
        #ifdef FROSTLINE_DRIFT
        threshPool *= 1.44;
        bounceGlow += .029 * smoothstep(2.6, 4.0, doorAlong) * exp(-lateral * lateral) * seal * uDaybreak;
        #endif
        bounceGlow *= mix(.05, .97, sunlitBank);
        #endif
        vec3 toHover = uHoverWorld - vWorldPos;
        float hoverDist = length(toHover);
        float hoverFacing = max(0.28, dot(perturbedW, normalize(vec3(toHover.x, 1.65, toHover.z))));
        float dynBounce = exp(-hoverDist * 0.44) * uHoverStrength * 0.66 * bounceRelief * hoverFacing;
        vec3 toIdle = uIdleFocusWorld - vWorldPos;
        float idleDist = length(toIdle);
        float idleFacing = max(0.28, dot(perturbedW, normalize(vec3(toIdle.x, 1.65, toIdle.z))));
        float idleBounce = exp(-idleDist * 0.34) * uIdleStrength * 0.95 * bounceRelief * idleFacing;
        #ifdef FROSTLINE_APRON
        float underArch = smoothstep(2.1, 3.1, doorAlong) * (1. - smoothstep(4.28, 5.58, doorAlong))
                        * (1. - smoothstep(.45, 1.61, abs(lateral)));
        float spillScreen = (1. - smoothstep(4.3, 6.4, radialDist)) * max(underArch, .70 * sunlitBank);
        dynBounce *= 1. - .69 * spillScreen;
        idleBounce *= 1. - .72 * spillScreen;
        #endif
        // Crisp narrow icy crystallization edge along the advancing frost front
        float crystalGrain = clamp(snowNear.r * 0.62 + microAO * 0.38, 0.0, 1.0);
        totalEmissiveRadiance += mix(vec3(0.84, 0.90, 0.98), vec3(0.98, 0.995, 1.03), clamp(snowNear.r, 0.0, 1.0)) * bounceGlow;
        totalEmissiveRadiance += vec3(0.92, 0.97, 1.06) * threshPool;
        totalEmissiveRadiance += vec3(0.90, 0.96, 1.08) * (dynBounce + idleBounce) * mix(0.22, 0.92, seal);
        totalEmissiveRadiance += mix(vec3(0.74, 0.88, 1.06), vec3(1.12, 1.20, 1.32), crystalGrain) * (frostSheet * 0.66 + frontEdge * 0.74);
        float openingScatter = smoothstep(0.001, 0.016, uLandscapeReveal) * (1.0 - smoothstep(0.085, 0.41, uLandscapeReveal));
        float behindDome = smoothstep(0.12, 3.35, local.x - local.y * 0.48)
                         * (1.0 - smoothstep(3.45, 7.0, length(local)));
        totalEmissiveRadiance += vec3(.76, .89, 1.16) * openingScatter * (0.13 + 1.87 * behindDome)
                              * (0.28 + 0.72 * granularAO) * mix(.42, 1.0, seal);
        // The west bank catches the low sun on its inner, wind-scoured face.
        float westBank = (1.0 - smoothstep(-4.3, -2.3, vWorldPos.x))
                       * (1.0 - smoothstep(.75, 4.15, abs(vWorldPos.z + 1.6))) * nearMask;
        totalEmissiveRadiance += vec3(.225, .237, .29) * westBank * uDaybreak
                              * (0.31 + 0.91 * smoothstep(-.15, .76, sunFace));
      `)
      .replace('#include <fog_fragment>', /* glsl */ `
        float dist = length(cameraPosition - vWorldPos);
        // Keep background mountain slopes & peaks clear and crisp (matching Igloo's clear alpine backdrop);
        // concentrate mist strictly in the low valley floor / saddle below y = 4.5 m and very far horizon.
        float dFog = max(0.0, dist - 38.0);
        float distFog = 1.0 - exp(-pow(dFog * 0.0052 * uFogScale, 1.05));
        float valleyBand = 1.0 - smoothstep(-2.0, 4.6, vWorldPos.y);
        float heightMist = valleyBand * (1.0 - exp(-max(0.0, dist - 24.0) * 0.041 * uFogScale))
                         * 0.65 * smoothstep(5.1, 17.0, radialDist);
        float peakClarity = smoothstep(2.5, 11.5, vWorldPos.y);
        float eastHorizonHaze = smoothstep(4.0, 24.0, vWorldPos.x) * smoothstep(34.0, 78.0, dist);
        float farBoost = smoothstep(46.0, 102.0, dist) * mix(0.48, 0.18, peakClarity) + 0.48 * eastHorizonHaze;
        float fogCap = clamp(mix(0.76, 0.40, peakClarity) + 0.28 * eastHorizonHaze, 0.0, 0.84);
        float fogAmt = clamp(max(distFog + farBoost * 0.58, heightMist), 0.0, fogCap) * (1.0 - 0.55 * rightCrag);
        // Screen-diagonal polar atmospheric gradient fog (upper-right silvery mist -> lower-left cool slate)
        vec3 fogCol = mix(uFogColorHigh, uFogColorLow, clamp(valleyBand * 0.82 + 0.18, 0.0, 1.0));
        float diagPolarMist = smoothstep(-4.0, 26.0, vWorldPos.x + vWorldPos.y * 0.9) * smoothstep(26.0, 74.0, dist);
        fogCol = mix(fogCol, uFogColorLow * 1.18, clamp(eastHorizonHaze * 0.65 + diagPolarMist * 0.35, 0.0, 0.85));
        float dayFog = smoothstep(0.0, 0.85, uDaybreak);
        vec3 openMist = vec3(0.36, 0.39, 0.45);
        fogCol = mix(openMist, fogCol, dayFog);
        // Distant snow receives a broad, cool skylight through the valley haze.
        float farSlope = smoothstep(28.0, 53.0, dist) * dayFog * (1.0 - nearMask);
        float east = smoothstep(-18.0, 26.0, vWorldPos.x);
        fogAmt = mix(fogAmt, max(fogAmt, 0.41 + 0.11 * east), farSlope);
        fogCol = mix(fogCol, mix(vec3(.463, .487, .558), vec3(.98, 1.04, 1.21), east),
                     farSlope * (0.84 + 0.16 * smoothstep(85.0, 117.0, dist)));
        fogAmt = mix(fogAmt, 0.54, dayFog * smoothstep(84.0, 110.0, dist));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogCol, clamp(max(fogAmt, revealMistFeather * 0.16), 0.0, 1.0));
        // Small windward crests survive under the diffuse light of an overcast
        // sky. Keep texture locked to the surface, including at oblique angles.
        vec2 strataUv = vec2(vWorldPos.x + 0.27 * vWorldPos.z,
                             vWorldPos.z - 0.35 * vWorldPos.x + 0.58 * vWorldPos.y);
        vec2 crust = texture2D(uRockNor, strataUv * vec2(.14, .19)).xy * 2.0 - 1.0;
        vec2 fineCrust = texture2D(uRockNor, strataUv * vec2(.68, .91) + vec2(.19,.63)).xy * 2.0 - 1.0;
        float detail = dot(crust * .49 + fineCrust * .51, vec2(.84,.54));
        float windward = smoothstep(3.1, 5.0, radialDist) * nearMask;
        float bank = smoothstep(-4.8, -1.25, vWorldPos.x) * smoothstep(2.0, 6.4, vWorldPos.z);
        float liftSnow = mix(.78, 1.27, bank);
        gl_FragColor.rgb *= mix(vec3(1.0), vec3(1.04, 1.01, .958) * liftSnow, windward * dayFog);
        gl_FragColor.rgb *= max(.52, 1.0 + detail * windward * dayFog * 0.70);
        float farRelief = dot(nFar1.xy + nFar2.xy, vec2(0.52, 0.92)) + 0.33 * escarpment.x;
        #ifndef FROSTLINE_DRIFT
          gl_FragColor.rgb *= 1.0 + 0.14 * farRelief * farSlope + .21 * detail * farSlope * (1. - .52 * east);
        #endif
        #ifdef FROSTLINE_VALLEY
        // Use the same coordinate frame as the displacement field. Snow ribs
        // are sheared across the valley and broken up by the height gradient.
        vec2 valleyXZ = vec2(dot(vWorldPos.xz, vec2(.975,.226)) - .88,
                              dot(vWorldPos.xz, vec2(-.226,.975)) + .2);
        float westCliff = (1. - smoothstep(-7., 9., valleyXZ.x)) * smoothstep(7., 10., vWorldPos.y)
                        * (1. - smoothstep(54., 75., -valleyXZ.y));
        float strataHeight = .22 * valleyXZ.x + vWorldPos.y - .26 * valleyXZ.y;
        vec2 rockUV = vec2(valleyXZ.x - .44 * vWorldPos.y, strataHeight);
        #ifdef FROSTLINE_ALPINE
        rockUV += vec2(.008 * valleyXZ.x * vWorldPos.y,
                       .012 * valleyXZ.x * valleyXZ.x - .11 * vWorldPos.y);
        #endif
        vec2 relief = texture2D(uRockNor, rockUV * vec2(.035,.105)).xy * 2. - 1.;
        vec2 reliefFine = texture2D(uRockNor, rockUV * vec2(.092,.24)).xy * 2. - 1.;
        float iceRibs = dot(.61 * relief + .39 * reliefFine, vec2(.82,.57));
        float farBank = smoothstep(31., 39., -valleyXZ.y) * (1. - smoothstep(66., 96., -valleyXZ.y));
        float cliffLight = clamp(.93 + .72 * iceRibs + .33 * (vWorldNorm.x + .12), .52, 1.49);
        #ifdef FROSTLINE_DRIFT
        #ifdef FROSTLINE_ALPINE
        cliffLight = clamp(.91 + .32 * iceRibs + .30 * vWorldNorm.x, .55, 1.39);
        #else
        cliffLight = clamp(.79 + .41 * iceRibs + .34 * vWorldNorm.x, .52, 1.39);
        #endif
        // Transition from exposed ribs into the sheltered snow basin with
        // gradually less relief down-slope. Suppress stretched XZ projection.
        vec2 lamina = vec2(valleyXZ.x, vWorldPos.y - .38 * valleyXZ.y);
        float banding = texture2D(uRockNor, lamina * vec2(.022,.124)).r * 2. - 1.;
        float basin = farSlope * (1. - westCliff) * (1. - smoothstep(66., 95., -valleyXZ.y));
        float leeward = 1. - smoothstep(-10., 12., valleyXZ.x);
        #ifdef FROSTLINE_ALPINE
        float saddle = smoothstep(31., 38., -valleyXZ.y) * (1. - smoothstep(66., 83., -valleyXZ.y));
        float ridgeLine = smoothstep(4., 8.4, vWorldPos.y) * (1. - smoothstep(13., 17., vWorldPos.y));
        float westShade = 1. - smoothstep(-14., 0., valleyXZ.x);
        float ridgeShadow = saddle * ridgeLine * (1. - westShade);
        float valleyLight = .92 + .072 * westShade + .12 * banding;
        gl_FragColor.rgb *= mix(1., valleyLight, basin);
        gl_FragColor.rgb *= 1. + dayFog * ridgeShadow * (.22 * iceRibs - .42);
        // Raking light on separate depth planes, including the distant peak.
        float backPeak = smoothstep(75., 88., -valleyXZ.y);
        float eastScarp = smoothstep(5.,15.,valleyXZ.x) * (1. - smoothstep(34.,44.,-valleyXZ.y));
        gl_FragColor.rgb *= 1. + farSlope * ((-.085 + .17 * vWorldNorm.x + .09 * iceRibs) * backPeak
                                + (.13 * iceRibs + .22 * vWorldNorm.x) * eastScarp);
        gl_FragColor.rgb *= mix(vec3(1.), vec3(.986,1.,1.074), farSlope * east);
        #else
        gl_FragColor.rgb *= mix(1., 1.06 - .23 * leeward + .088 * banding, basin);
        #endif
        #endif
        gl_FragColor.rgb *= mix(1., cliffLight, westCliff * farBank * dayFog);
        float flank = smoothstep(4.7, 6.4, valleyXZ.x) * (1. - smoothstep(-7.5, -.2, valleyXZ.y))
                    * (1. - smoothstep(12., 18., -valleyXZ.y));
        vec2 crustUV = vec2(valleyXZ.x, valleyXZ.y - .48 * valleyXZ.x + .28 * vWorldPos.y);
        #ifdef FROSTLINE_DRIFT
        crustUV = vec2(crustUV.x * 2.47, crustUV.y + 1.06 * max(0.,crustUV.y - 5.));
        #ifdef FROSTLINE_ALPINE
        crustUV += vWorldPos.y * vec2(-.72, .34) + vec2(.047 * valleyXZ.x * valleyXZ.y,
                        .126 * valleyXZ.x * valleyXZ.x);
        #endif
        #endif
        vec2 snowChips = texture2D(uRockNor, crustUV * vec2(.34,.54)).xy * 2. - 1.;
        vec2 snowRibs = texture2D(uSnow02Nor, crustUV * vec2(.41,.94)).xy * 2. - 1.;
        float crystal = dot(.68 * snowChips + .32 * snowRibs, vec2(.88,.47));
        float lip = smoothstep(7.7, 9.1, valleyXZ.y - .53 * (valleyXZ.x + 1.9))
                  * (1. - smoothstep(-2.7, 2.2, valleyXZ.x));
        float westFace = (1. - smoothstep(-5., -2.6, valleyXZ.x)) * (1. - smoothstep(1., 4.4, abs(valleyXZ.y + 1.4)));
        float grain = .56 + .63 * lip + .45 * westFace;
        float tint = 1. - .39 * flank - .11 * lip + .14 * westFace;
        #ifdef FROSTLINE_DRIFT
        flank = smoothstep(4.6, 6., valleyXZ.x) * (1. - smoothstep(-2.5, .5, valleyXZ.y))
              * (1. - smoothstep(11., 15., -valleyXZ.y));
        tint = 1. - .53 * flank + .18 * westFace;
        #ifdef FROSTLINE_ALPINE
        float bankWind = smoothstep(3.4, 7.2, valleyXZ.y);
        float foreShade = 1. - smoothstep(-3.45,-2.2,valleyXZ.x);
        float windLipLight = 1. - smoothstep(.15, 1.72, abs(valleyXZ.y - .53 * (valleyXZ.x + 1.9) - 8.7));
        float packedSnow = smoothstep(-1.25, 2.1, valleyXZ.x);
        tint = 1. - .67 * flank + .14 * westFace + bankWind *
               (-.015 - .28 * foreShade - .17 * packedSnow + .13 * windLipLight);
        grain = .39 + .39 * lip + .37 * westFace;
        vec2 sastrugi = vec2(valleyXZ.x + .21 * valleyXZ.y, valleyXZ.y - .48 * valleyXZ.x)
                      + vWorldPos.y * vec2(.31,-.17);
        float runnel = texture2D(uRockNor, sastrugi * vec2(.195,1.16), -.2).r - .5;
        gl_FragColor.rgb *= 1. + runnel * nearMask * bankWind * (.94 - .28 * packedSnow);
        gl_FragColor.rgb *= mix(vec3(1.), vec3(1.037,1.,.958), nearMask * bankWind * dayFog);
        gl_FragColor.rgb += vec3(.053,.064,.090) * farSlope * east * east;
        #else
        float runnel=texture2D(uRockNor,vec2(valleyXZ.x+.21*valleyXZ.y, valleyXZ.y-.48*valleyXZ.x)*vec2(.24,1.32),-.55).r-.5;
        gl_FragColor.rgb *= 1.+runnel*.92*nearMask*smoothstep(4.,7.,valleyXZ.y);
        gl_FragColor.rgb += vec3(.084,.096,.108)*farSlope*east*east;
        grain = .50 + .59 * lip + .4 * westFace;
        #endif
        #endif
        gl_FragColor.rgb *= mix(1., tint * clamp(1. + grain * crystal, .49, 1.62),
                                dayFog * nearMask * smoothstep(.035,.36,gap));
        #endif
      `);
  };
  glacialTerrainMat.customProgramCacheKey = () => lean ? 'frostline-r3-lean' : alpine ? 'frostline-r3-alpine' : drift ? 'frostline-r2-drift' : valley ? 'frostline-r2-valley' :
    localBounce ? 'frostline-r2-apron' : 'frostline-v2-eroded-terrain';

  const terrainMesh = terrainGltf.scene;
  group.add(terrainMesh);
  group.updateMatrixWorld(true);
  const sample = new THREE.Vector3();
  let apronHeight;
  terrainMesh.traverse((child) => {
    if (!child.isMesh) return;
    child.material = glacialTerrainMat;
    if (apronHeight !== undefined) return;
    const position = child.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      sample.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld);
      if (sample.x * sample.x + sample.z * sample.z < 1.0) {
        apronHeight = sample.y;
        break;
      }
    }
  });
  // Draco rounds the whole flat apron to one height. Restore its decoded datum to world Y = 0.
  terrainMesh.position.y -= apronHeight ?? 0;
  terrainMesh.updateMatrixWorld(true);

  const windHeight = makeWindHeightfield(terrainMesh);
  const windUniforms = {
    uTime: windTime, uVisibility: windVisibility, uLandscapeReveal: landscapeReveal,
    uSnowFrontLead: snowFrontLead, uPixelRatio: { value: 1 },
    uWindHeight: { value: windHeight }, uWindNoise: { value: windNoise },
  };
  const powder = makeGroundPowder(windUniforms);
  const veils = makeGroundStreamers(windUniforms, groundVertexGLSL);
  const groundWind = new THREE.Group();
  groundWind.add(veils, powder);
  groundWind.visible = false;
  group.add(groundWind);

  // Subtle animated valley mist sheets weaving behind the igloo
  const mistUniforms = { uTime: windTime, uVisibility: { value: 0 } };
  const mistMat = new THREE.ShaderMaterial({
    uniforms: mistUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uVisibility;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = p * 2.05 + vec2(3.1, 1.7);
          a *= 0.5;
        }
        return v;
      }
      void main() {
        vec2 uv = vUv;
        float edgeX = smoothstep(0.0, 0.22, uv.x) * (1.0 - smoothstep(0.78, 1.0, uv.x));
        float edgeY = smoothstep(0.0, 0.28, uv.y) * (1.0 - smoothstep(0.52, 1.0, uv.y));
        float n = fbm(vec2(uv.x * 2.8 - uTime * 0.045, uv.y * 1.9 + uTime * 0.006));
        float wisp = smoothstep(0.28, 0.84, n) * edgeX * edgeY;
        gl_FragColor = vec4(0.74, 0.76, 0.86, wisp * 0.15 * uVisibility);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mistGeos = [
    new THREE.PlaneGeometry(58, 6.5),
    new THREE.PlaneGeometry(76, 8.5),
    new THREE.PlaneGeometry(96, 11.0),
    new THREE.PlaneGeometry(120, 14.0),
  ];
  const mistPositions = [
    [-4.0, -0.2, -15.5],
    [4.0, 0.2, -25.0],
    [10.0, 0.8, -38.0],
    [18.0, 1.6, -56.0],
  ];
  const mistGroup = new THREE.Group();
  mistGeos.forEach((geo, idx) => {
    const m = new THREE.Mesh(geo, mistMat);
    m.position.set(...mistPositions[idx]);
    mistGroup.add(m);
  });
  group.add(mistGroup);

  function update({ time, daybreakValue, mistVisibility, frost = 0, pixelRatio = 1 }) {
    daybreak.value = daybreakValue;
    fogScale.value = 1.0 + frost * 0.45;
    windTime.value = time;
    windVisibility.value = 0.28 * mistVisibility * daybreakValue;
    windUniforms.uPixelRatio.value = pixelRatio;
    groundWind.visible = windVisibility.value > 0.001;
    mistUniforms.uVisibility.value = mistVisibility;
    mistGroup.visible = mistVisibility > 0.005;
  }

  function dispose() {
    powder.geometry.dispose();
    powder.material.dispose();
    veils.geometry.dispose();
    veils.material.dispose();
    windHeight.dispose();
    windNoise.dispose();
    glacialTerrainMat.dispose();
    mistMat.dispose();
    for (const g of mistGeos) g.dispose();
    terrainMesh.traverse((child) => {
      if (child.isMesh) child.geometry?.dispose();
    });
  }

  return { group, update, dispose };
}
