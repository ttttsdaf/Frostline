// One direction for the sunlit overcast, the ridges and the ice.
export const sunGLSL='normalize(vec3(.86,.34,-.48))';
export const reliefOn = !new URLSearchParams(globalThis.location?.search).has("flat6");
const choice = new URLSearchParams(globalThis.location?.search).get('day') || 'full';
export const sunbreak=!new URLSearchParams(globalThis.location?.search).has('cloudy');
export const light7=!new URLSearchParams(globalThis.location?.search).has('sky6');
export const skyOn=!['stock','film'].includes(choice);
export const filmOn=!['stock','air'].includes(choice);
// Atmospheric light from the same sky as the background. Strong forward
// scattering towards the luminous part of the cloud deck, blue in shadow.
export const skyGLSL=/* glsl */ `
  vec3 winterSky(vec3 dir) {
    float mu=dot(dir,${sunGLSL});
    float horizon=1.-smoothstep(-.02,.55,dir.y);
    float light=pow(max(0.,.5+.5*mu),4.);
    return mix(vec3(.23,.273,.385),vec3(.34,.37,.464),horizon)
      + vec3(.84,.88,.98)*light${light7?'*(.54+.48*mu*mu)':''};
  }`;
export const atmosphereGLSL = /*glsl*/ `
  ${skyGLSL}
  // Directional haze scatters the eastern part of the low cloud deck.
  vec4 winterVeil(vec3 offset) {
    float d=max(1.,length(offset));
    vec3 ray=offset/d;
    float low=1.-smoothstep(.3,14.,offset.y);
    float lobe=smoothstep(.52,.92,dot(ray,${sunGLSL}));
    float path=max(0.,d-22.);
    vec3 haze=vec3(.396,.428,.516)+vec3(.59,.64,.76)*lobe;
    ${sunbreak?`
    // Windborne crystals scatter grazing sunlight in the low valley.
    // At ridge height the thinner column leaves the summit in silhouette.
    float lane=exp(-.029*pow(abs(offset.y+1.9),2.));
    haze+=lane*vec3(.46,.51,.57)*(.24+.76*lobe);
    `:''}
    float density=.0026+.011*low;
    return vec4(haze,1.-exp(-path*density));
  }
  vec3 winterAir(vec3 ground,vec3 offset,float day) {
    ${skyOn?`
    // Powder remains in the valley under a clearer layer above the ridge.
    float d=length(offset);
    float layer=1.-smoothstep(-.5,16.,offset.y);
    float path=max(0.,d-24.);
    float optical=path*(.0035+.009*layer);
    vec3 sky=winterSky(offset/max(1.,d));
    return mix(ground,.99*sky,day*(1.-exp(-optical)));`:'return ground;'}
  }`;

