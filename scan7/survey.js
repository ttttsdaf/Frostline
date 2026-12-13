// Snow014 CC0 surface photogrammetry. RG are linear signed slope coefficients,
// B combines registered albedo, cavity, local thickness and roughness.
const q=new URLSearchParams(globalThis.location?.search).get('scan7');
export const survey=q==='off'?'off':q==='normal'?'normal':'full';
export const uniforms=/* glsl */ `
  uniform sampler2D uSlab;
  uniform mat4 modelMatrix;
  uniform mat3 uBrickNormalToShelter;
`;
// Project the scalar height field along each axis. Its derivatives follow
// the two texture axes; treating RG of every plane as XY loses this rotation.
export const surveyedSlope=/* glsl */ `
  vec3 xyz=vBrickRest*vec3(.61,.49,.61)+uWeathering*vec3(.73,1.37,.97);
  vec3 sX=texture2D(uSlab,xyz.zy).rgb-.5;
  vec3 sY=texture2D(uSlab,xyz.xz).rgb-.5;
  vec3 sZ=texture2D(uSlab,xyz.xy).rgb-.5;
  vec3 facet=vec3(0.,sX.y,sX.x)*weights.x+vec3(sY.x,0.,sY.y)*weights.y+vec3(sZ.xy,0.)*weights.z;
  float compact=dot(vec3(sX.z,sY.z,sZ.z),weights);
  // The rest rig is rigid; transpose of its normal matrix is the inverse
  // position map. Apply the actual per-draw world basis, including twist.
  vec3 d=facet*vec3(.84,.68,.84);
  vec3 micro=normalize(mat3(modelMatrix)*(transpose(uBrickNormalToShelter)*(U+d-U*dot(U,d))));
`;
export const surveyedInputs=/* glsl */ `
  vec3 N=normalize(vBrickNorm);
  vec3 U=normalize(vRestNormal);
  vec3 weights=pow(abs(U),vec3(4.)); weights/=max(.0001,dot(weights,vec3(1.)));
  float elevation=smoothstep(-.09,1.57,vBrickRest.y);
  float top=clamp(N.y,0.,1.);
  float ang=dot(N,normalize(vec3(.88,.39,-.18)));
  float exposedCap=smoothstep(.27,.90,fromAxis.x/2.75);
  float openSky=mix(.37,1.,exposedCap)+.16*top;
  float springLight=uIsArch*smoothstep(.0,.87,dot(N.xz,uGateForward));
`;
export const surveyedGrain=/* glsl */ `
  // Secondary snow grains in the surface's own coordinates. No baked
  // directional light: use the same registered cavities on the return cuts.
  vec3 st=vBrickRest*2.08+uWeathering*vec3(.39,1.23,.91);
  float grains=dot(vec3(texture2D(uSnow02Diff,st.zy).r,texture2D(uSnow02Diff,st.xz).r,
                        texture2D(uSnow02Diff,st.xy).r),weights)-.38;
  float chip=compact*.66;
  float crust=vBakedData.g-.5;
  float powderMask=clamp(.094+.91*compact+1.4*grains+.20*crust,-.46,.54);
  float soot=clamp(1.11+.66*powderMask+.77*chip,.50,1.64);
  float east=smoothstep(-.12,.92,ang+grains*.93+powderMask*.22);
  float sun=east*openSky;
  float layer=smoothstep(-.47,.47,.55*crust+.85*compact+.91*grains+.06);
  float rime=clamp(.09+.25*max(U.y,0.)+.82*layer,0.,1.);
  float rough=mix(.29,.81,rime);
  float grain=clamp(.985+.265*layer+.39*compact+1.18*grains,.54,1.52);
`;

