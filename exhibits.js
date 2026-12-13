import * as T from 'three';
import {tern,astrolabe} from './exhibits/instruments.js';
import {mineralShell,mineralLens} from './exhibits/mineral.js';

function randomSource(seed){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}

// Viewed from +Z. The second crystal has a vertical growth direction and broken end caps.
const contours=[
  [[1.37,.24],[1.23,1.05],[.39,2.19],[-.76,2.06],[-1.25,1.64],[-1.18,1.14],[-1.43,.67],[-1.36,-.85],[-1.03,-1.47],[-.024,-2.18],[.57,-1.83],[1.33,-.83],[1.28,-.26]],
  [[1.33,.33],[1.35,1.59],[1.17,1.92],[.56,2.07],[-.28,2.11],[-.89,2.03],[-1.23,1.77],[-1.42,.77],[-1.36,-1.67],[-1.07,-2.05],[-.33,-2.16],[.24,-1.99],[.81,-2.08],[1.26,-1.79],[1.39,-.47]]
];

function floe(index){
  const rnd=randomSource(1417+index);
  const loop=contours[index], steps=index?9:14, count=loop.length*steps;
  const xyz=[],tri=[],frost=[],colors=[];
  // Whole sections of the fracture stay smooth, interrupted by chipped edges.
  const rim=[];
  for(let k=0;k<loop.length;k++){
    const [x,y]=loop[k], [u,v]=loop[(k+1)%loop.length];
    const damage=index===1 ? (Math.abs(y)>1.55 ? 1:.36) : [.65,.05,.12,.62,.81,1,.09,.75,1,.38,.025,.18,.96][k];
    for(let j=0;j<steps;j++){
      const t=j/steps;
      const irregular=index?1:.47+.48*Math.cos(t*7.7+k*9)**2;
      const notch=damage*(rnd()-.55)*(index?.114:.117*irregular);
      rim.push([(x+(u-x)*t)*(1+notch),(y+(v-y)*t)*(1+notch*.72),damage*irregular]);
    }
  }
  // Front to back. Radial sections keep the central lens relatively free of distortion.
  const bands=[[.001,.95,0],[.48,.954,.01],[.68,.951,.09],[.77,.936,.25],[.842,.903,.40],[.873,.848,.62],[.91,.793,.76],[.95,.636,.94],[.99,.41,1],[1,.18,1],[.986,-.35,.94],[.961,-.72,.98],[.79,-.91,.7],[.45,-.97,.42],[.001,-1,.14]];
  for(const [k,[radius,z,rough]] of bands.entries()){
    for(let i=0;i<count;i++){
      const [u,v,chips]=rim[i];
      const shatter=chips*rough;
      const r=radius+(rnd()-.48)*.058*shatter;
      const x=u*r+.054*z, y=v*r;
      const wide=Math.sin(4.3*x+2.1*y)+.65*Math.cos(y*5.3-2.8*x);
      // Four different fracture planes cut the upper and lower faces. Keep a clear window
      // over the head and a deeper side wall next to the outstretched primary feathers.
      const cut=index?0:Math.max(0,
        .63*x+.46*y-.78,-.65*x+.12*y-.79,
        -.44*x-.64*y-.84,.63*x-.48*y-.8);
      const h=z+.042*x+.017*y+wide*(.005+.054*rough)+shatter*(rnd()-.6)*.16
               -cut*T.MathUtils.smoothstep(z,0,.88)*.82;
      xyz.push(x,y,h);
      frost.push(rough*(.5+.52*chips)+Math.min(cut*1.4,.43),index);
      const b=T.MathUtils.clamp(.12+.045*x+.022*y+.038*wide+shatter*.095*rnd(),.024,.32);
      if(index)colors.push(b*.62,b*.81,b*1.23);
      else {
        const depth=b*(.88+.18*Math.cos(4*x-y))+.026*Math.max(0,x+.73*y);
        colors.push(depth*.75,depth*.9,depth*1.22);
      }
      if(k>0){
        const a=k*count+i, b=k*count+(i+1)%count;
        tri.push(a-count,a,b,b,b-count,a-count);
      }
    }
  }
  for(let i=1;i<count-1;i++){
    const off=(bands.length-1)*count;
    tri.push(0,i,i+1,off,off+i+1,off+i);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('iceWear',new T.Float32BufferAttribute(frost,2));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(tri);
  g.computeVertexNormals();
  return g;
}

function glacierLens(){
  const rng=randomSource(1766);
  const pixels=new Uint8Array(128*128*4);
  for(let i=0;i<pixels.length;i++)pixels[i]=rng()*256;
  const grain=new T.DataTexture(pixels,128,128);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  grain.minFilter=T.LinearMipmapLinearFilter;
  grain.magFilter=T.LinearFilter;
  grain.generateMipmaps=true;
  grain.needsUpdate=true;
  const lens=new T.MeshPhysicalMaterial({
    color:0xf4f9ff,roughness:.077,metalness:0,ior:1.32,transmission:.974,
    thickness:1.32,attenuationColor:new T.Color('#b9d3ee'),attenuationDistance:4.45,
    specularIntensity:1,dispersion:.59
  });
  lens.onBeforeCompile=shader=>{
    shader.uniforms.polarGrain={value:grain};
    shader.vertexShader='attribute vec2 iceWear; varying vec2 vWear; varying vec3 vCrystal;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vCrystal=position;
        vWear=iceWear;
      `);
    shader.fragmentShader='varying vec2 vWear; varying vec3 vCrystal; uniform sampler2D polarGrain;\n'+
      shader.fragmentShader.replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec2 xy=vCrystal.xy+vCrystal.z*vec2(.204,.138);
        vec3 tide=texture2D(polarGrain,xy*.021).rgb-.5;
        vec2 grainUV=xy+vec2(tide.r+.42*tide.b,tide.g)*.052;
        vec3 tooth=texture2D(polarGrain,grainUV*vec2(.108,.071)).rgb-.5;
        vec4 needle=texture2D(polarGrain,grainUV*vec2(.526,.048));
        vec3 dust=texture2D(polarGrain,grainUV*.415).rgb-.5;
        float wear=smoothstep(.07,.87,vWear.x+tide.r*.38+.27*tooth.b);
        float glaze=smoothstep(.44,.86,.50+tide.g+.42*tooth.g);
        float stria=needle.g-.50;
        vec2 drift=(tooth.rg+1.23*dust.rg)*(.025+.065*glaze+.59*wear)
                   + vec2(stria,(needle.b-.5)*.17)*(.044+wear*.42)*(.48+vWear.y);
        float grit=0.,hairline=0.;
        if(vWear.y<.5){
          vec2 q=vCrystal.xy;
          float clearFace=1.-smoothstep(.16,.57,length((q-vec2(.54,.24))*vec2(.83,1.55)));
          float fringe=smoothstep(.59,1.20,max(abs(q.x-.04),abs(q.y*.70))+.17*tide.b);
          float sheet=(.17+.65*fringe+.36*glaze)*(1.-clearFace*.88);
          // Oblique flake bands, split at two axes of the same frozen plane.
          vec2 fault=vec2(dot(q,vec2(.84,.55)),dot(q,vec2(-.625,.78)));
          vec2 crack=abs(fract(fault*1.27+vec2(.06,.35)+tide.xy*.02+tooth.xy*.006)-.5);
          hairline=(1.-smoothstep(.001,.011,min(crack.x,crack.y)))*fringe*(.38+tide.b*.6);
          grit=(dust.g+.55)*sheet;
          drift+=sheet*(.12*dust.rb+.093*tooth.rg)+hairline*.14;
          drift*=1.-.66*clearFace;
          wear=max(wear,fringe*(.17+.53*glaze));
          roughnessFactor+=.026*grit-.016*clearFace;
        }
        normal=normalize(normal+vec3(drift,0.0));
        roughnessFactor+=wear*(.12+dust.g*.11)+glaze*.045;
        float gleam=pow(1.-abs(normal.z),2.);
        vec3 polarTint=vec3(.68,.79,1.);
        totalEmissiveRadiance+=polarTint*(.105*gleam+.046*wear*(tooth.g+.52)+.017*glaze+.24*hairline+.038*grit);
      `).replace('#include <transmission_fragment>',`
        #include <transmission_fragment>
        // Reflected bands from the open sky and dark glacial horizon, broken by surface relief.
        vec3 echo=reflect(-normalize(vViewPosition),normal);
        float skyBreak=smoothstep(.1,.55,echo.y+.41*echo.x);
        float shine=smoothstep(.83,.97,dot(echo,normalize(vec3(.78,.26,.51))));
        totalDiffuse*=1.-wear*(.38-.32*skyBreak);
        totalSpecular+=polarTint*(shine*.56+skyBreak*(.033+.16*wear));
        if(vWear.y<.5){
          float glints=smoothstep(.61,.86,grit+wear*.24);
          float ribbon=1.-smoothstep(.006,.074,abs(dot(echo,normalize(vec3(.21,.81,.16)))-.45));
          totalSpecular+=polarTint*(.23*glints+.22*ribbon*(.22+.78*grit));
        }
      `);
  };
  return {lens,grain};
}

export function createExhibits(){
  const mineral=new URLSearchParams(globalThis.location?.search).get('mineral')!=='off';
  const {lens,grain,thinProgram}=mineral?mineralLens(randomSource(1861)):glacierLens();
  const thinLens=lens.clone();
  thinLens.onBeforeCompile=thinProgram??lens.onBeforeCompile;
  thinLens.thickness=mineral?.65:.82;
  thinLens.dispersion=mineral?.58:.43;
  thinLens.roughness=.063;
  const back=new T.MeshBasicMaterial({vertexColors:true,side:T.BackSide});
  const objects=[],rigs=[];
  for(const [i,artifact] of [tern(),astrolabe()].entries()){
    const root=new T.Group(), rig=new T.Group();
    root.name=i?'Meridian':'Return flight';
    // Allow space for both tilted brass hoops inside the long broken column.
    if(mineral&&i)artifact.scale.setScalar(.924);
    const ice=mineral?mineralShell(i,randomSource(7914+i)):floe(i);
    const shell=new T.Mesh(ice,i?lens:thinLens), interior=new T.Mesh(ice,back);
    shell.name='Refracting ice';
    interior.name='Deep ice';
    rig.add(interior,artifact,shell);
    root.add(rig);
    objects.push(root);
    rigs.push(rig);
  }
  function update(time=0,pointer={},reduced=false){
    const t=reduced?0:time;
    const x=pointer?.active&&!reduced?pointer.x:0;
    const y=pointer?.active&&!reduced?pointer.y:0;
    for(let i=0;i<2;i++){
      const rig=rigs[i];
      if(i===0){
        rig.position.y=.072*Math.sin(t*.80)+.018*Math.sin(t*1.34);
        rig.rotation.set(.105*Math.cos(t*.49)-.123*y,
          -.155+.249*Math.sin(t*.58)+x*.236,
          -.028+Math.sin(t*.47)*.084);
      } else {
        rig.position.y=.054*Math.sin(t*.84+i*1.6);
        rig.rotation.set(.047*Math.cos(t*.47+i)-.123*y,.14+.17*Math.sin(t*.43+i)+x*.236,
          -.168+Math.sin(t*.54+i)*.046);
      }
    }
  }
  function dispose(){
    const unique=new Set([lens,back,grain]);
    for(const group of objects)group.traverse(o=>{if(o.isMesh){unique.add(o.geometry);unique.add(o.material);}});
    for(const resource of unique)resource.dispose();
  }
  update();
  return {objects,update,dispose};
}
