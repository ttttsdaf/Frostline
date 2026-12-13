import { BufferGeometry, Float32BufferAttribute, ShaderMaterial, DoubleSide, Mesh } from 'three';

// The strongest low-frequency signal across the snow is phase-locked to
// the idle animation (wind7/check.py). The phase gradient is in metres,
// estimated by backprojecting the foreground to a level plane (fit.py).
// Modulate the light returned by existing facets, leaving contacts dark.
// Separate saltation below runs continuously and has no six-second reset.
export const windLightGLSL = /* glsl */ `
  uniform float uBreathPhase;
  vec3 windlitSnow(vec3 snow, vec3 p, float crust, float facing, float day) {
    float arrival = dot(p.xz,vec2(.89,-.34)) + 2.68;
    float d = length(p.xz);
    // Local slopes bend the wave front. Keep the broad sweep coherent
    // across the near drifts while turbulence adds a finer, faster tail.
    float phase = uBreathPhase - arrival - .87*p.y;
    float energy = cos(phase);
    float nearBank = 1. - smoothstep(4.4,10.2,d);
    float exposed = smoothstep(-.48,.31,facing+.37*crust);
    float amplitude = mix(.18,.439,nearBank)*(.76+.32*exposed);
    float reveal = smoothstep(.001,.265,uWindVisibility)*day;
    // The faster streaks in the foreground run through successive
    // cycles without lining up each time. Keep them in wind coordinates.
    // The broad air mass drags thinner plumes along its leading edge.
    float lane = dot(p.xz,vec2(.34,.89));
    float advection = arrival - .96*uTime - .043*sin(.64*uTime);
    vec2 flow = vec2(advection,lane);
    float mass = texture2D(uWindNoise,flow*vec2(1.27,.29)/64.).r;
    flow.x += .17*(mass-.5);
    float fine = texture2D(uWindNoise,(flow*vec2(3.75,.72)+vec2(21.4,9.7))/64.).r;
    float gust = .69*mass+.31*fine;
    float powder = smoothstep(.31,.80,gust);
    // The small second harmonic counters display rolloff in brighter
    // phases. Reflectance, shadowing and the cold ambient term survive.
    float wave = amplitude*(energy+.24*amplitude*(2.*energy*energy-1.));
    vec3 light = snow*(1.+wave*vec3(1.04,1.,.94));
    // A streak catches sky light and reduces visible microcontrast.
    // Reuse the two filtered noise fetches of the previous dusting.
    float drift = powder*powder*smoothstep(3.5,8.7,d)*(.81+.19*exposed);
    light = mix(light,vec3(.74,.82,1.03),drift*.102);
    return mix(snow,light,reveal);
  }
`;

// A single draw, anchored in the baked height field. Independently advect
// a bank and its filaments over each crest. Lift where the slope turns
// away from the flow, then settle downwind, avoiding clipped billboard ends.
export function makeGroundStreamers(uniforms, groundVertexGLSL) {
  const geometry = new BufferGeometry();
  const xyz = [], uv = [], index = [];
  const columns = 50, rows = 7;
  // Along wind, crosswind, length, width. No lane crosses the stream
  // divider at side=0: apronStream splits discontinuously at that point.
  const lanes = [
    [-7, 1.70, 10, 2.15], [-4.0, 3.45, 13, 2.05], [5.6, 3.3, 12, 2.7],
    [-7.8, 5.3, 11, 2.4], [2.3, 5.8, 13, 2.55], [-2.6, 7.55, 13, 2.7],
    [7.1, 8.9, 13, 2.6], [-6.4, 9.9, 14, 3.05], [-.8, 12.25, 14, 3.3],
    [8.2, -2.9, 13, 2.7], [-6.2, -3.65, 16, 2.6], [1.3, -6.6, 19, 3.9],
    [3.6, -10.2, 22, 4.4],
  ];
  lanes.forEach(([along,side,length,width],lane)=>{
    const first=xyz.length/3;
    for(let j=0;j<=rows;j++) for(let i=0;i<=columns;i++) {
      const u=i/columns, v=j/rows;
      xyz.push(along+(u-.5)*length,2.371*lane,side+(v-.5)*width);
      uv.push(u,v);
      if(i===columns || j===rows) continue;
      const a=first+j*(columns+1)+i;
      index.push(a,a+columns+1,a+1,a+1,a+columns+1,a+columns+2);
    }
  });
  geometry.setAttribute('position',new Float32BufferAttribute(xyz,3));
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2));
  geometry.setIndex(index);
  const material = new ShaderMaterial({
    uniforms, transparent:true, depthWrite:false, side:DoubleSide, forceSinglePass:true,
    vertexShader: /* glsl */ `
      ${groundVertexGLSL}
      varying vec2 vFlow;
      varying float vAlpha;
      void main(){
        float seed = position.y;
        float flow = position.x - uTime*1.23 - seed;
        float lift = sin(flow*1.35 + .22*sin(flow*2.1+seed));
        float side = position.z + .18*lift + .09*sin(flow*2.63 - seed);
        vec2 xz = apronStream(position.x,side);
        float h = groundY(xz);
        // Air carrying lifted snow separates on the lee side of a crest.
        float lee = smoothstep(-.05,.14,groundY(xz-.55*windAlong)-h);
        float crest = .5+.5*lift;
        float plume = smoothstep(0.,.45,min(uv.y,1.-uv.y));
        float height = .061+(.13+.20*lee)*crest*plume;
        vec4 view = modelViewMatrix*vec4(xz.x,h+height,xz.y,1.);
        gl_Position = projectionMatrix*view;
        vec2 edge = min(uv,1.-uv);
        float fade = smoothstep(0.,.22,edge.x)*smoothstep(0.,.43,edge.y);
        vFlow = vec2(position.x-windTravel(uTime)*.95,position.z+.08*lift);
        vAlpha = groundFade(xz,-view.z)*fade*(.68+.45*lee+.19*crest);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vFlow;
      varying float vAlpha;
      uniform sampler2D uWindNoise;
      void main(){
        float plume = texture2D(uWindNoise,vFlow*vec2(.39,1.1)/64.).r;
        vec2 ray = vFlow + vec2(0.,.41*(plume-.5));
        float tail = texture2D(uWindNoise,(ray*vec2(.65,4.7)+vec2(19.3,7.7))/64.).r;
        float ice = texture2D(uWindNoise,(ray*vec2(1.1,9.1)+vec2(37.,1.3))/64.).r;
        float dust = smoothstep(.29,.87,.49*plume+.33*tail+.18*ice);
        gl_FragColor = vec4(.89,.95,1.08,.33*vAlpha*dust);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geometry,material);
  mesh.name = 'Wind · saltation above the ridges';
  mesh.frustumCulled = false;
  return mesh;
}
