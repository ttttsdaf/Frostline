import {iceAmbient} from './scan7/sky.js';
import {survey,uniforms,surveyedSlope,surveyedInputs,surveyedGrain} from './scan7/survey.js';
import {sunbreak,light7,sunGLSL} from './winter.js';
import {snowInputs,legacyLight,domeLight} from './rime.js';

const reveal = /* glsl */ `
  float scanBand=exp(-13.69*rimDistance*rimDistance)*uRevealRim*2.45;
  float burst=uCrownFlash*5.7*(1.-smoothstep(.39,1.93,rimDistance));
  float edgeSweep=uFormedEdges*(.18+.84*smoothstep(-.18,.8,ang));
  vec3 scan=vec3(.96,.985,1.)*(scanBand+burst+edgeSweep+.18*uFlare);
  scan+=vec3(.91,.97,1.)*joint*(.55+.45*top)*1.55*uFormedEdges*smoothstep(.05,.42,rimDistance);
  vec3 openingFace=mix(opaque,vec3(.39,.44,.52),.09*uFormedEdges);
  vec3 outgoingLight=mix(openingFace+scan,resting,uGateGlow);
  // The freezing front passes the surface long before trapped light
  // drains from cut edges. Exposed upper joints carry the last of it.
  if(uFormedEdges>0.){
    float crest=pow(max(.0,U.y),2.);
    float skyward=smoothstep(-.34,.86,ang);
    float trapped=(.13+.87*skyward)*(.32+.68*elevation);
    float scatter=trapped*(.21+.44*crest+1.45*joint)+
                  (.11+1.75*crest)*turn+.54*joint;
    outgoingLight+=vec3(.74,.86,1.)*(uFormedEdges*uGateGlow)*scatter;
  }
`;

// Retain the R2 response, shared texture inputs, and R3 opening.
const oldSurface=/* glsl */ `
  float crust=vBakedData.g;
  vec3 field=vBrickRest*vec3(.32,.41,.34)+uWeathering*vec3(.89,.71,.61);
  vec2 xz=texture2D(uPackedNormal,field.xz,.2).xy-.5;
  vec2 yz=texture2D(uPackedNormal,field.yz,.2).xy-.5;
  vec2 xy=texture2D(uPackedNormal,field.xy,.2).xy-.5;
  vec3 flutes=vec3(xz.x,0.,xz.y)*weights.y + vec3(0.,yz)*weights.x + vec3(xy,0.)*weights.z;
  vec2 fineSnow=grit.xy-.5;
  vec3 slope=.18*flutes+vec3(.15*chips+.31*fineSnow,0.);
  ${survey==='off'?'vec3 micro=normalize(N+slope-N*dot(slope,N));':surveyedSlope}
  float ravine=dot(flutes,vec3(.75,.49,.66));
  float layer=smoothstep(-.40,.40,.54*(crust-.5)+.74*ravine+.60*chip+.7*powderMask);
  // Packing varies at rest, while the response to grazing sun follows rotation.
  float rime=clamp(.09+.25*max(U.y,0.)+.82*layer,0.,1.);
  float rough=mix(.29,.81,rime);
  float crystal=dot(fineSnow,vec2(.79,.96))+.25*chip;
  float grain=clamp(.80+.39*layer+.62*(dry-.38)+.37*grains+.41*crystal,.43,1.57);
`;
const surface=/* glsl */ `
  float skin=min(vEdge.y,mix(2.,vEdge.z,uIsArch));
  float joint=exp(-max(0.,vEdge.x)*38.);
  float turn=smoothstep(.001,.052,skin);
  float cutDepth=smoothstep(.025,.18,skin);
  float frontCut=1.-smoothstep(.004,.045,vEdge.z);
  float throat=uIsArch*smoothstep(.485,.60,vEdge.y)*(1.-frontCut);

  // Surface coordinates stay attached to the block as it rises.
  vec3 V=normalize(cameraPosition-vIceWorld);
  // Microstructure shares the stratified relief cut into the outer crust.
  vec3 L=${sunGLSL};
  ${survey==='full'?surveyedSlope+surveyedGrain:oldSurface}
  float direct=dot(L,micro);
  float skyAccess=smoothstep(-.38,.98,N.y);
  float diffuse=max(0.,(direct+.09+.23*rime)/1.2);
  float solar=diffuse*diffuse*(.11+1.02*openSky)*(1.-.31*top);
  float lip=smoothstep(.6,.94,dot(N.xz,uGateForward));
  float archFace=uIsArch*frontCut;
  float archSun=archFace*(.78+.47*clamp(direct,-.35,.77));
  float oblique=1.-clamp(dot(micro,V),0.,1.);
  float fresnel=.018+.55*pow(oblique,5.);
  vec3 R=reflect(-V,micro);
  float halfN=max(0.,dot(micro,normalize(V+L)));
  float peak=pow(halfN,3.+7./(rough*rough));
  float flank=smoothstep(.13,.91,N.x);
  vec3 spec=fresnel*(vec3(.32,.39,.54)*smoothstep(-.39,.49,R.y)+vec3(.62,.63,.70)*smoothstep(.42,.92,dot(R,L)))*(.27+.63*(1.-rime));
  #ifdef ENVMAP_TYPE_PMREM
  vec3 reflectance=textureLod(envMap,envMapRotation*R,roughnessToMip(rough*.76)).rgb;
  spec=reflectance*(.36+.42*(1.-rough))*fresnel;
  #endif
  spec+=vec3(.11,.119,.128)*peak*(.35+.9*(1.-rough));
  vec3 fill=mix(vec3(.023,.026,.049),vec3(.031,.033,.055),elevation);
  ${iceAmbient}
  vec3 diffuseColorIce=fill+vec3(.92,.95,1.)*(solar+.104*flank*openSky*(1.-turn)+.126*archSun);
  // Integrate the pale low sky across the snow-coated lip. The skyward
  // normal and cut-wall depth determine how much of the arc can see it.
  ${light7?`
  vec3 horizonDir=normalize(vec3(.79,.43,.32));
  float cap=smoothstep(.03,.83,dot(micro,horizonDir));
  float skyExposure=cap*(.2+.8*openSky)*(1.-throat);
  diffuseColorIce+=vec3(.13,.146,.176)*skyExposure*skyExposure*(.34+.66*rime);
  float rounded=exp(-68.*abs(vEdge.x));
  float iceEdge=mix(rounded,max(rounded,exp(-65.*abs(vEdge.y))),uIsArch);
  spec+=vec3(.39,.47,.58)*iceEdge*skyExposure*(.22+.78*rime);
  `:''}
   ${sunbreak?`
  // Frost scatters a bright sky at grazing incidence, while the broad
  // front face remains largely in shadow. Evaluate on the moving normal.
  float flankSky=smoothstep(.03,.82,dot(micro,normalize(vec3(.94,.22,.04))));
  float crustGlow=pow(clamp(1.-dot(V,micro),0.,1.),1.98);
  spec+=vec3(.69,.79,.98)*flankSky*crustGlow*(.48+.76*layer)*(1.-throat);
  diffuseColorIce*=mix(vec3(.79,.82,.87),vec3(1.16),flankSky);
  `:''}
  vec3 opaque=diffuseColorIce*grain+spec;
  // Occlusion is localized to contact with snow and seated cut faces.
  vec2 dGate=vBrickRest.xz-uArchOrigin.xz;
  float gateWidth=dot(dGate,vec2(uGateForward.y,-uGateForward.x));
  float gateHeight=max(.0,vBrickRest.y-uArchOrigin.y);
  float gateRadius=length(vec2(gateWidth,gateHeight));
  float shadow=smoothstep(.80,1.24,gateRadius)*(1.-smoothstep(1.20,1.75,gateRadius));
  shadow*=smoothstep(1.7,2.4,dot(fromAxis,uGateForward))*(1.-uIsArch);
  float seatedContact=1.-smoothstep(.02,.45,uLift);
  float occlusion=mix(1.,.38,turn)*(1.-.26*joint*seatedContact);
  occlusion*=1.-.23*shadow*seatedContact;
  occlusion*=1.-.36*(1.-smoothstep(-.05,.41,vBrickRest.y));
  opaque*=occlusion;
  vec3 returnWall=vec3(.013,.016,.023)*grain+vec3(.017,.019,.023)*(1.-smoothstep(.09,.7,vEdge.z))*(.39+.56*elevation);
  opaque=mix(opaque,returnWall,throat);
  float margin=exp(-max(.0,vEdge.x)*54.)*(1.-turn);
  opaque+=vec3(.055,.065,.082)*margin*(.14+layer+.62*top);

`;
// Distances come from cut-stone's unrolled arch: x to a bed, y to the
// extrados (0..0.672), z to the face (0..1.62). World displacement is
// measured per fragment, so the pivot and the free end can open unevenly.
const displacement=/* glsl */ `
  vec3 localPos=(uWorldToShelter*vec4(vIceWorld,1.)).xyz;
  vec3 delta=localPos-vBrickRest;
  vec3 localN=normalize(mat3(uWorldToShelter)*N);
  float travel=length(delta);
  float opening=smoothstep(.035,.61,travel);
`;
const archLight=/* glsl */ `
  float wallDepth=max(0.,vEdge.z);
  float wall=uIsArch*smoothstep(.615,.669,vEdge.y)*(1.-frontCut);
  float bed=(1.-smoothstep(.003,.043,vEdge.x))*turn*(1.-wall);
  // Distance to the bevel where the intrados meets the front face.
  // Use both distances here so the entire mouth face cannot become emissive.
  float lipDistance=length(vec2(.672-vEdge.y,wallDepth));
  float innerRim=exp(-436.*lipDistance*lipDistance);
  float edge=exp(-880.*vEdge.x*vEdge.x);
  // Light enters from the high eastern opening. The intrados is sheltered
  // deeper in the barrel, unless the stone moves far enough to uncover it.
  vec3 gateAcross=vec3(uGateForward.y,0.,-uGateForward.x);
  float sky=clamp(.54-.42*dot(localN,gateAcross)-.29*localN.y,.08,1.);
  float depthLoss=exp(-.92*max(0.,wallDepth-.74*travel));
  float scatterCut=.81+.28*layer+.31*powderMask;
  // Seated joints admit skylight from the east. Opening replaces their
  // narrow light path with the broader newly exposed bed and wall.
  float easternSky=smoothstep(-.25,.54,gateWidth);
  float jointAccess=easternSky*(.32+.68*smoothstep(.14,.78,vBrickRest.y));
  float seated=jointAccess*(.115*wall*depthLoss+.88*innerRim+
               edge*(.12+.67*wall)*(.34+.66*depthLoss));
  // Snow below the entrance reflects light into the vertical walls.
  // The down-facing soffit remains in shadow under its projecting block.
  float soffit=smoothstep(.20,.72,-localN.y);
  float returnLight=wall*mix(.07+.20*sky,.024,soffit)*depthLoss;
  float bedLight=bed*(2.58+1.15*sky);
  float outerRadius=length(vec2(vEdge.y,wallDepth));
  float rimLight=edge*(.25+1.38*wall+.29*bed)+1.64*innerRim+.46*exp(-425.*outerRadius*outerRadius);
  float clearance=1.;
  #ifdef BED_CONTACT
    // Probe the neighbouring solid at this point of the original joint.
    // A shared rigid motion preserves contact even at large world travel.
    vec4 probePoint=vec4(vBrickRest,1.);
    vec3 opp=dot(uCutPlane,probePoint)>0. ? (uRightBed*probePoint).xyz : (uLeftBed*probePoint).xyz;
    vec3 gap=opp-localPos;
    float airGap=max(0.,dot(gap,localN))+.23*length(gap);
    clearance=smoothstep(.018,.31,airGap);
  #endif
  float exposed=(1.08+.23*uGlowTrail)*(bedLight*uCutGain*mix(.13,1.,clearance)+returnLight+rimLight*mix(.44,1.,clearance));
  opaque*=1.-.24*opening*frontCut;
  vec3 transmission=vec3(.77,.86,1.12)*scatterCut*
      mix(seated,exposed,opening);
  // Attenuate ambient fill once along the tunnel, at rest only. A separate
  // control keeps R4's depth loss to isolate it from the change in flux.
  float cavity=mix(1.,.60,smoothstep(.14,.73,wallDepth)*shadeWeight);
  resting=clamp(opaque*cavity+transmission,vec3(.003),vec3(5.));
`;

// "control" retains R4, "grain" changes texture alone, "cut" changes
// transmission alone, "shade" changes tunnel attenuation alone.
const mode=new URLSearchParams(globalThis.location?.search).get('ice5');
const combined=!['control','grain','cut','shade'].includes(mode);
const useCut=combined||mode==='cut';
const useShade=combined||mode==='shade';
const light=useCut ? /* glsl */ `
  if (uIsArch>.5) {
    ${archLight}
  } else {
    ${domeLight(combined)}
  }
` : legacyLight;

export function firn(fragment) {
  const entry=/\bvoid\s+main\s*\(\s*(?:void\s*)?\)\s*\{/g;
  const main=entry.exec(fragment);
  if(!main||entry.test(fragment)) throw new Error('Firn requires a unique GLSL main function');
  return fragment.slice(0,main.index)+`
    ${survey!=='off'?uniforms:''}
    void main() {
      float rimDistance=vBrickRest.y-uFrostFront;
      if(rimDistance<0.) discard;
      vec2 fromAxis=vBrickRest.xz-uDomeCenter.xz;
      vec4 diffuseColor=vec4(1.);
      const float rockStrength=${combined||mode==='grain'?'.46':'1.'};
      ${survey==='full'?surveyedInputs:snowInputs}
      ${surface}
      ${useCut||useShade?displacement:''}
      float shadeWeight=${useShade?'1.-opening':'1.'};
      vec3 resting;
      ${light}
      ${reveal}
      #include <opaque_fragment>
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`;
}

