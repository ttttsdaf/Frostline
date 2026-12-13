import {windLightGLSL} from './wind7/filaments.js';
const bank7=!new URLSearchParams(globalThis.location?.search).has("bank6");
// Same shader inputs as E01. Isolate the source of a visual or timing change.
const erosion = new URLSearchParams(globalThis.location?.search).get('erosion');
const ledges = bank7 && erosion!=='off' && erosion!=='far';
const ridges = bank7 && erosion!=='off' && erosion!=='near';
import {sunbreak,light7,skyOn,reliefOn,sunGLSL,atmosphereGLSL} from './winter.js';
import {ShaderMaterial} from 'three';

// Static snow under the same two broad light lobes as the shelter. Move
// sky, topography and distance terms to the vertices. Only small-scale
// relief, the advancing frost and local light spill need pixel evaluation.
export function makeLeanTerrainMaterial(wind, gust, noise, front) {
  return new ShaderMaterial({
    name: 'Frostline · two-scale snow',
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vMacroUv;
      varying vec2 vValley;
      varying vec4 vSlope;
      varying float vCover;
      varying vec4 vSnow;
      varying vec2 vHighlight;
      varying vec4 vAir;
      uniform float uFogScale;
      attribute vec2 skyAccess;
      ${atmosphereGLSL}
      void main(){
        vec3 p = (modelMatrix * vec4(position, 1.)).xyz;
        vec3 n = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
        vWorldPos = p;
        vec3 view=normalize(cameraPosition-p);
        vHighlight=vec2(dot(n,normalize(view+${sunGLSL})),pow(clamp(1.-dot(n,view),0.,1.),3.));
        // Horizon fog varies slowly across a single grid step.
        ${light7&&skyOn?'vAir=winterVeil(p-cameraPosition);':'vAir=vec4(winterSky(-view),1.-(winterAir(vec3(1.),p-cameraPosition,1.).r-winterAir(vec3(0.),p-cameraPosition,1.).r));'}
        vMacroUv = uv;
        vec2 q = vec2(dot(p.xz, vec2(.975,.226)) - .88, dot(p.xz, vec2(-.226,.975)) + .2);
        vValley = q;
        float d = length(p.xz);
        float near = 1. - smoothstep(13.7, 18.6, d);
        float east = smoothstep(-21., 18., q.x);
        float summit = smoothstep(68., 93., -q.y);
        float escarpment = smoothstep(9., 13., p.y);
        float ridge = smoothstep(30., 39., -q.y) * (1. - summit) * smoothstep(4., 9., p.y);
        // Distinct terrain planes receive the same low directional sun.
        // The source mesh is a heightfield, so use the rock normal to
        // drive snow retention, and a broader lobe for diffuse ice.
        float raking = dot(n, ${sunGLSL});
        float steep = smoothstep(.018,.164,1.-n.y);
        float shelter = smoothstep(-.35,.45,-dot(n.xz,vec2(.83,-.56)));
        float deposit = .32 + .67*shelter - .50*steep;
        float air = smoothstep(7., 55., distance(cameraPosition,p)) * (uFogScale - 1.);
        float basin=mix(.282,.456,east)+.078*escarpment;
        float snowLine=smoothstep(2.,7.5,p.y);
        float relief=mix(.306,.53,snowLine);
        float shelf=smoothstep(28.,40.,-q.y)*(1.-smoothstep(63.,78.,-q.y));
        float summitLight=.65+.31*raking;
        basin+=relief*(raking-.17)+.055*deposit;
        basin=mix(basin,summitLight,summit);
        basin*=1.-.12*shelf*ridge;
        vSlope=vec4(mix(basin,.49,air),.19+.31*steep+.26*ridge-.130*summit,near,raking);
        ${ridges?`
        // Leeward slopes collect a continuous snow cover. Above the saddle
        // the more distant skyline loses small-scale rock contrast first.
        float lee=smoothstep(.30,.94,deposit);
        vSlope.y*=1.-.46*lee-.26*summit;
        float eastBank=smoothstep(4.,17.,q.x)*(1.-summit)*(1.-near);
        vSlope.x*=1.-eastBank*(.12+.11*steep);
        vSlope.x+=.036*lee*ridge;
        vAir.w=mix(vAir.w,.76,.47*summit);
        `:''}
        vCover=deposit;
        float wind = smoothstep(6.7, 9., q.y - .48 * (q.x + 1.6));
        float apron = smoothstep(2.95, 5.95, d);
        float lip = 1. - smoothstep(.05, 1.6, abs(q.y - .53 * (q.x + 1.9) - 8.78));
        float west = 1. - smoothstep(-3.6, -.4, q.x);
        float exposure = mix(.193,.265,smoothstep(-5.,4.,p.x));
        float scoured = (1.-smoothstep(-.6,2.,q.y)) * smoothstep(4.5,7.,q.x);
        exposure *= 1.-.565*scoured;
        exposure=mix(exposure,.161-.044*west+.110*lip,wind);
        exposure *= 1.-.24*smoothstep(2.9,6.7,q.y)*(1.-smoothstep(1.8,5.8,q.x));
        // Constant shear across the left shelf keeps the height derivative
        // positive. Varying shear by height made a vertical streak there.
        float shear = .153 * max(0.,-4.-q.x) +
          .27 * max(0.,q.x-7.) * (1.-smoothstep(40.,64.,-q.y));
        // Sky access is a cosine-weighted horizon integral, sun access
        // samples the luminous sector. Keep the separate dynamic bounce.
        ${reliefOn?`
        float indirect=.66+.34*skyAccess.x;
        float reach=.27+.73*skyAccess.y;
        float directShare=clamp(.39+.55*raking,.12,.88);
        float fieldLight=mix(indirect,reach,directShare);
        vSlope.x*=fieldLight;
        exposure*=fieldLight;`:''}
        vSnow = vec4(exposure, wind, apron, shear);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vMacroUv;
      varying vec2 vValley;
      varying vec4 vSlope;
      varying float vCover;
      varying vec4 vSnow;
      varying vec2 vHighlight;
      varying vec4 vAir;
      uniform sampler2D uSurveySnow, uTerrainBaked, uRockNor, uSnow02Nor;
      uniform vec3 uIdleFocusWorld, uHoverWorld;
      uniform float uDaybreak, uWindVisibility, uTime;
      uniform float uLandscapeReveal, uSnowFrontLead;
      uniform float uHoverStrength, uIdleStrength, uPortalOpen;
      ${wind}
      ${gust}
      ${windLightGLSL}
      ${atmosphereGLSL}
      ${noise}
      void main(){
        ${front}
        vec3 p = vWorldPos;
        vec2 q = vValley;
        vec3 color = vec3(0.);
        float day = smoothstep(.0,.85,uDaybreak);
        // The first octave follows the valley contours. Combining depth
        // and elevation preserves area on both flat and steep slopes.
        // Rotate the second octave independently to break repeated ridges.
        if (vSlope.z < .9999) {
          vec2 uv = vec2(q.x + .095 * p.y, .68*p.y - .32*q.y - vSnow.w);
          vec2 ridge = texture2D(uRockNor, uv * vec2(.063,.158)).xy * 2. - 1.;
          vec2 fine = texture2D(uRockNor, mat2(.68,-.73,.73,.68) * uv * vec2(.22,.37)).xy * 2. - 1.;
          float east=smoothstep(-1.,12.,q.x);
          float iceSlope = dot(.68 * ridge + .32 * fine,vec2(.84,.57));
          float shale = 1.-smoothstep(.10,.71,vCover+.26*ridge.x+.21*fine.y);
          float face = max(.08,vSlope.x)*(1.+vSlope.y*iceSlope);
          face *= 1.02 - .142*shale - .035*east;
          ${sunbreak?`
          // A low backlit horizon over a scoured ridge. Terrain slope drives
          // the broad specular response; the snow pack breaks up the highlight.
          float sunTrack=pow(clamp(vHighlight.x+.13*iceSlope,0.,1.),14.);
          ${ridges?`
          // Spend the existing compaction lookup on metre-scale drifts.
          // The pair of slopes and the cavity are from one surface scan.
          vec3 snowBank=texture2D(uSurveySnow,uv*vec2(.029,.052)).rgb;
          float compact=snowBank.b;
          float leeBank=smoothstep(.08,.76,vCover);
          float leeLight=dot(snowBank.xy-.5,vec2(.76,.65));
          float riseLight=clamp(.74*leeLight+.38*(compact-.5),-.25,.25);
          float highCap=smoothstep(62.,92.,-q.y);
          face*=.82+.26*leeBank+riseLight*(1.-.64*highCap);
          iceSlope*=1.-.39*leeBank-.49*highCap;
          `:'float compact=texture2D(uSurveySnow,uv*vec2(.13,.23)).b;'}
          float ridgeSnow=clamp(.26+.72*vCover+.68*(compact-.5),0.,1.);
          face*=.79+.29*ridgeSnow+.16*iceSlope;
          face+=sunTrack*ridgeSnow*(.17+.40*east);
          `:''}
          color = mix(vec3(.36,.39,.45), vec3(.932,1.,1.205) * face, day);
        }
        if (vSlope.z > .0001) {
          vec2 grainUV = vec2(q.x, q.y - .48 * q.x) + p.y * vec2(-.38,.16);
          grainUV += vec2(.016*q.x*q.y, .026*q.x*q.x);
          // Band-limited, warped sastrugi. The blue channel carries elevation.
          vec2 sheetUV = vec2(q.x+.27*q.y, q.y-.67*q.x)+p.y*vec2(.12,.43);
          vec3 pack = texture2D(uSnow02Nor,sheetUV*vec2(.166,.112),.12).xyz-.5;
          vec2 driftgrain = pack.xy*.69;
          grainUV+=.012*driftgrain;
          vec2 ice = texture2D(uRockNor, mat2(.984,-.178,.178,.984)*grainUV * vec2(.63,1.12), -.38).xy * 2. - 1.;
          ${ledges?`
          // Reorient the middle octave in the wind frame. The cross-wind
          // coordinate includes height to continue up the face of a bank.
          vec2 runnel=vec2(dot(p.xz,windAlong),dot(p.xz,streamAcross)+.47*p.y);
          vec2 windRelief=texture2D(uRockNor,(runnel+.018*driftgrain)*vec2(.152,.241)).xy*2.-1.;
          `:'vec2 windRelief = texture2D(uRockNor, (vec2(q.x+.13*q.y,q.y-1.28*q.x+.18*p.y)+.023*driftgrain)*vec2(.23,.75), -.25).xy * 2. - 1.;'}
          // Reuse the AO sample budget for larger, weather-exposed planes.
          vec2 shelf = texture2D(uRockNor, (vec2(p.x+.27*p.z,p.z-.35*p.x+.58*p.y)+.012*driftgrain)*vec2(.16,.23)).xy*2.-1.;
          // Rock breaches the firn in grazed spots, sheltered pockets stay
          // smooth. Mix each material's own slope before evaluating light.
          float slope=dot(shelf,vec2(.62,.56));
          float retention=vCover+.105*slope+.105*windRelief.y+.31*pack.z+.115*ice.x;
          float rock=1.-smoothstep(-.10,.45,retention);
          // Compaction and drifting fill low-angle hollows, leaving
          // the raised rock faces and steep windward banks exposed.
          float blanket=smoothstep(.24,.63,retention-.16*abs(vSlope.w-.34));
          rock*=1.-blanket;
          float frost=smoothstep(-.22,.66,retention);
          float ao=clamp(.90+.50*shelf.y,.20,1.);
          vec3 baked=texture2D(uTerrainBaked,vMacroUv).rgb;
          vec2 bed=.85*ice+.53*windRelief+.47*shelf+.19*driftgrain;
          vec2 firn=(.28*windRelief+.30*shelf+.69*driftgrain+.28*ice)*(1.-.48*blanket);
          float crust=dot(mix(firn,bed,rock),vec2(.86,.51));
          float lobe=clamp(vSlope.w+.12*slope+.5*driftgrain.x,-.32,1.);
          float flux=(.63+1.29*lobe)*(.85+.20*ao)*(.84+.27*baked.r);
          float relief=max(.38,1.+1.17*crust+.40*pack.z);
          // Coarse glancing reflection from wind-packed ridges. Use a
          // perturbed slope for highlights instead of whitening the albedo.
          
          float sheen=pow(clamp(vHighlight.x+.11*crust,0.,1.),9.);
          float grazing=vHighlight.y;
          vec3 snow=mix(vec3(.52,.60,.88),vec3(.96,1.,1.18),frost)*(vSnow.x*flux*relief*(1.+.22*blanket));
          snow+=vec3(.71,.80,1.)*vSnow.x*sheen*(.41+1.55*frost)+vec3(.031,.035,.047)*grazing*frost;
          ${bank7?`
          // The snow slab stores co-registered slope and compaction. At the
          // scour line the same relief both exposes stone and catches light.
          vec3 till=texture2D(uSurveySnow,grainUV*vec2(.98,1.28)).rgb-.5;
          ${ledges?`
          vec3 bedrock=texture2D(uSurveySnow,(sheetUV+.048*shelf)*vec2(.302,.184)).rgb-.5;
          `:'vec3 bedrock=texture2D(uSurveySnow,sheetUV*vec2(.34,.55)).rgb-.5;'}
          float windward=1.-smoothstep(-.16,.58,vSlope.w);
          float scour=clamp(.65*windward+.45*rock+.28*vSnow.y,0.,1.);
          float uplift=.6*bedrock.z+.22*pack.z+.36*till.z;
          float powderCover=smoothstep(-.15,.22,.24-.46*scour+.68*uplift);
          ${ledges?`
          // Project the raking sun through the two sheetUV gradients in
          // valley coordinates. A glazed lip sits beside a dark return.
          float flank=dot(bedrock.xy,vec2(.62,-.78));
          float glint=.62*dot(vec2(.85,.52),till.xy)+.58*flank;
          `:'float glint=dot(vec2(.85,.52),.62*till.xy+.45*bedrock.xy);'}
          float stone=clamp(.56+1.31*glint+.39*bedrock.z+.42*till.z,.22,1.38);
          float drifted=clamp(1.04+.84*glint+.47*uplift,.63,1.43);
          snow*=mix(stone,drifted,powderCover);
          ${ledges?`
          // Wind scours the apron outside the sheltered periphery. Exposed
          // rock fragments take a thin snow cap on their lit side only.
          float broken=vSnow.z*day*(.68+.32*scour);
          float ridgeTilt=flank+.26*windRelief.x;
          float hollow=smoothstep(.035,.29,-bedrock.z-.42*ridgeTilt);
          float iceLip=smoothstep(.061,.32,ridgeTilt+.17*bedrock.z);
          snow*=1.-broken*(.46*hollow+.085);
          snow+=vec3(.84,.92,1.09)*broken*iceLip*(.046+.52*vSnow.x);
          `:''}
          ${sunbreak?`
          float eastIce=clamp(.5+.53*glint+.49*uplift,0.,1.);
          // Variable specular width of snow plates over a dark wet substrate.
          snow*=mix(.71,.90,powderCover);
          snow+=vec3(.56,.64,.81)*pow(clamp(vHighlight.x+.193*glint,0.,1.),18.)*
                eastIce*(.48+.52*powderCover)*(.19+.81*day);
          `:''}
          `:''}
          float rise = smoothstep(.0,.22,uLandscapeReveal);
          snow *= .78 + .22*rise;
          if (radialDist < 12.) {
            vec2 local = p.xz - vec2(-.196,.285);
            float depth = dot(local,vec2(.444478,.895790));
            float side = dot(local,vec2(.895790,-.444478)) - .176;
            float centerline = .11 + .12*(depth - 3.33);
            vec2 pier = abs(vec2(depth - 3.33, abs(side - centerline) - .89)) - vec2(.85,.338);
            float gap = max(0., min(length(local) - 2.68, length(max(vec2(0.),pier))));
            float seal = 1. - exp(-9.5*gap);
            float shade = 1. - smoothstep(.21,1.44,gap);
            float contact = mix(.33,.98,seal) * (1.-.59*shade) * (.79+.21*baked.g);
            snow *= mix(1.,contact,1.-smoothstep(1.6,2.1,gap));
            vec2 bank = (vec2(depth,side)-vec2(3.22,2.47))/vec2(1.23,2.);
            float spill = exp(-dot(bank,bank)) * smoothstep(.99,1.72,side) * (1.-smoothstep(3.93,5.14,depth));
            float scatter = (.79+.27*ao) * (.86+.37*lobe) * max(.51,1.+.70*crust);
            float hover = uHoverStrength*.53*exp(-length(uHoverWorld-p)*.44)
                        + uIdleStrength*.76*exp(-length(uIdleFocusWorld-p)*.34);
            float cover = smoothstep(2.,3.,depth) * (1.-smoothstep(4.2,5.5,depth)) * (1.-smoothstep(.5,1.6,abs(side)));
            float light = ((.67+.30*uPortalOpen) * spill * day + hover * (1.-.67*cover) * (1. - .56*smoothstep(4.,7.,q.y)))
                        * (1.-smoothstep(8.,12.,radialDist));
            snow += vec3(.89,.98,1.13) * light * scatter * (.18+.82*seal);
            float opening = smoothstep(.001,.016,uLandscapeReveal) * (1.-smoothstep(.085,.41,uLandscapeReveal));
            float back = smoothstep(.12,3.35,local.x-local.y*.48) * (1.-smoothstep(3.45,7.,length(local)));
            snow += vec3(.76,.89,1.16) * opening * (.094+1.42*back) * scatter * (.42+.58*seal)
               * (1.-smoothstep(6.,11.9,radialDist));
          }
          if(uWindVisibility > .001) snow=windlitSnow(snow,p,crust,vSlope.w,day);
          color = mix(color, snow, vSlope.z);
        }
        color=mix(color,vAir.rgb*.99,vAir.w*day);
        // Spindrift collects low in the valley. Reuse the same advected wind
        // as the airborne snow but let far plumes travel with the valley.
        if(vSlope.z<.99 && uWindVisibility>.001){
          float reach=(1.-vSlope.z)*(1.-smoothstep(1.,9.,p.y));
          float veil=gustDensity(vec2(q.x*.33,q.y*.24+1.3*p.y),windTravel(uTime)*.52);
          color=mix(color,vAir.rgb*1.23,reach*veil*veil*.56*day*uWindVisibility);
        }
        color += vec3(1.01,1.14,1.28) * (frostSheet*.66 + frontEdge*.74);
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
