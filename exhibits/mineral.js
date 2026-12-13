import * as T from 'three';

// Outward cutting planes, dot(N, p) <= d. Shoulder, tip and base follow
// the two instruments in their own frames, including the bank of the wings.
const plates=[
  [
    // Outer rim, in order from the beak, up and around.
    [1,-.012,-.07,1.28], [.73,.62,.22,1.62], [-.08,1,-.085,2.02],
    [-.56,1,.13,2.34], [-1,.24,.17,1.68], [-1,-.09,-.19,1.51],
    [-.79,-.68,.04,1.63], [-.23,-1,.18,2.09], [.61,-1,-.12,2.23],
    [1,-.38,.14,1.48],
    // Two principal sheets meeting above the bird. Cut in from four corners.
    [-.09,.055,1,.985], [.12,-.13,1,1.145],
    [.85,.68,1,1.98], [-.92,.18,1,1.92], [-.64,-.54,1,1.56],
    [.41,-.62,1,1.63], [.24,.68,1,1.95],
    [.03,.09,-1,.92], [.71,-.36,-1,1.73], [-.79,-.25,-1,1.71],
    [-.38,.43,-1,1.38], [.49,.64,-1,1.56]
  ],
  [
    // A long bifurcated column with two offset risers.
    [1,-.036,.051,1.37], [.44,.98,-.16,2.44], [-.32,1,.082,1.995],
    [-.65,.72,.035,1.70], [-1,.025,-.096,1.37], [-.48,-.68,.04,1.89],
    [.12,-1,-.078,2.04], [.67,-.81,-.12,2.15],
    // A cleft to one side leaves a broad window for the dial.
    [-.64,.048,1,1.34], [.12,-.051,1,1.065], [.84,.042,1,1.71],
    [-.91,-.08,1,1.75], [.02,.48,1,1.825], [-.18,-.52,1,1.786],
    [.086,-.05,-1,1.055], [-.82,.04,-1,1.7], [.73,-.085,-1,1.77],
    [-.12,.74,-1,2.006], [.02,-.64,-1,2.014]
  ]
];

function boundary(cuts) {
  const planes=cuts.map(([x,y,z,d])=>({n:new T.Vector3(x,y,z),d,ring:[]}));
  const verts=[],faces=[];
  const ab=new T.Vector3(),bc=new T.Vector3(),ca=new T.Vector3();
  // Intersections shared by three facets are a single vertex. These cuts
  // are in general position. A closed indexed mesh is required for picking.
  for(let i=0;i<planes.length-2;i++)for(let j=i+1;j<planes.length-1;j++){
    const a=planes[i], b=planes[j];
    ab.crossVectors(a.n,b.n);
    for(let k=j+1;k<planes.length;k++){
      const c=planes[k], det=ab.dot(c.n);
      if(Math.abs(det)<1e-8)continue;
      const point=bc.crossVectors(b.n,c.n).multiplyScalar(a.d)
        .addScaledVector(ca.crossVectors(c.n,a.n),b.d).addScaledVector(ab,c.d).divideScalar(det);
      if(planes.some(p=>p.n.dot(point)>p.d+1e-7))continue;
      const id=verts.push(point.clone())-1;
      a.ring.push(id); b.ring.push(id); c.ring.push(id);
    }
  }
  for(const {ring,n} of planes){
    if(ring.length<3)continue;
    const center=new T.Vector3();
    for(const i of ring)center.add(verts[i]);
    center.divideScalar(ring.length);
    const u=verts[ring[0]].clone().sub(center).normalize();
    const v=n.clone().normalize().cross(u);
    const angle=i=>{
      const d=verts[i].clone().sub(center);
      return Math.atan2(d.dot(v),d.dot(u));
    };
    ring.sort((a,b)=>angle(a)-angle(b));
    const at=verts.push(center)-1;
    for(let j=0;j<ring.length;j++)faces.push([at,ring[j],ring[(j+1)%ring.length]]);
  }
  return {verts,faces};
}

const sq=x=>x*x;
const smooth=T.MathUtils.smoothstep;
function damage({x,y,z},column){
  if(column){
    const cap=smooth(y-.21*x,1.38,1.99);
    const toe=smooth(-y+.24*x,1.34,2.02);
    const cleft=(1-smooth(Math.abs(x+.59-.08*y),.04,.29))*smooth(y,.65,1.8);
    return Math.max(cap,toe,cleft,.48*smooth(-x+.06*z,1.15,1.4)*smooth(y,-.87,.58));
  }
  // Two heavy breaks, a shear nick behind the beak and a smaller chip
  // in the left foot. Large areas between the breaks remain optically flat.
  const shoulder=sq((x+1.15)/.68)+sq((y-1.08)/1.14)+sq((z-.24)/1.40);
  const toe=sq((x-.51)/.81)+sq((y+1.99)/.61)+sq((z+.06)/1.47);
  const notch=sq((x-1.32)/.42)+sq((y+.27)/.51)+sq((z-.03)/1.10);
  const heel=sq((x+.86)/.85)+sq((y+1.51)/.39)+sq((z+.21)/1.14);
  return 1-smooth(Math.min(shoulder,toe,notch,heel),.06,1.28);
}

// Longest-edge bisection with one decision per undirected edge. Most of
// the triangle budget goes to the damaged regions. Do not split broad
// panes into long strips from the silhouette to the centre.
function tessellate({verts,faces},column,rand){
  const splits=new Map(),indices=[];
  const length=(a,b)=>verts[a].distanceToSquared(verts[b]);
  const middle=new T.Vector3();
  function split(a,b,size){
    if(size<.009)return -1;
    const key=Math.min(a,b)*65536+Math.max(a,b);
    let id=splits.get(key);
    if(id===undefined){
      middle.lerpVectors(verts[a],verts[b],.5);
      const w=damage(middle,column)*(.6+.4*smooth(middle.z,-.91,-.27));
      const limit=.4/(1+(column?1.99:3.10)*w);
      id=size>limit*limit
        ?verts.push(verts[a].clone().lerp(verts[b],.454+.092*rand()))-1:-1;
      splits.set(key,id);
    }
    return id;
  }
  function cut(a,b,c){
    const ab=length(a,b),bc=length(b,c),ca=length(c,a);
    const x=split(a,b,ab),y=split(b,c,bc),z=split(c,a,ca);
    if(x>=0&&(ab>=bc||y<0)&&(ab>=ca||z<0)){
      cut(a,x,c); cut(x,b,c);
    }else if(y>=0&&(bc>=ca||z<0)){
      cut(b,y,a); cut(y,c,a);
    }else if(z>=0){
      cut(c,z,b); cut(z,a,b);
    }else indices.push(a,b,c);
  }
  for(const f of faces)cut(...f);
  return indices;
}

export function mineralShell(index,rand){
  const shell=boundary(plates[index]);
  const tri=tessellate(shell,index,rand);
  const pos=[],wear=[],colors=[];
  for(const p of shell.verts){
    const {x,y,z}=p, w=damage(p,index);
    const grain=rand()-.5;
    let delta=0;
    if(index){
      const seam=x+.48-.056*y-.245*z;
      const column=1-smooth(Math.abs(seam),.035,.39);
      const slit=1-smooth(Math.abs(x-.3-.18*z),.042,.42);
      const flutes=.038*Math.cos((x+.25*z)*22+y*.4)+.066*Math.sin((x-.44*z)*14);
      delta=-(.433*column*smooth(y,1.04,1.94)+.30*slit*smooth(-y,1.42,1.93))
        +w*(flutes+.113*grain+.041);
    }else{
      const bite=smooth(-x,.80,1.4)*(1-smooth(Math.abs(y-.87+.42*z),.04,.38));
      const heel=smooth(-y,1.39,2.18)*(1-smooth(Math.abs(x+.05-.31*z),.02,.39));
      const ripple=.079*Math.cos(14*x+6.5*y+7*z)+.057*Math.sin(13*y+5*z-3.2*x);
      const scar=smooth(x,.87,1.26)*(1-smooth(Math.abs(y+.25+.28*z),.035,.27));
      delta=-.263*bite-.285*heel-.144*scar+w*(.045+ripple+.127*grain+.042*Math.sin(7.6*y+9.3*z-3.5*x));
    }
    // Every offset is radial. No change of angular ordering or cracks
    // between the cut planes. Keep some inclusions below the polished face.
    const low=Math.sin(4.4*x+1.2*y-2.1*z)*Math.sin(4.8*z-1.65*y);
    p.multiplyScalar(1+(delta+.012*low)/p.length());
    pos.push(p.x,p.y,p.z);
    wear.push(w,index);
    const density=.038+.032*x+.016*y+.014*low+.014*grain+.067*w;
    const b=T.MathUtils.clamp(density,.008,.22);
    colors.push(.67*b,.86*b,b*1.25+.018);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('iceWear',new T.Float32BufferAttribute(wear,2));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(tri);
  g.computeVertexNormals();
  return g;
}

// A periodic cellular field supplies the small cleavage facets. Red and
// green store independent grain, blue the cell value, alpha the distance
// between the nearest pair of growth fronts. Shared by both materials.
function inclusions(rand){
  const size=128, cells=9;
  const seeds=Array.from({length:cells*cells},()=>[.18+.64*rand(),.18+.64*rand(),rand()]);
  const pixels=new Uint8Array(size*size*4);
  for(let j=0,k=0;j<size;j++)for(let i=0;i<size;i++){
    const x=i*cells/size,y=j*cells/size;
    let first=Infinity,second=Infinity,tint;
    for(let b=Math.floor(y)-1;b<=Math.floor(y)+1;b++)for(let a=Math.floor(x)-1;a<=Math.floor(x)+1;a++){
      const s=seeds[((b+cells)%cells)*cells+(a+cells)%cells];
      const d=sq(x-a-s[0])+sq(y-b-s[1]);
      if(d<first){second=first;first=d;tint=s[2];}
      else if(d<second)second=d;
    }
    pixels[k++]=rand()*256;
    pixels[k++]=rand()*256;
    pixels[k++]=tint*256;
    pixels[k++]=Math.min(255,490*(Math.sqrt(second)-Math.sqrt(first)));
  }
  const grain=new T.DataTexture(pixels,size,size);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  grain.minFilter=T.LinearMipmapLinearFilter;
  grain.magFilter=T.LinearFilter;
  grain.generateMipmaps=true;
  grain.needsUpdate=true;
  return grain;
}

// Refract the view ray into the solid, then intersect the outward
// half-spaces used to cut this particular specimen. Trace the coarse
// support planes at vertices only. The micro-chips are not a second
// convex shell. A small offset prevents a chipped edge self-intersection.
const trace=/* glsl */`
  #include <project_vertex>
  vec3 objectEye=normalize((-mvPosition.xyz)*mat3(modelViewMatrix));
  vec3 insideRay=refract(-objectEye,normalize(objectNormal),1./1.313);
  float chord=5.,nextChord=5.;
  vec3 rearCut=vec3(0.,0.,-1.),nextCut=rearCut;
  for(int j=0;j<22;j++){
    vec4 plane=icePlanes[j];
    float toward=dot(plane.xyz,insideRay);
    float gap=max(.005,plane.w-dot(plane.xyz,position)+.007+.051*iceWear.x);
    if(toward*nextChord>gap){
      float reach=gap/toward;
      if(reach<chord){
        nextChord=chord;
        nextCut=rearCut;
        chord=reach;
        rearCut=plane.xyz;
      }else{
        nextChord=reach;
        nextCut=plane.xyz;
      }
    }
  }
  // Blend the two closest rear normals as the ray crosses their join.
  float joinWeight=.5*(1.-smoothstep(.0,.21,nextChord-chord));
  rearCut=normalize(mix(rearCut,nextCut,joinWeight));
  float cosine=max(0.,dot(insideRay,rearCut));
  float returnGain=1.-smoothstep(.51,.79,cosine);
  vec3 bounced=mat3(modelViewMatrix)*reflect(insideRay,rearCut);
  float rearSky=dot(bounced,normalize(vec3(.69,.36,.63)));
  vIcePath=vec3(chord,returnGain,rearSky);
`;

// The large facets share a narrow, rounded join. Broken areas scatter
// more strongly but retain part of the original cleavage normal.
const surface=/* glsl */`
  #include <normal_fragment_maps>
  mat3 iceFrame=mat3(viewMatrix)*mat3(modelMatrix);
  vec3 iceFace=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
  vec3 eyeLocal=normalize(vViewPosition)*iceFrame;
  float pillar=vWear.y;
  vec3 q=vCrystal;
  float turn=1.-saturate(dot(iceFace,normal));
  float weld=mix(.34,.94,smoothstep(.001,.029,turn))*(1.-.41*vWear.x);
  vec3 baseIceNormal=normalize(mix(iceFace,normal,weld));
  vec3 iceAxis=normalize(baseIceNormal*iceFrame);

  // Project a clear window towards the head and the central pivot.
  // A second sheet lies in front of those points, so the veil shifts
  // relative to the instrument when an observer moves sideways.
  vec2 oblique=eyeLocal.xy/max(.43,eyeLocal.z);
  vec2 windowPoint=q.xy-oblique*(q.z-.2);
  float viewMask=mix(
    1.-smoothstep(.12,.51,length((windowPoint-vec2(.56,.22))*vec2(.85,1.53))),
    1.-smoothstep(.36,1.03,length(windowPoint+vec2(0.,.06))),pillar
  )*smoothstep(.14,.65,q.z);
  vec2 sheetAt=q.xy-oblique*.29;
  vec4 tide=texture2D(polarGrain,sheetAt*vec2(.048,.064));
  vec2 bands=vec2(dot(sheetAt,vec2(.72,.69)),dot(sheetAt,vec2(.81,-.59)));
  float cloud=mix(
    smoothstep(-.17,.63,-bands.x+.18+.44*(tide.b-.47)),
    smoothstep(-.14,.83,abs(sheetAt.x+.13)-.20+.24*(tide.r-.5)),pillar);
  float slope=abs(bands.y+.36+.26*(tide.r-.5)+.085*(tide.g-.5));
  float stratum=(1.-smoothstep(.03,.55,slope))*(1.-.75*pillar);
  float milk=(.21+.47*cloud+.34*stratum)*(.69+.39*tide.b)*(1.-.91*viewMask);
  float wall=smoothstep(.14,.75,abs(iceAxis.x)+.78*abs(iceAxis.y));

  // One continuous oblique projection across the front and side walls.
  vec2 slab=q.xy+q.z*vec2(.42,-.26);
  vec4 deposits=texture2D(polarGrain,slab*.143);
  vec2 grainUV=slab+.026*(deposits.rg-.5)+.045*(tide.rg-.5);
  vec4 grit=texture2D(polarGrain,grainUV*.59);
  vec4 chips=texture2D(polarGrain,grainUV*1.51);
  vec2 fibres=slab+vec2(.011*tide.r+.006*deposits.g,.024*tide.g);
  vec4 needles=texture2D(polarGrain,fibres*vec2(1.12,.092));
  float broken=smoothstep(.035,.92,vWear.x+.31*(deposits.b-.5)+.17*(grit.b-.5));
  float rind=smoothstep(.08,.83,wall+.44*vWear.x+.55*(deposits.r-.5));
  float frost=smoothstep(.30,.82,.64*deposits.b+.46*grit.b+.32*(chips.g-.49));
  float grainLoad=(.17+.57*rind+.53*broken+.83*milk)*(.45+.61*frost)*(1.-.78*viewMask);
  float fibrous=pillar*(.13+.72*smoothstep(.14,.52,abs(iceAxis.x)))*(1.-.80*viewMask);
  vec2 scaleNoise=(grit.rg-.5)*.15+(chips.rg-.5)*.20;
  vec2 ridge=vec2(needles.r-.5,(needles.g-.5)*.21);
  vec2 micro=grainLoad*scaleNoise+ridge*(fibrous*.32)+.105*broken*(grit.ba-.45);
  micro+=milk*(.16*(tide.rg-.5)+.09*(deposits.rg-.5));
  normal=normalize(baseIceNormal+iceFrame*vec3(micro,0.));
  roughnessFactor+=.024+.079*grainLoad+.057*broken+.032*fibrous;
`;

// Two optical paths sample Three's existing opaque scene buffer. The
// secondary lobe uses a wider mip to approximate scattering in the ice.
// Short paths at grazing incidence keep colour near the silhouette.
const throughIce=/* glsl */`
  material.transmission=transmission;
  material.transmissionAlpha=1.;
  vec3 iceView=normalize(vViewPosition);
  vec3 clearNormal=normalize(mix(normal,iceFrame[2],.73*viewMask));
  float incidence=saturate(dot(clearNormal,iceView));
  float chordDepth=clamp(vIcePath.x,.04,3.10);
  float taper=1.-smoothstep(.10,1.26,chordDepth);
  // The small broken crystals can be concave. Reduce the influence
  // of the convex hull there instead of treating it as exact depth.
  float fracture=smoothstep(.27,.93,vWear.x);
  float trapped=saturate(vIcePath.y)*(1.-.55*fracture);
  float spread=mix(clamp(.15+.445*chordDepth,.25,1.31),.72,.64*fracture);
  float pathLength=thickness*spread*(1.+.20*milk)*(1.-.72*smoothstep(.10,.69,1.-incidence));
  vec3 rayIce=refract(-iceView,clearNormal,1./material.ior);
  vec4 enterClip=projectionMatrix*vec4(-vViewPosition,1.);
  vec4 exitClip=projectionMatrix*vec4(-vViewPosition+rayIce*pathLength,1.);
  vec2 enterUV=.5+.5*enterClip.xy/enterClip.w;
  vec2 exitUV=.5+.5*exitClip.xy/exitClip.w;
  vec2 prism=(exitUV-enterUV)*material.dispersion*(.078+.14*rind+.09*milk+.096*trapped);
  float blur=max(.0,log2(transmissionSamplerSize.x)*.66*(
    roughnessFactor+.04*rind+.19*broken-.086+.017*frost+.074*milk-.024*viewMask));
  vec3 crystalColor=vec3(
    textureLod(transmissionSamplerMap,exitUV-prism,blur).r,
    textureLod(transmissionSamplerMap,exitUV,blur).g,
    textureLod(transmissionSamplerMap,exitUV+prism,blur).b);
  vec3 depthColor=textureLod(transmissionSamplerMap,mix(enterUV,exitUV,.57),2.4+.76*blur).rgb;
  crystalColor=mix(crystalColor,depthColor,.037+.46*milk+.21*broken+.08*wall);
  float travel=pathLength+.34*chordDepth*(1.-.70*viewMask);
  vec3 absorption=volumeAttenuation(travel,attenuationColor,attenuationDistance);
  vec3 reflected=EnvironmentBRDF(clearNormal,iceView,material.specularColorBlended,material.specularF90,material.roughness);
  crystalColor*=material.diffuseContribution*absorption*(1.-reflected);

  // Narrow stress lines lie behind the glossy surface.
  vec3 inclusion=q+(rayIce*iceFrame)*(.28+.102*deposits.b);
  vec2 faults=mix(vec2(dot(inclusion.xy,vec2(.73,.68))+.87,dot(inclusion.xy,vec2(.76,-.65))-1.23),
                  vec2(inclusion.x+.55-.087*inclusion.y,inclusion.x-.91+.029*inclusion.y),pillar);
  vec4 internal=texture2D(polarGrain,inclusion.xy*.47);
  vec2 seams=abs(faults+(.039*internal.rg+.084*internal.ba)-.06);
  float planeDist=min(seams.x,seams.y);
  float lip=(1.-smoothstep(.002,.014,planeDist))*(.21+.78*internal.b);
  float flaw=(1.-smoothstep(.02,.21,grit.a))*max(broken,.28*rind)*(.35+.65*frost);
  float filament=fibrous*(.39*needles.r+.38*needles.b+.23*grit.g);
  float depthShade=smoothstep(-.84,.73,windowPoint.x+.28*windowPoint.y+.19*(tide.r-.5));
  float shellHaze=.24*broken+.18*wall+.10*grainLoad+.125*trapped;
  crystalColor*=(1.-shellHaze)*mix(.49+.41*depthShade,1.,viewMask);
  float hazeAmount=min(.56,milk*(.48+.13*frost)+.046*wall)*(1.-.44*taper);
  vec3 inScatter=mix(vec3(.023,.038,.075),vec3(.146,.209,.326),.77*depthShade+.20*frost);
  crystalColor=mix(crystalColor,inScatter,hazeAmount);
  totalDiffuse=mix(totalDiffuse,crystalColor,transmission);

  // Roll off the broad highlight and break up the moving caustic with
  // two differently oriented scales of grain. Allow a few sharp glints.
  float peak=max(totalSpecular.r,max(totalSpecular.g,totalSpecular.b));
  totalSpecular*=.88/(1.+peak*mix(2.38,.67,broken));
  vec3 echo=reflect(-iceView,normal);
  float sky=smoothstep(-.21,.36,echo.y+.37*echo.x);
  float slopeLight=dot(echo,normalize(vec3(-.73,.14,.67)));
  float softSlit=smoothstep(.76,.96,slopeLight);
  float slit=smoothstep(.935,.998,slopeLight);
  // The long left bevel has three shallow tool strokes with different
  // rake angles. Only its reflected skylight sees the fine relief.
  // Keep the broad transmission normal and the broken end caps intact.
  float bevel=pillar*smoothstep(.21,.49,-iceAxis.x)*smoothstep(.31,.72,iceAxis.z)
              *(1.-smoothstep(.08,.54,vWear.x));
  float crest=slit;
  if(bevel>0.){
    float upper=smoothstep(.16,.38,q.y+.27*q.x+.055*(deposits.b-.5));
    float lower=1.-smoothstep(-.48,-.26,q.y-.14*q.x+.063*(deposits.b-.5));
    vec2 rake=vec2(.075,-.048)+vec2(-.105,.079)*upper+vec2(-.144,-.037)*lower;
    vec3 bevelNormal=normalize(normal+iceFrame*vec3(rake,0.));
    vec3 skyRay=reflect(-iceView,bevelNormal);
    // A narrow, upright strip of light. The transverse falloff keeps
    // the vertical fibres distinct as the three facets turn past it.
    float across=dot(skyRay,normalize(vec3(.67,0.,.73)));
    float alignment=dot(skyRay,normalize(vec3(-.73,.14,.67)))-.85*across*across;
    crest=mix(slit,smoothstep(.973,.999,alignment),bevel);
    softSlit=mix(softSlit,smoothstep(.78,.994,alignment)*.64,bevel);
  }
  float sun=smoothstep(.83,.98,dot(echo,normalize(vec3(.93,.4,.35))));
  float pin=smoothstep(.41,.89,.45*needles.r+.35*deposits.g+.37*chips.g);
  float flash=softSlit*(.008+.033*wall+.092*filament)+sun*(.012+.089*rind+.12*broken);
  flash+=crest*crest*(.014+.11*wall+.31*broken+filament*(.48+2.36*pin));
  float fleck=smoothstep(.68,.93,chips.g+.18*grit.r)*(.038*grainLoad+.204*broken);
  float glow=.003+.009*sky+.019*grainLoad+.038*filament+.028*broken+.013*wall;
  glow+=.033*flaw+.067*lip+.049*sqrt(max(0.,lip))*rind+fleck;
  glow*=1.-.73*viewMask;
  // The thin outer lip catches sky. Deeper planes briefly return a
  // coloured band as the rear reflection crosses the bright horizon.
  float grazingRim=1.-smoothstep(.06,.41,chordDepth);
  float horizonBand=1.-smoothstep(.02,.22,abs(vIcePath.z-.70));
  float glint=smoothstep(.64,.95,.64*chips.g+.31*grit.r+.19*needles.g);
  float cutLight=horizonBand*(.17+.83*trapped)*(.12+.52*wall+.31*broken);
  float sparks=(.34*taper+.77*broken+.66*filament)*glint*glint;
  float spot=smoothstep(.77,.97,vIcePath.z+.15*(deposits.r-.5));
  vec3 returnTint=mix(vec3(.48,.72,1.),vec3(1.,.77,.59),smoothstep(.58,.76,vIcePath.z));
  vec3 polar=vec3(.67,.80,1.);
  totalSpecular+=(returnTint*cutLight*(.071+.19*pin)+
      polar*(grazingRim*(.026+.13*sky)+sparks*(.38+.96*spot+1.15*slit)))*(1.-.89*viewMask);
  totalSpecular+=polar*glow+vec3(.90,.94,1.)*flash*(1.-.92*viewMask);
`;

function program(index,grain){
  const cuts=plates[index].map(([x,y,z,d])=>new T.Vector4(x,y,z,d).divideScalar(Math.hypot(x,y,z)));
  // Uniform array length is shared across the two instances of this
  // program. The extra planes are always parallel to the trace.
  while(cuts.length<22)cuts.push(new T.Vector4(0,0,0,8));
  return shader=>{
    shader.uniforms.polarGrain={value:grain};
    shader.uniforms.icePlanes={value:cuts};
    const vary='varying vec2 vWear; varying vec3 vCrystal; varying vec3 vIcePath;\n';
    shader.vertexShader=vary+'attribute vec2 iceWear; uniform vec4 icePlanes[22];\n'+
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vCrystal=position; vWear=iceWear;')
        .replace('#include <project_vertex>',trace);
    shader.fragmentShader=vary+'uniform sampler2D polarGrain;\n'+
      shader.fragmentShader.replace('#include <normal_fragment_maps>',surface)
        .replace('#include <transmission_fragment>',throughIce);
  };
}

export function mineralLens(rand){
  const grain=inclusions(rand);
  const lens=new T.MeshPhysicalMaterial({
    color:0xf5f9ff,roughness:.065,ior:1.313,transmission:.988,
    thickness:.815,attenuationColor:new T.Color('#afceeb'),attenuationDistance:3.75,
    dispersion:.67
  });
  if(new URLSearchParams(globalThis.location?.search).get('optics')==='stock') return {lens,grain};
  lens.onBeforeCompile=program(1,grain);
  return {lens,grain,thinProgram:program(0,grain)};
}
