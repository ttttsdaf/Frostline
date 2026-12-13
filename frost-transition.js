import { probe } from './probe.js';
import { Mesh, PlaneGeometry, OrthographicCamera, HalfFloatType, MathUtils, Vector2, WebGLRenderTarget } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { LinearBloom } from './linear-bloom.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

import {filmOn} from './winter.js';
const detail7=!new URLSearchParams(location.search).has('soft7');
const frostShader = {
  name: 'Frostline transient wind frost',
  uniforms: {
    tGlow: { value: null },
    uUseGlow: { value: false },
    tDiffuse: { value: null },
    tChamber: { value: null },
    uStrength: { value: 0 },
    uSweep: { value: 0 },
    uHandoff: { value: 0 },
    uLoop: {value:false},
    uTime: { value: 0 },
    uResolution: { value: new Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tGlow;
    uniform bool uUseGlow;
    uniform sampler2D tChamber;
    uniform float uStrength;
    uniform float uSweep;
    uniform float uHandoff;
    uniform bool uLoop;
    uniform float uTime;
    uniform vec2 uResolution;
    varying vec2 vUv;

    float cellNoise(vec2 p) {
      vec3 s = fract(vec3(p.xyx) * .1031);
      s += dot(s, s.yzx + 33.33);
      return fract((s.x + s.y) * s.z);
    }

    float cloudNoise(vec2 p) {
      vec2 cell = floor(p);
      vec2 t = fract(p);
      t = t * t * (3.0 - 2.0 * t);
      return mix(
        mix(cellNoise(cell), cellNoise(cell + vec2(1.0, 0.0)), t.x),
        mix(cellNoise(cell + vec2(0.0, 1.0)), cellNoise(cell + vec2(1.0, 1.0)), t.x),
        t.y
      );
    }

    float crystalField(vec2 p) {
      vec2 cell = floor(p);
      float seed = cellNoise(cell);
      vec2 shard = (fract(p) - vec2(.25 + .5 * seed, .32 + .26 * fract(seed * 13.3)));
      float theta = seed * 6.28319;
      shard = mat2(cos(theta), -sin(theta), sin(theta), cos(theta)) * shard;
      float spine = abs(shard.x + shard.y * .18);
      float branch = abs(abs(shard.x) + shard.y * .72 - .07);
      float width = .015 + .016 * seed;
      float feather = .023 + 25.0 / uResolution.y;
      float shape = 1.0 - smoothstep(width, width + feather, min(spine, branch));
      float taper = 1.0 - smoothstep(.10, .34, length(shard * vec2(1.48, .9)));
      return shape * taper * smoothstep(.52, .88, seed);
    }

    vec3 windFrost(vec3 color, vec2 field, float gust) {
      float front = mix(-.18, 1.20, uSweep) + field.x * .067 + (gust - .5) * .092;
      float behind = front - vUv.y;
      float rim = 1.0 - smoothstep(.006, .078, abs(behind));
      float wake = smoothstep(-.012, .075, behind) * (1.0 - smoothstep(.19, .47, behind));
      float side = smoothstep(.55, 1.0, abs(vUv.x * 2.0 - 1.0));

      if (rim > .001) {
        vec2 texel = 1.0 / uResolution;
        vec2 split = vec2(1.10, .45) * texel * rim * uStrength;
        vec3 separated = vec3(
          texture2D(tDiffuse, clamp(vUv + split, texel * .5, 1.0 - texel * .5)).r,
          color.g,
          texture2D(tDiffuse, clamp(vUv - split, texel * .5, 1.0 - texel * .5)).b
        );
        color = mix(color, separated, .46 * rim * uStrength);
      }

      // Luminous billowing silver-white snow plumes surging diagonally across the lower-left to lower-right
      // while preserving a clean central oval window on the retreating glowing igloo (Igloo Live Scroll Mid!).
      float driftLobe = cloudNoise(vec2(field.x * 2.5 - uTime * .32, vUv.y * 2.4 - uTime * .28 + gust * .45));
      float driftFine = cloudNoise(vec2(field.x * 5.8 - uTime * .48, vUv.y * 5.2 + 1.9));
      float plume = 0.65 * driftLobe + 0.35 * driftFine;
      float centerWindow = 1.0 - 0.68 * (1.0 - smoothstep(0.10, 0.29, length((vUv - vec2(0.50, 0.54)) * vec2(1.12, 1.42))));
      float snowLine = vUv.y - 0.14 * (1.0 - vUv.x) - 0.15 * plume - 0.06 * uStrength;
      float bottomApron = (1.0 - smoothstep(-0.035, 0.26, snowLine))
                        * smoothstep(0.10, 0.54, uStrength) * (1.0 - smoothstep(0.75, 1.0, uHandoff)) * centerWindow;
      if (bottomApron > .002) {
        vec3 surgeMist = mix(vec3(.29, .33, .415), vec3(.60, .66, .77), plume);
        color = mix(color, surgeMist, clamp(bottomApron * (uLoop ? .09+.16*plume : .20+.16*plume), 0.0, 0.90));
      }

      if (rim + wake > .001) {
        vec2 flow = vec2(field.x - uTime * .09, field.y + field.x * .18);
        float frost = cloudNoise(flow * vec2(15.0, 35.0) + gust * .3);
        float flecks = crystalField((flow + vec2(.025 * gust, .008 * gust)) * vec2(43.0, 55.0));
        float film = wake * (.08 + side * .075 + .085 * frost);
        float ridge = rim * (.060 + frost * .12);
        float crystals = flecks * (rim * .24 + wake * (.10 + side * .22));
        float centerClear = smoothstep(0.18, 0.44, length(vUv - vec2(0.5, 0.48)));
        float coverage = uStrength * (film + ridge + crystals) * mix(0.22, 1.0, centerClear);
        vec3 cold = mix(vec3(.11, .19, .32), vec3(.72, .78, .86), frost * .65 + flecks * .35);
        color = mix(color, cold, coverage);
      }
      return color;
    }

    vec3 radialZoomChromatic(vec3 baseColor, float amount) {
      // Optimized 6-tap peripheral faceted ice-crystal lens refraction + prismatic cyan/amber RGB dispersion:
      // Keep the central subject clear while refracting the edge of the valley.
      vec2 center = vec2(0.5, 0.47);
      vec2 toEdge = vUv - center;
      float r = length(toEdge);
      float edgeWeight = smoothstep(0.115, 0.48, r);
      if (edgeWeight < 0.002) return baseColor;
      float polarAng = atan(toEdge.y, toEdge.x);
      float sectorA = cloudNoise(vec2(polarAng * 8.5 + 2.1, r * 6.2 - uTime * 0.10));
      float sectorB = cloudNoise(vec2(polarAng * 8.5 + 2.32, r * 6.2 - uTime * 0.10));
      float shard = cloudNoise(vUv * vec2(12.5, 9.5) + vec2(uTime * 0.06, -uTime * 0.04)) - 0.5;
      float facet = (sectorA - 0.5) * 0.68 + shard * 0.32;
      float prismSlope = clamp((sectorB - sectorA) * 5.2 + shard * 1.4, -1.0, 1.0);
      float blurScale = clamp(amount, 0.0, 1.0) * (0.026 + 0.082 * edgeWeight);
      float caShift = clamp(amount, 0.0, 1.0) * (0.002 + 0.023 * edgeWeight);
      vec2 dir = r > 0.0001 ? toEdge / r : vec2(0.0);
      vec2 refractOffset = (vec2(-dir.y, dir.x) * facet + dir * abs(facet) * 0.45) * (0.046 * edgeWeight * amount);
      vec3 accum = vec3(0.0);
      float totalW = 0.0;
      for (int i = 0; i < 6; i++) {
        float fi = (float(i) + 0.5) / 6.0;
        float w = 1.0 - fi * 0.40;
        vec2 uvCenter = clamp(vUv - toEdge * (blurScale * fi * 1.9) + refractOffset * fi, 0.001, 0.999);
        float red = texture2D(tDiffuse, clamp(uvCenter + dir * caShift * (0.70 + fi), 0.001, 0.999)).r;
        float green = texture2D(tDiffuse, uvCenter).g;
        float blue = texture2D(tDiffuse, clamp(uvCenter - dir * caShift * (0.70 + fi), 0.001, 0.999)).b;
        accum += vec3(red, green, blue) * w;
        totalW += w;
      }
      vec3 blurred = accum / max(totalW, 0.001);
      float luma = dot(blurred, vec3(0.2126, 0.7152, 0.0722));
      float prismGate = edgeWeight * smoothstep(0.12, 0.58, amount) * (1.0 - smoothstep(0.68, 0.96, uHandoff)) * smoothstep(0.18, 0.78, luma);
      vec3 prismTint = mix(vec3(0.76, 1.04, 1.24), vec3(1.22, 0.95, 0.76), 0.5 + 0.5 * prismSlope);
      blurred = mix(blurred, blurred * prismTint, prismGate * (0.34 + 0.42 * abs(prismSlope)));
      float facetGlint = pow(clamp(1.0 - abs(facet) * 5.5, 0.0, 1.0), 3.0) * prismGate;
      blurred += vec3(0.10, 0.15, 0.22) * facetGlint;
      return mix(baseColor, blurred, clamp(amount * (0.43 + 0.57 * edgeWeight), 0.0, 0.96));
    }

    void main() {
      vec4 source = texture2D(tDiffuse, vUv);
      float screenAspect = uResolution.x / uResolution.y;
      vec2 field = vec2((vUv.x - .5) * screenAspect, vUv.y);
      float gust = cloudNoise(vec2(field.x * 8.0 - uTime * .54, 3.1 + uTime * .07));
      vec3 color = source.rgb;
      ${detail7?`
      if(uHandoff==0. && uStrength<.21) {
        vec2 px=1./uResolution;
        vec3 a=texture2D(tDiffuse,vUv+vec2(px.x,0.)).rgb;
        vec3 b=texture2D(tDiffuse,vUv-vec2(px.x,0.)).rgb;
        vec3 c=texture2D(tDiffuse,vUv+vec2(0.,px.y)).rgb;
        vec3 d=texture2D(tDiffuse,vUv-vec2(0.,px.y)).rgb;
        vec3 lo=min(min(a,b),min(c,d)), hi=max(max(a,b),max(c,d));
        float range=(hi.g-lo.g)/(.036+hi.g);
        vec3 edge=color-.25*(a+b+c+d);
        color+=.59*(1.-smoothstep(.0,.21,uStrength))*(1.-smoothstep(.23,.61,range))*clamp(edge,-.18*color,.17*color);
      }`:''}

      if (uHandoff < 1.0) {
        float zoomMix = clamp(uStrength * 1.18 + sin(clamp(uHandoff, 0.0, 1.0) * 3.14159) * 0.82, 0.0, 1.0);
        if (!uLoop) zoomMix*=.64;
        if (zoomMix >= .004) color = radialZoomChromatic(color, zoomMix);
        if (uStrength >= .002) color = windFrost(color, field, gust);
      }

      if (uHandoff >= 1.0) {
        // The gate is a thin sheet of suspended crystals. A slowly changing
        // thickness field deflects coherent rays; granular scatter breaks up
        // the silhouettes behind it. Keep the central snow core legible.
        vec2 p=vec2(field.x,field.y-.5);
        float r=length(p);
        float film=uStrength*(.16+.84*smoothstep(.035,.26,r));
        float ripple=cloudNoise(p*21.+vec2(.18,-.35)*uTime);
        float slope=cloudNoise(p.yx*34.+ripple*.63-uTime*.12);
        vec2 frostGrain=vec2(cellNoise(gl_FragCoord.xy),cellNoise(gl_FragCoord.yx+49.))-.5;
        vec2 inv=vec2(1./screenAspect,1.);
        vec2 direction=p/(.008+r);
        vec2 bend=direction*(.011+.016*sin(33.*r+2.1*ripple-uTime*.28))+.014*(vec2(ripple,slope)-.5);
        vec2 uv=vUv+film*inv*(bend+.014*frostGrain);
        vec2 spread=film*inv*direction*.017;
        vec2 side=film*inv*vec2(-direction.y,direction.x)*.007;
        vec3 c=texture2D(tChamber,uv).rgb;
        vec3 outer=texture2D(tChamber,uv+spread).rgb;
        vec3 inner=texture2D(tChamber,uv-spread).rgb;
        vec3 scatter=.22*(outer+inner)+.28*(texture2D(tChamber,uv+side).rgb+texture2D(tChamber,uv-side).rgb);
        color=mix(c,scatter,.67);
        color.rb+=.072*vec2(outer.r-inner.r,inner.b-outer.b);
        // Collect glancing light on both sides of a frosted rim. The
        // optical axis passes mostly clear light from the approaching core.
        vec3 halation=texture2D(tChamber,uv+3.*spread).rgb+texture2D(tChamber,uv-3.*spread).rgb;
        vec3 halo=.31*max(vec3(.0),halation-1.24)+.89*max(vec3(.0),scatter-.49);
        color+=film*(vec3(.045,.073,.108)*(.72+.38*ripple)+halo);
        float salt=exp(-410.*r*r);
        vec3 crystal=texture2D(tChamber,vUv).rgb;
        color+=uStrength*salt*vec3(.67,.78,1.)*(.44+2.7*max(.0,crystal.b-.38));
      } else if (uLoop && uHandoff > .0) {
        float f=1.-uHandoff;
        float band=sin(f*3.14159);
        vec2 dv=vUv-vec2(.5,.44);
        // Let the platform and the returning masonry share the horizon.
        float seam=f*1.34-.17-vUv.y-.038*band;
        float drift=cloudNoise(field*vec2(6.,4.)-vec2(.12*uTime,f*3.))-.5;
        float fault=(cloudNoise(vec2(field.x*31.,vUv.y*18.-f*11.)+2.8*drift)-.5)*exp(-6.*abs(seam));
        float edge=smoothstep(.08,.54,length(dv));
        vec2 q=vUv-vec2(.0,.10*f)+dv*(drift*.075+fault*.13)*band;
        vec2 offset=dv*(.008+.027*edge+.10*abs(fault))*band;
        vec3 prior=vec3(0.);
        float jitter=cellNoise(gl_FragCoord.xy)-.5;
        for(int k=0;k<4;k++){
          vec2 tap=q+dv*band*(float(k)-1.5+jitter)*(.004+.029*edge);
          prior+=vec3(texture2D(tChamber,clamp(tap+offset,.001,.999)).r,texture2D(tChamber,clamp(tap,.001,.999)).g,texture2D(tChamber,clamp(tap-offset,.001,.999)).b);
        }
        float reveal=smoothstep(-.16,.16,seam+band*(drift*.24+fault*.20));
        color=mix(prior*.25,color,reveal);
        float shade=band*band*(1.-smoothstep(.62,2.5,color.g));
        color*=1.-vec3(.30,.32,.33)*shade;
      } else if (uHandoff > 0.0) {
        // Wind catches the lower left flank first. Advect the front in
        // track space. A reversed wheel unwinds the same large fracture.
        float f=uHandoff;
        float envelope=sin(f*3.1415926);
        vec2 d=vUv-vec2(.495,.52);
        vec2 inv=vec2(1./screenAspect,1.);
        vec2 plane=vec2(field.x,field.y-f*1.31);
        float fieldA=cloudNoise(plane*vec2(4.8,3.4))-.5;
        float fieldB=cloudNoise(plane*vec2(13.,6.4)+fieldA*1.25)-.5;
        float flank=smoothstep(.08,.39,length(d));
        float front=f*1.32-.137-vUv.y+envelope*(.162*fieldA+.07*fieldB-.159*d.x);
        // The shelf is thickest around the boundary. Each patch deflects
        // neighbouring rays together, with a fine displaced back surface.
        float ridge=1.-smoothstep(.05,.33,abs(front));
        vec2 block=floor(plane*vec2(108.,51.)+floor(plane.y*7.)*.43);
        vec2 facet=vec2(cellNoise(block),cellNoise(block+17.))-.5;
        float grit=cellNoise(gl_FragCoord.xy)-.5;
        float intensity=envelope*(.30+.70*flank);
        vec2 normal=vec2(.46*fieldB+fieldA,.7*fieldB-fieldA*.30)+facet*(.22+.45*ridge)+grit*.14;
        vec2 prism=normal*inv*intensity;
        vec2 slice=clamp(vUv+prism*.084+vec2(.0,-.035)*envelope,.001,.999);
        vec2 dispersion=(d*.028+inv*normal*.012)*intensity;
        vec3 shard=vec3(texture2D(tDiffuse,clamp(slice+dispersion,.001,.999)).r,
                        texture2D(tDiffuse,slice).g,
                        texture2D(tDiffuse,clamp(slice-dispersion,.001,.999)).b);
        // Refract a strip of the outgoing image, leaving the masonry
        // silhouette clear ahead of the wave, and the exhibit sharp below.
        float wet=smoothstep(-.45,.02,front+.16*flank);
        color=mix(color,shard,intensity*(.38+.60*wet));
        float veil=front+envelope*(.023*facet.y+.016*grit);
        float reveal=smoothstep(-.134,.13,veil);
        vec3 inside=texture2D(tChamber,clamp(vUv+prism*(ridge*.029),.001,.999)).rgb;
        vec3 frost=mix(vec3(.25,.281,.36),vec3(.53,.59,.705),.5+.54*fieldA+.34*fieldB);
        color=mix(color,inside,reveal);
        color=mix(color,frost,envelope*ridge*(.31+.18*fieldB+.084*grit));
      }

      if (uUseGlow) color += texture2D(tGlow,vUv).rgb * (1.0 - smoothstep(.0,.72,uHandoff));
      // Scene 1 filmic polar cool-slate grade calibrated directly to Igloo's measured sRGB balance
      // (deepened polar black point + unclipped crisp white highlight release; fades smoothly into Scene 2).
      float scene1W = 1.0 - smoothstep(0.65, 0.95, uHandoff);
      float linearLuma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      ${filmOn?`
      // A single scene-linear print transform before the AgX display curve.
      // Keep ice shafts neutral. Direct and indirect light share this response.
      float shade=1.-smoothstep(.015,.47,linearLuma);
      float white=smoothstep(.62,2.4,linearLuma);
      vec3 balance=mix(vec3(.966,.948,1.047),vec3(1.),white);
      vec3 printColor=mix(vec3(linearLuma),color,1.08)*balance*
         (.946-.115*shade+.29*white);
      color=mix(color,printColor,scene1W);
      `:`
      float shadowW = 1.0 - smoothstep(0.04, 0.30, linearLuma);
      float highW = smoothstep(0.28, 0.76, linearLuma);
      vec3 s1Grade = mix(vec3(0.975, 0.962, 1.022), vec3(0.992, 0.986, 1.008), highW);
      s1Grade = mix(s1Grade, vec3(0.958, 0.944, 1.036), shadowW * 0.55);
      float toeAnchor = mix(0.78, 1.0, smoothstep(0.02, 0.48, linearLuma));
      float hiRelease = mix(0.945, 1.18, smoothstep(0.55, 1.35, linearLuma));
      color *= mix(vec3(1.0), s1Grade * toeAnchor * hiRelease, scene1W);`}

      gl_FragColor = vec4(color, source.a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

export function createFrostTransition(renderer, scene, camera, chamberScene, chamberCamera, supported) {
  const chamberScale = 1.0;
  const opening = scene.children.find(child => child.userData.frostlineOpening)?.userData.frostlineOpening;
  const openingBloomStrength = .16;
  const settledBloomStrength = .065;
  const hoverBloomBoost = .048;
  const size = renderer.getSize(new Vector2());
  let width = Math.max(1, size.x);
  let height = Math.max(1, size.y);
  let pixelRatio = renderer.getPixelRatio();
  let composer;
  let scenePass;
  let bloom;
  let frost;
  let chamberTarget;
  let disposed = false;

  function resizeChamberTarget() {
    const scale = pixelRatio * chamberScale;
    chamberTarget.setSize(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)));
  }

  function setup() {
    if (!supported) return false;
    if (composer) return true;

    const msaaSamples = renderer.extensions.has('EXT_color_buffer_float') && !new URLSearchParams(location.search).has('noaa') ? 4 : 0;
    const renderTarget = new WebGLRenderTarget(width, height, {
      type: HalfFloatType,
      samples: msaaSamples, resolveDepthBuffer:false, storeMultisampledDepthBuffer:false,
    });
    composer = new EffectComposer(renderer, renderTarget);
    // Restrict bloom to the lit cuts and the white scan front.
    composer.writeBuffer.samples = 0;
    composer.writeBuffer.depthBuffer = false;
    bloom = new LinearBloom(new Vector2(width, height), openingBloomStrength, 0.28, 1.10);
    frost = new ShaderPass(frostShader);
    frost.needsSwap = false;
    frost.uniforms.tGlow.value = bloom.renderTargetsHorizontal[0].texture;
    frost.enabled = false;
    // Tone map once when writing the final screen pixel, after the linear frost blend.
    if (new URLSearchParams(location.search).has('neutral')) {
      frost.material.fragmentShader = frost.material.fragmentShader.replace('scene1W = 1.0 - smoothstep(0.65, 0.95, uHandoff);', 'scene1W = 0.0;');
    }
    frost.material.toneMapped = true;
    frost.material.depthTest = false;
    frost.material.depthWrite = false;
    scenePass = new RenderPass(scene, camera);
    composer.addPass(scenePass);
    composer.addPass(bloom);
    composer.addPass(frost);
    probe(renderer,{scene:scenePass,bloom,frost});
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);
    chamberTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
    chamberTarget.texture.name = 'Frostline chamber handoff';
    resizeChamberTarget();
    frost.uniforms.tChamber.value = chamberTarget.texture;
    frost.uniforms.uResolution.value.set(Math.max(1, width * pixelRatio), Math.max(1, height * pixelRatio));
    renderer.initRenderTarget(composer.renderTarget1);
    renderer.initRenderTarget(composer.renderTarget2);
    renderer.initRenderTarget(chamberTarget);
    return true;
  }

  function resize(nextWidth, nextHeight, nextPixelRatio) {
    const resizedRatio = nextPixelRatio > 0 ? nextPixelRatio : 1;
    const ratioChanged = resizedRatio !== pixelRatio;
    const resizedWidth = Math.max(1, nextWidth);
    const resizedHeight = Math.max(1, nextHeight);
    const sizeChanged = resizedWidth !== width || resizedHeight !== height;
    width = resizedWidth;
    height = resizedHeight;
    pixelRatio = resizedRatio;
    if (!composer || disposed) return;
    if (ratioChanged) composer.setPixelRatio(pixelRatio);
    if (sizeChanged) composer.setSize(width, height);
    if (ratioChanged || sizeChanged) resizeChamberTarget();
    frost.uniforms.uResolution.value.set(Math.max(1, width * pixelRatio), Math.max(1, height * pixelRatio));
  }

  function renderChamberTexture() {
    const previousTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(chamberTarget);
    try {
      renderer.render(chamberScene, chamberCamera);
    } finally {
      renderer.setRenderTarget(previousTarget);
    }
  }

  function render({ strength, sweep, handoff, chamberActive, time, delta, reduced = false, hoverGlow = 0, contactSun = 0, advance = 0, loop = false, membrane = 0, linearRings = false }) {
    if (disposed) return;
    const blend = MathUtils.clamp(strength, 0, 1);
    const frostActive = blend >= .002 || handoff > 0;
    // A completed handoff has no outdoor input. Never display a stale composer buffer.
    // Composite emission in the same linear space throughout the flight,
    // including the gaps between two refracting sheets.
    if(handoff>=1 && (linearRings || (membrane>.004 && !reduced)) && setup()){
      renderChamberTexture();
      frost.uniforms.uUseGlow.value=false;
      frost.uniforms.uHandoff.value=1;
      frost.uniforms.uTime.value=time;
      frost.uniforms.uStrength.value=membrane;
      frost.renderToScreen=true;
      frost.render(renderer,composer.writeBuffer,chamberTarget,delta);
      return;
    }
    if (handoff >= 1 || !setup()) {
      renderer.render(chamberActive ? chamberScene : scene, chamberActive ? chamberCamera : camera);
      return;
    }
    // Attenuate bloom boost during Approach close-up so zoomed masonry stays crisp without whiteout
    const settledMix = MathUtils.smoothstep(opening?.value ?? 0, .86, 1);
    const closeDamp = 1 - 0.58 * MathUtils.clamp(advance, 0, 1);
    const activeHover = MathUtils.clamp(hoverGlow, 0, 1) * (1 - MathUtils.smoothstep(handoff, 0, .45)) * closeDamp;
    bloom.strength = MathUtils.lerp(openingBloomStrength, settledBloomStrength, settledMix) + hoverBloomBoost * activeHover;
    // Keep broad bloom off the dark crust while the open seams are bright.
    bloom.strength *= 1-.68*contactSun*MathUtils.smoothstep(activeHover,.40,1);
    bloom.radius = MathUtils.lerp(0.24, 0.26, activeHover);
    bloom.enabled = !reduced && bloom.strength > 0.002 && handoff < .72;
    frost.enabled = true;
    frost.uniforms.uUseGlow.value = bloom.enabled;
    frost.uniforms.uLoop.value = loop;
    if (handoff > 0) renderChamberTexture();
    frost.uniforms.uStrength.value = frostActive ? blend : 0;
    frost.uniforms.uSweep.value = frostActive ? MathUtils.clamp(sweep, 0, 1) : 0;
    frost.uniforms.uHandoff.value = frostActive ? handoff : 0;
    frost.uniforms.uTime.value = time;
    composer.render(delta);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    scenePass?.dispose?.();
    bloom?.dispose();
    frost?.dispose();
    composer?.dispose();
    chamberTarget?.dispose();
  }

  function compileForTarget(target, subject, view) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    try {
      return renderer.compileAsync(subject, view);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  // Yield between first draws. Never wait synchronously for the GPU, and
  // do not leave startup hanging if the context is lost or timing is coarse.
  async function finishPass() {
    const gl = renderer.getContext();
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) return;
    try {
      gl.flush();
      const deadline = performance.now() + 500;
      do {
        await new Promise(requestAnimationFrame);
        if (disposed || gl.isContextLost()) return;
        if (gl.clientWaitSync(fence, 0, 0) !== gl.TIMEOUT_EXPIRED) break;
      } while (performance.now() < deadline);
    } finally {
      gl.deleteSync(fence);
    }
  }

  async function prepare() {
    if (disposed || !setup()) return;
    const plane = new PlaneGeometry(2,2);
    const ortho = new OrthographicCamera(-1,1,1,-1,0,1);
    try {
      const materials = [bloom.materialHighPassFilter, ...bloom.separableBlurMaterials, bloom.compositeMaterial];
      await Promise.all([
        compileForTarget(chamberTarget, chamberScene, chamberCamera),
        compileForTarget(composer.readBuffer, scene, camera),
        compileForTarget(bloom.renderTargetBright, new Mesh(plane, materials), ortho),
        compileForTarget(null, new Mesh(plane, frost.material), ortho)
      ]);
      if (disposed) return;
      await new Promise(requestAnimationFrame);
      if (disposed) return;
      renderChamberTexture();
      await finishPass();
      if (disposed) return;
      bloom.enabled = true;
      frost.enabled = true;
      frost.uniforms.uStrength.value = .65;
      frost.uniforms.uHandoff.value = .5;
      frost.uniforms.uUseGlow.value = true;
      const { writeBuffer, readBuffer } = composer;
      scenePass.render(renderer, writeBuffer, readBuffer, 0);
      await finishPass();
      if (disposed) return;
      bloom.render(renderer, writeBuffer, readBuffer);
      await finishPass();
      if (disposed) return;
      frost.renderToScreen = true;
      frost.render(renderer, writeBuffer, readBuffer);
      await finishPass();
    } finally {
      frost.uniforms.uStrength.value = 0;
      frost.uniforms.uHandoff.value = 0;
      plane.dispose();
    }
  }

  return { resize, render, prepare, dispose,
    warmChamber(){if(chamberTarget && !disposed)renderChamberTexture();}
  };
}
