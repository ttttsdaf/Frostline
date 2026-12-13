// Isolate diffuse sky response without changing normal maps, reflection,
// transmission, the sun, or tone mapping. Use the existing up-facing
// radiance. Down-facing snow sees the darker lower hemisphere.
const choice=new URLSearchParams(globalThis.location?.search).get('scan7');
export const iceAmbient=(choice==='sky'||!choice)?/* glsl */ `
  vec3 upper=fill+vec3(.028,.032,.041);
  vec3 lower=fill*vec3(.20,.24,.31);
  fill=mix(lower,upper,.5+.5*micro.y)+vec3(.015,.016,.023)*uIsArch*(1.-throat);
`:/* glsl */ `
  fill+=vec3(.028,.032,.041)*skyAccess*skyAccess+vec3(.015,.016,.023)*uIsArch*(1.-throat);
`;

