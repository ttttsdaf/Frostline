// Shading evaluated in the assembled shelter's coordinates. It follows each
// moving block without using the camera, a projected photo, or a second shell.
export const snowLight = /* glsl */ `
  // Use projection weights before normal perturbation. Front, haunch and
  // top keep the same grain density, even on stretched atlas islands.
  vec3 sn = normalize(vRestNormal);
  vec3 w = sn * sn;
  w *= w;
  w /= max(dot(w,vec3(1.)), .001);
  vec3 q = vBrickRest * .78 + uWeathering * vec3(.46,.32,.82);
  vec2 slopeTex = texture2D(uPackedNormal, q.zy).rg * w.x
                + texture2D(uPackedNormal, q.xz).rg * w.y
                + texture2D(uPackedNormal, q.xy).rg * w.z;
  float relief = dot(slopeTex - .505,vec2(.63, .32));
  float patchSnow = texture2D(uSnow02Diff, (q.xy + vec2(.39,-.59)*q.z)*2.1).r;
  float dust = clamp(relief + (patchSnow - .373)*1.15,-.36,.46);
  // Low solar elevation, snow bounce and a narrow penumbra on the return
  // of the arch. Scattering wraps into shadow, unlike a polished highlight.
  vec3 wn = normalize(vBrickNorm);
  float faceSun = dot(wn,normalize(vec3(.89,.29,-.36)));
  float horizon = smoothstep(-.16,.89,faceSun + dust*.83);
  float shoulderSun = smoothstep(.06,.89,fromAxis.x/uDomeOuterRadius);
  float aboveFoot = smoothstep(-.12,1.36,vBrickRest.y);
  float wrapSun = horizon * mix(.36,1.,shoulderSun) + .13*shoulderSun;
  vec3 shadowSnow = mix(vec3(.026,.031,.056),vec3(.048,.057,.087),aboveFoot);
  vec3 lit = shadowSnow + vec3(.56,.60,.67)*wrapSun*wrapSun;
  float socket = mix(.42,1.,smoothstep(.05,.85,bakedAO));
  float edgeShade = mix(.55,1.,smoothstep(.18,.78,outFacing));
  vec3 body = lit * mix(socket,1.,.45) * edgeShade;
  body *= (1. + dust*.88) * (.91+.18*uWeathering);
  vec3 physical = max(vec3(0.),outgoingLight-totalEmissiveRadiance);
  vec3 packedSnow = mix(body, physical, .30);
  float shoulder = smoothstep(.58,.97,1.-abs(outFacing-.64));
  float aperture = smoothstep(.018,.37,glowState);
  float bounced = max(uHoverStrength*.35,uIdleStrength*.24);
  float chisel = smoothstep(.18,.8,sideWall + .33*bevel);
  vec3 frostColor = vec3(.69,.88,1.21);
  float softEdge = (aperture*.22 + bounced*.14) * shoulder;
  // Grazing skylight catches compacted snow on the rounded arris.
  packedSnow += vec3(.030,.036,.050) * bevel * (.58+powder.r) * (.75+dust);
  packedSnow += vec3(.012,.017,.022) * aboveFoot * dust;
  float exposedArch = uIsArch * smoothstep(.2,.86,outFacing);
  packedSnow += vec3(.095,.094,.10) * exposedArch * smoothstep(.25,.98,dot(wn.xz,uGateForward)) * (1.+dust);
  packedSnow += vec3(.024,.026,.032) * smoothstep(.54,.92,sn.y) * smoothstep(2.2,4.4,vBrickRest.y);
  float doorway = uIsArch * (1.0-smoothstep(-.64,-.35,backFacing));
  vec3 tunnel = vec3(.052,.061,.086)*(1.+dust) + vec3(.08,.088,.088)*smoothstep(.12,1.8,vBrickRest.y);
  packedSnow = mix(packedSnow,tunnel,max(tunnelWall,doorway)*.60);
  // Light travels through cut faces. Keep narrow outer rims lit even
  // when the inner wall is hidden by the arch's front bevel.
  float portalLight = archRim * (.13 + .66*max(aperture,uHoverStrength*.74));
  vec3 trans = totalEmissiveRadiance * vec3(.88,1.05,1.34) * mix(.10,1.,max(aperture,uIsArch)) * (1. - .72*tunnelWall);
  trans *= (1. + .3*dust) * mix(1., .82, smoothstep(.36,.92,height)*aperture);
  trans += frostColor*(softEdge + portalLight + chisel*(.19*aperture+.10*bounced) + .065*bevel*max(bounced,aperture));
  // Scatter across the front return, but leave the outer jamb in shade.
  float edgeGlow = smoothstep(.48,.95,dot(sn.xz,uGateForward));
  float bevelArc = 4.*edgeGlow*(1.-edgeGlow);
  float jamb = smoothstep(.16,.64,across);
  float sill = 1.-smoothstep(.015,.068, abs(vBrickRest.y-uArchPierTopY));
  trans = mix(trans, trans * (.68 + .32*jamb) + frostColor * (
    .33*bevelArc*(.22+.78*jamb) + .32*jamb*sill + .04*aperture*bevel
  ), uIsArch);
  packedSnow += vec3(.014,.018,.027) * aboveFoot * shoulderSun;
  outgoingLight = mix(outgoingLight, packedSnow + trans, uGateGlow);
  #include <opaque_fragment>
`;
