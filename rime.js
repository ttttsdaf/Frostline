// Material comparisons use the same LoD, key, HDRI and linear bloom path.
// The new meshes carry depth from the outer skin and distance to a cut in metres.
export const snowInputs = /* glsl */ `

  vec3 N=normalize(vBrickNorm);
  vec3 U=normalize(vRestNormal);
  vec3 weights=pow(abs(U),vec3(4.0)); weights/=max(.0001,dot(weights,vec3(1.)));
  vec3 st=vBrickRest*vec3(1.18,1.08,1.18)+uWeathering*vec3(1.13,.87,.76);
  vec3 grit=texture2D(uSnow02NorStudy,st.zy,-.42).xyz*weights.x
           +texture2D(uSnow02NorStudy,st.xz,-.42).xyz*weights.y
           +texture2D(uSnow02NorStudy,st.xy,-.42).xyz*weights.z;
  float grains=dot(grit.xy-.5,vec2(1.06,.54));
  vec2 folded=vec2(st.x+st.z*.72,st.y+.27*st.z);
  float strata=texture2D(uSnow014Diff,folded*.52).r;
  float frost=texture2D(uSnow02Diff,folded*2.4,-.55).r;
  float powderMask=clamp((strata-.47)*1.4+(frost-.39)*1.3+grains*1.3,-.48,.58);
  float elevation=smoothstep(-.09,1.57,vBrickRest.y);
  float top=clamp(N.y,0.,1.);
  float ang=dot(N,normalize(vec3(.88,.39,-.18)));
  float east=smoothstep(-.12,.92,ang+grains*.93+powderMask*.22);
  float exposedCap=smoothstep(.27,.90,fromAxis.x/2.75);
  float openSky=mix(.37,1.,exposedCap)+.16*top;
  float sun=east*openSky;
  vec2 chips=rockStrength*(texture2D(uPackedNormal,folded*.75,-.7).xy-.5);
  float chip=dot(chips,vec2(.64,.72));
  float dry=texture2D(uSnow02Diff,folded*3.2,-.95).r;
  float soot=clamp(1.+.68*powderMask+.38*grains+.60*chip+.89*(dry-.38),.47,1.68);
  float sideLight=smoothstep(.0,.87,dot(N.xz,uGateForward));
  float springLight=uIsArch*sideLight;
`;

const strataSurface = /* glsl */ `
  vec3 night=mix(vec3(.017,.023,.043),vec3(.035,.042,.067),elevation);
  vec3 litIce=night*(.86+uWeathering*.23)+vec3(.84,.86,.92)*sun*sun
              +vec3(.044,.048,.052)*top*top;
  litIce+=vec3(.083,.091,.104)*springLight*(.90+.57*powderMask);
  litIce*=mix(soot,1.,uIsArch*.31);
  vec2 frostCuts=texture2D(uPackedNormal,folded*1.72,-1.).rg-.5;
  float flakes=smoothstep(.095,.28,dot(frostCuts,vec2(.44,.85)));
  litIce+=vec3(.067,.072,.088)*flakes*(.12+sun*2.+springLight);
  litIce+=vec3(.008,.009,.012)*uIsArch*soot;
  vec3 reflected=max(vec3(0.),outgoingLight-totalEmissiveRadiance);
  float skin=min(vEdge.y,mix(2.,vEdge.z,uIsArch));
  float joint=exp(-max(0.,vEdge.x)*38.);
  float turn=smoothstep(.001,.052,skin);
  float cutDepth=smoothstep(.025,.18,skin);
  float heel=1.-smoothstep(.0,.20,vBrickRest.y);
  float frontCut=1.-smoothstep(.004,.045,vEdge.z);
  float throat=uIsArch*smoothstep(.485,.60,vEdge.y)*(1.-frontCut);
  float footShade=.68+.32*smoothstep(0.,.56,vBrickRest.y);
  vec3 tunnelIce=vec3(.030,.036,.056)*soot*(.53+.91*elevation)+vec3(.035)*elevation;
  float revealCut=1.-smoothstep(.105,.56,vEdge.z);
  litIce=mix(litIce,tunnelIce+vec3(.044)*revealCut*soot,throat);
  vec3 opaque=mix(litIce,reflected,.15);
  opaque*=mix(1.,.60,turn)*footShade;
  opaque+=vec3(.013,.018,.026)*turn*(1.-cutDepth)*(1.+powderMask);
`;

// The dome retains the R4 response. This block is also used by legacy study materials.
const reflectedCuts=!new URLSearchParams(globalThis.location?.search).has("noBounce");
const independent7=new URLSearchParams(globalThis.location?.search).has("unlinked");
const joints7=!new URLSearchParams(globalThis.location?.search).has("loose7");
export const domeLight = moving => /* glsl */ `
  float aperture=smoothstep(.02,mix(.31,.48,max(uIsArch,uHoverStrength)),max(uGlowTrail,uLift));
  float acrossRing=length(vec2((fromAxis.x+.68)*.62,(vBrickRest.y-2.1)*.81));
  float wave=exp(-acrossRing*acrossRing*.72)*(.7+.3*smoothstep(1.2,2.3,fromAxis.y));
  float diffusion=exp(-max(0.,vEdge.x)*19.)*(.83+.17*powderMask);
  float staticGlow=((.003+.237*wave*elevation)*mix(1.,.34,uHoverStrength))*mix(1.,.13,uIsArch);
  vec3 pale=vec3(.63,.84,1.19);
  float volume=staticGlow*(.28*diffusion+.84*turn+1.1*cutDepth);
  volume+=uIsArch*(.16*joint*throat+.008*turn*throat);
  ${moving?`
  // Broad illumination inside a separated course. Use actual travel:
  // the pivot stays dark, the exposed end sees the surrounding snow.
  float skyPath=clamp(.48+.35*localN.y+.27*dot(localN,L),.1,1.);
  float freeBed=smoothstep(.064,.365,travel)*uHoverStrength;
  float peel=mix(aperture*(.16*diffusion+.32*turn+1.20*cutDepth),
     (.118*diffusion+.425*turn+(1.04+1.54*skyPath)*cutDepth),freeBed);
  pale=mix(pale,vec3(.828,.947,1.14),freeBed*turn);
  `:'float peel=aperture*(.16*diffusion+.32*turn+1.20*cutDepth);'} 
  peel*=mix(1.04,.90,uIsArch)*(1.-.92*throat);
  ${moving&&joints7?`
  // Admit light to a cut only when its neighbour peels away. A block
  // moving in lockstep with its support stays optically seated.
  vec4 seatedPoint=vec4(vBrickRest,1.);
  float lateral=dot(U,uCutPlane.xyz);
  vec4 facing=abs(lateral)>abs(U.y)?
    (lateral>0.?uRightBed*seatedPoint:uLeftBed*seatedPoint):
    (U.y>0.?uHigher*seatedPoint:uLower*seatedPoint);
  vec3 jointDelta=facing.xyz-localPos;
  float jointLight=${independent7?'1.':'smoothstep(.012,.235,max(0.,dot(localN,jointDelta))+.34*length(jointDelta))'};
  float skinLight=smoothstep(.01,.11,skin);
  float inside=mix(.15,1.,skinLight);
  // Deeper inside, both courses receive diffuse light through the open
  // cavity, even if the far side of that particular bed remains seated.
  float interior=smoothstep(.13,.32,skin);
  float escape=mix(.065,1.,mix(jointLight,1.,.83*interior))*inside;
  // The portion of inner light visible at a moving face scales with
  // its projected opening. Deep cuts still scatter through smaller gaps.
  // Raised voussoirs also open a path to the courses around the entrance.
  float doorDistance=length(vBrickRest-uArchOrigin);
  float portal=smoothstep(.05,.48,uPortalOpen)*(1.-smoothstep(1.,4.,doorDistance));
  float cone=max(smoothstep(.06,.56,uLift),portal);
  float access=mix(.065+.935*cone,.31+.69*cone,interior);
  peel*=mix(.31+.69*inside,escape*access,uHoverStrength)*uCutGain;
  ${reflectedCuts?`
  // The fixed half of an opening sees its moving neighbour too. Only
  // exposed mid-wall returns receive that light, not the visible facade.
  float slit=smoothstep(.055,.31,dot(localN,jointDelta)+.25*length(jointDelta));
  float returnDepth=smoothstep(.058,.25,skin);
  float wallBand=smoothstep(.54,1.08,vBrickRest.y)*(1.-smoothstep(2.37,3.52,vBrickRest.y));
  // The far half of a slit only lights up once the opposite stone
  // has actually cleared the bevel. Keep the rise local to that pair.
  // Deep shade on the west has only diffuse sky. Keep the direct path
  // to the eastern light for the central courses and the portal.
  float daySide=smoothstep(-.65,-.25,fromAxis.x/uDomeOuterRadius);
  float clearance=mix(smoothstep(.20,.68,length(jointDelta)),1.,daySide);
  float bounced=slit*clearance*wallBand*returnDepth*uHoverStrength*min(uCutGain,1.);
  peel+=bounced*max(0.,1.73-.69*peel)*(.83+.17*skyPath);
  `:''}
  volume*=mix(.14,.56,skinLight);
  // One diffuse receiver per shaded sample. The virtual disk gathers
  // light from the open courses, including on the opposite inner wall.
  // A weak scattering lobe picks up cut faces at a grazing incidence.
  // Keep opaque outside crust and the thick entry dependably dark.
  if (uSkylight.w>.0001 && skin>.021) {
    vec3 skyRay=uSkylight.xyz+uDomeCenter-localPos;
    float d2=max(.18,dot(skyRay,skyRay));
    vec3 toward=skyRay*inversesqrt(d2);
    float approach=smoothstep(-.55,.72,dot(localN,toward));
    float emission=clamp(.64-.32*dot(toward,uSkylight.xyz),.26,1.);
    float extent=uSkylight.w/(uSkylight.w+d2);
    float receiving=smoothstep(.023,.18,skin)*mix(jointLight,1.,interior);
    float light=receiving*emission*(.23+.77*approach)*extent;
    // An opening smaller than the bevel initially catches light on
    // the facing pair only. Limit recirculation to exposed inner ice.
    float inlet=mix(smoothstep(.20,.83,uSkylight.w),
                    smoothstep(.72,1.92,uSkylight.w),uContactSun);
    float radiant=(1.-exp(-9.6*light))*inlet;
    float scatterBed=.75+.25*smoothstep(.42,.56,skin);
    float cavityDepth=smoothstep(.045,.409,skin);
    float dose=radiant*scatterBed*(.32+.68*cavityDepth)*(.88+.12*skyPath);
    peel+=dose*max(0.,2.39-.81*peel);
    pale=mix(pale,vec3(.865,.959,1.14),dose);
  }
  `:''}
  float rim=max(turn,joint)*uHoverStrength*.046*(1.-.69*throat);
  vec3 snowFlux=pale*(volume+rim+peel)*(.96+.1*powderMask);
  float returnEdge=exp(-max(0.,vEdge.z)*39.)*uIsArch;
  float occl=1.-.40*uIsArch*smoothstep(.14,.73,vEdge.z)*shadeWeight;
  float skyCut=pow(1.-abs(dot(N,normalize(cameraPosition-vIceWorld))),4.);
  opaque+=vec3(.021,.024,.032)*skyCut*soot;
  opaque*=1.-.30*returnEdge-.17*joint;
  opaque+=vec3(.021,.024,.031)*aperture*soot;
  opaque+=vec3(.12,.129,.15)*springLight*aperture;
  opaque+=vec3(.012,.014,.018)*uIsArch*soot;
  opaque+=vec3(.107,.121,.15)*throat*exp(-max(0.,vEdge.z)*15.)*soot;
  float revealRim=exp(-abs(vEdge.y-.598)*55.)*uIsArch*frontCut;
  opaque*=1.-.44*revealRim;
  float snowLine=smoothstep(.42,.92,U.y)*(1.-smoothstep(.04,.13,skin));
  float hardPack=smoothstep(-.11,.16,chip+grains*.27);
  opaque+=vec3(.021,.023,.028)*snowLine*hardPack*(.54+.65*elevation);
  opaque+=vec3(.05,.06,.09)*(1.-uIsArch)*exp(-max(0.,vEdge.x)*61.)*sun*soot;
  float cutRim=uIsArch*exp(-abs(vEdge.y-.026)*49.)*exp(-abs(vEdge.z-.008)*29.);
  opaque+=vec3(.14,.15,.165)*cutRim*soot;
  float caustic=clamp(.83+.42*powderMask+.33*chip,.48,1.35);
  snowFlux*=mix(1.,caustic,aperture)*mix(1.,.98,uIsArch);
  snowFlux+=vec3(.20,.25,.31)*joint*uIsArch*aperture;
  // With the wind at rest, let a patch of light pass behind the joints.
  float quiet=1.-smoothstep(.0,.11,uHoverStrength);
  snowFlux*=mix(1.,1.02+.68*uIdleStrength,quiet*(1.-uIsArch)*(1.-smoothstep(.018,.12,uGlowTrail)));
  // Backlight leaves the thicker outer crust comparatively dark. Only
  // the narrow rim and open inner cut catch light when the arch lifts.
  float freeWave=1.-smoothstep(.025,.65,uHoverStrength);
  float advancing=smoothstep(-1.7,1.5,vBrickRest.x);
  float arcLight=uIsArch*(1.-.78*throat);
  float fresh=.84+.46*advancing+.18*arcLight+.17*smoothstep(.04,.19,uLift)*(1.-smoothstep(.19,.33,uLift));
  // Prefer thin translucent lips over fully luminous broad side walls.
  float thinCut=exp(-max(.0,skin)*5.4);
  float coolReturn=.71+.32*thinCut+.29*powderMask+.25*advancing;
  snowFlux*=mix(1.,fresh*mix(1.,coolReturn,turn),freeWave);
  snowFlux+=freeWave*.075*aperture*joint*vec3(.75,.89,1.07);
  snowFlux+=freeWave*arcLight*vec3(.65,.76,.93)*aperture*(.14*joint+.57*turn);
  opaque*=1.-freeWave*(1.-smoothstep(.0,.029,vEdge.x))*(1.-.94*aperture)*.16;
  float rightJamb=smoothstep(1.60,2.35,vBrickRest.x)*uIsArch;
  float archRim=exp(-abs(vEdge.z-.025)*54.);
  float exposed=1.-smoothstep(.05,.78,vEdge.z);
  snowFlux+=freeWave*rightJamb*vec3(.37,.45,.62)*
    (.83*joint*(.18+.77*throat)+.42*archRim*throat)*(.53+.47*exposed);
  opaque+=rightJamb*vec3(.047,.052,.063)*throat*exposed*soot;
  // A fully open portal exposes the eastern beds to direct light.
  float daylight=smoothstep(.06,.51,fromAxis.x/uDomeOuterRadius)
      *smoothstep(.28,.63,uPortalOpen)*uHoverStrength*uContactSun;
  snowFlux*=1.+3.5*daylight;
  resting=clamp(opaque*occl+snowFlux,vec3(.003),vec3(2.4+10.*daylight));
`;

export const legacyLight=domeLight(false);
export const stratified = /* glsl */ `
  const float rockStrength=1.;
  const float shadeWeight=1.;
  ${snowInputs}
  ${strataSurface}
  vec3 resting;
  ${legacyLight}
  outgoingLight=mix(outgoingLight,resting,uGateGlow);
  #include <opaque_fragment>
`;

