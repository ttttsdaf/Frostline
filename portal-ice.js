// One material shared by the arcs, one scalar field shared by the three films.
// All coordinates are in the solid or on its rotating aperture.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter } from 'three';
import { frostMap } from './portal-field.js';

export function buildFrostField(){
  const n=128, bytes=atob(frostMap);
  const pixels=new Uint8Array(n*n*4);
  for(let k=0;k<pixels.length;k++)pixels[k]=bytes.charCodeAt(k);
  const tex=new DataTexture(pixels,n,n);
  tex.name='Arch frost displacement and density';
  tex.generateMipmaps=true;
  tex.minFilter=LinearMipmapLinearFilter;
  tex.magFilter=LinearFilter;
  tex.needsUpdate=true;
  return tex;
}

export function makeArcIce(stone){
  const arc=stone.clone();
  arc.normalScale.set(.27,.27);
  arc.roughness=.43;
  arc.metalness=.07;
  arc.onBeforeCompile=shader=>{
    stone.onBeforeCompile(shader);
    // Radial and tangential components distinguish the inside, outside
    // and two ends even while a stone is tumbling around a local axis.
    const frame='varying vec3 cutFrame;\nvarying float skyEdge;\n';
    shader.vertexShader=frame+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec2 shaft=normalize(position.xy+vec2(0.,3.15));
      skyEdge=dot(mat3(modelMatrix)*vec3(shaft,0.),vec3(.70,.714,0.));
      cutFrame=vec3(dot(normal.xy,shaft),dot(normal.xy,vec2(shaft.y,-shaft.x)),normal.z);`);
    shader.fragmentShader=frame+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 cut=normalize(cutFrame);
      float wall=max(-cut.x,0.);
      float endCap=abs(cut.y);
      float faceZ=abs(cut.z);
      float thickness=clamp(length(localIce.xy+vec2(0.,3.15))-2.705,0.,.89);
      float seam=exp(-41.*min(vNormalMapUv.x,1.-vNormalMapUv.x))*faceZ;
      float edgeDist=abs(thickness-.798);
      float edgeLine=exp(-95.*edgeDist);
      float lip=exp(-70.*abs(thickness-.122));
      float scratch=exp(-99.*abs(thickness-.739));
      float angle=1.-abs(dot(nonPerturbedNormal,normalize(vViewPosition)));
      float salt=clamp(.55+4.2*grit+1.6*cuts+1.05*frost,0.,1.);
      float relief=clamp(.92+1.5*cuts+1.25*frost+.54*grit,.46,1.5);
      float sun=dot(nonPerturbedNormal,normalize(vec3(.76,.66,-.16)));
      float sky=smoothstep(-.58,.68,sun);
      // The milled interior and end facets carry broad sky reflections.
      // A separate grazing ridge leaves the long outside wall in shadow.
      float polish=wall*(.16+.64*sky)+endCap*(.048+.36*sky);
      float bevel=4.*faceZ*(1.-faceZ);
      float glint=.34*edgeLine+.082*lip+.16*bevel*(.48+sky)+.067*seam;
      outgoingLight*=vec3(.92,.86,.86)*(.31+.28*sky+.10*salt)
          *(.99-.39*scratch-.32*exp(-28.*edgeDist)-.23*lip);
      outgoingLight+=vec3(.81,.88,1.02)*(polish*(.85+.15*relief)
        +glint*(.39+.40*salt)+.049*angle*angle);
      float skylight=smoothstep(-.62,1.,skyEdge);
      float snowbank=.012+.063*skylight+.078*sky*sky;
      outgoingLight+=vec3(.91,.94,1.09)*snowbank*relief*(.27+.73*faceZ);
      // Two path lengths retain a narrow emitting cut and the wider
      // blue scatter beneath it. Both follow the existing circuit power.
      float shine=exp(-13.7*thickness);
      float spread=exp(-4.43*thickness);
      float scatter=(.88*shine+.20*spread+.078*seam)*(.63+.37*relief);
      outgoingLight+=beam*vec3(.51,.83,1.52)*scatter;
      #include <opaque_fragment>`);
  };
  return arc;
}

export function lightArcVeil(node,texture,linear){
  const mat=node.material;
  mat.uniforms.frostField={value:texture};
  mat.fragmentShader=`
    varying vec2 p;
    uniform float gain,radius,t;
    uniform sampler2D frostField;
    vec2 splinter(vec2 p){
      vec3 r=fract(p.xyx*vec3(.137,.109,.163));
      r+=dot(r,r.yzx+24.91);
      return fract((r.xx+r.yz)*r.zy)-.5;
    }
    // The three edge distances share their intersection at a lattice
    // vertex. Filter with the projected width of each family of lines.
    float strands(vec2 uv){
      // Piecewise linear displacements keep shared vertices connected,
      // while making individual crystals unequal in size and direction.
      vec2 i=floor(uv),f=fract(uv);
      vec2 middle=f.x>f.y?vec2(1.,0.):vec2(0.,1.);
      uv+=.59*(splinter(i)*(1.-max(f.x,f.y))
          +splinter(i+middle)*abs(f.x-f.y)+splinter(i+1.)*min(f.x,f.y));
      vec3 c=vec3(uv,uv.x-uv.y);
      vec3 d=abs(fract(c+.5)-.5);
      vec3 aa=clamp(.51*fwidth(c),vec3(.012),vec3(.19));
      vec3 thin=1.-smoothstep(vec3(.0),aa+.024,d);
      float knot=1.-smoothstep(.0,.09+.25*aa.x,length(d.xy));
      return .57*max(max(thin.x,thin.y),thin.z)+.84*knot;
    }
    void main(){
      float d=length(p)-radius;
      vec2 dir=normalize(p);
      vec2 drift=vec2(cos(.39*t),sin(.32*t));
      vec4 fog=texture2D(frostField,.5+.111*p+.029*drift);
      // Sample a second time along rays to preserve forward-scattering
      // streaks across the air/stone boundary while the cloud blows past.
      vec4 spokes=texture2D(frostField,.5+dir*(.356+.027*d)+.054*drift);
      vec4 det=texture2D(frostField,.5+.106*mat2(.84,-.54,.54,.84)*p-.051*drift);
      float crest=smoothstep(.51,.85,.56*spokes.g+.44*spokes.a);
      float lobe=.22+1.25*spokes.b+.27*spokes.r;
      float lace=.48*fog.b+.27*fog.a+.25*det.g;
      vec2 q=p*5.76+vec2(.086*t,-.12*t);
      q+=.78*(fog.rg-.5)+.47*(det.rg-.5)+.12*(det.a-.5);
      float web=strands(vec2(q.x+.5*q.y,q.y*.87));
      float fracture=smoothstep(.33,.53,lace+.32*(det.a-.5)+.15*d);
      float fringe=smoothstep(-.87,-.11,d+.98*(lace-.5))
         *(1.-smoothstep(-.105,.112,d))*(.048+.952*fracture);
      float filaments=fringe*(.022+.76*web)*(.21+1.52*spokes.r)*(.43+1.04*det.a);
      // Most of the glow is suspended inside the opening. Keep the
      // exposed face of the ring considerably darker than its inner wall.
      float air=max(-d,0.),ice=max(d,0.);
      float mist=exp(-3.27*air-5.34*ice)*(.36*lobe+.36*crest);
      float rays=exp(-4.31*air-3.64*ice)*(.014+.54*crest)*(.34+1.24*fog.a);
      float core=exp(-23.*abs(d+.036))*(.52+2.03*spokes.b+1.84*crest);
      float tail=1.-smoothstep(.72,1.07,abs(d));
      vec3 light=vec3(.63,.84,1.33)*(mist+rays)+vec3(.87,.98,1.27)*filaments
        +vec3(.73,.92,1.56)*core;
      ${linear?'gl_FragColor=vec4(light*gain*tail,1.);':
        'gl_FragColor=vec4(light*.54,gain*tail);'}
    }`;
}
