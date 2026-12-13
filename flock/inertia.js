// One texel per grain, following the same correspondence as the mesh.
// Three owns the two ping-pong pairs, dependency samplers and render state.
import {DataTexture,HalfFloatType,DataUtils,Vector4,Matrix4,RGBAFormat} from 'three';
import {GPUComputationRenderer} from 'three/addons/misc/GPUComputationRenderer.js';

const stepShader=/* glsl */`
uniform sampler2D tern,seal,sail;
uniform highp sampler3D driftVolume;
uniform vec3 weights;
uniform vec4 pen;       // position and velocity, in radii of the visible field
uniform vec4 glass;
uniform mat4 surface,standView;
uniform float foc,dt,clockTime,contact,tap;
uniform bool restart;

void main(){
  if(restart){
    gl_FragColor=vec4(0.);
    return;
  }
  ivec2 uv=ivec2(gl_FragCoord.xy);
  vec4 old=texelFetch(offsetState,uv,0), prior=texelFetch(speedState,uv,0);
  vec4 a=texelFetch(tern,uv,0);
  vec3 goal=a.xyz*weights.x+texelFetch(seal,uv,0).xyz*weights.y+texelFetch(sail,uv,0).xyz*weights.z;
  vec3 home=(surface*vec4(goal,1.)).xyz;
  vec3 grain=home+old.xyz+dt*prior.xyz;
  // Move first, apply the boundary impulse to the next velocity. Both
  // kernels see the same state, including the direction of incidence.
  float bed=-1.84, lid=glass.z+glass.w-.06;
  float radius=mix(glass.x,glass.y,clamp((grain.y-glass.z)/glass.w,0.,1.))-.045;
  float lengthXZ=length(grain.xz);
  vec3 outward=vec3(grain.x,0.,grain.z)/max(.0001,lengthXZ);
  float excess=max(0.,lengthXZ-radius);
  grain-=outward*excess;
  #ifdef STORE_OFFSET
    grain.y=clamp(grain.y,bed,lid);
    gl_FragColor=vec4(grain-home,prior.w);
  #else
    vec3 view=(standView*vec4(grain,1.)).xyz;
    vec2 distanceToPen=view.xy*(foc/max(1.,-view.z))-pen.xy;
    float r=length(distanceToPen);
    float stroke=length(pen.zw);
    // A still cursor must not keep a hole open. Only swept mass
    // generates a jet. The slowest sweeps peel off a shallower skin.
    // A fast stroke entrains a narrow ribbon all the way through the
    // body. Keep the broader, feathered pressure for a slow graze.
    float sweep=smoothstep(.82,1.95,stroke);
    vec2 brush=mix(vec2(.014,.252),vec2(.060,.210),sweep);
    float power=contact*(1.-smoothstep(brush.x,brush.y,r))*smoothstep(.04,.80,stroke);
    float impulse=tap*(1.-smoothstep(.03,.275,r));
    vec3 vel=prior.xyz;
    // The hand sweeps a stream through the cloud. Once released the
    // grains follow their inertia, turn along the wall and seek the body.
    float loosen=max(prior.w*exp(-dt*1.40),max(impulse,power*smoothstep(.04,.93,stroke)));
    float spring=mix(27.,1.28,smoothstep(.016,.50,loosen));
    vec3 force=-spring*(grain-home);
    float salt=a.w;
    vec3 wake=texture(driftVolume,.17*grain+vec3(.51,.19,.34)+clockTime*vec3(-.094,.126,.054)).xyz*2.-1.;
    force+=loosen*(wake*20.+vec3(0.,-.92,0.));
    vel=(vel+force*dt)*exp(-dt*mix(6.56,1.64,smoothstep(.04,.61,loosen)));
    if(power>.001) {
      float capture=power*mix(.12+1.24*sqrt(salt),.72+.75*sqrt(salt),sweep);
      float response=1.-exp(-dt*mix(10.4,16.,sweep)*capture);
      vec2 push=pen.zw*(mix(13.5,17.25,sweep)/(1.65+stroke));
      vec2 side=distanceToPen/max(r,.028);
      vec3 wind=vec3(push+1.08*side,3.55*(salt-.5));
      wind+=mix(2.1,1.1,sweep)*wake;
      // Let a released jet outrun the slowing brush. A reverse stroke
      // still catches it immediately, as does the wall below.
      vec3 change=transpose(mat3(standView))*wind-vel;
      vec3 along=transpose(mat3(standView))*vec3(pen.zw/stroke,0.);
      change-=along*min(0.,dot(change,along))*.9*loosen;
      vel+=response*change;
    }
    if(impulse>.001) {
      vec3 gust=vec3(distanceToPen/max(r,.026),.76*(salt-.51));
      vel+=transpose(mat3(standView))*gust*(impulse*dt*83.);
    }
    if(excess>0.) {
      float vn=max(0.,dot(outward,vel));
      vec3 tangent=vec3(-outward.z,0.,outward.x);
      vel-=1.035*vn*outward;
      vel+=vn*(tangent*(1.24*salt-.61)+vec3(0.,1.14*wake.y,0.));
    }
    if(grain.y<bed)vel.y=max(0.,vel.y);
    if(grain.y>lid)vel.y=min(0.,vel.y);
    gl_FragColor=vec4(vel,loosen);
  #endif
}
`;

function shape(position,size,seed){
  const data=new Uint16Array(4*position.count);
  for(let i=0;i<position.count;i++){
    const values=position.array;
    for(let k=0;k<3;k++)data[i*4+k]=DataUtils.toHalfFloat(values[i*3+k]);
    if(seed) {
      seed=Math.imul(1664525,seed)+1013904223>>>0;
      data[i*4+3]=DataUtils.toHalfFloat(seed/4294967296);
    }
  }
  const texture=new DataTexture(data,size,size,RGBAFormat,HalfFloatType);
  texture.needsUpdate=true;
  return texture;
}

export function createInertia(renderer,geometry,uniforms){
  if(!renderer || renderer.capabilities.maxVertexTextures<3) return null;
  const {position,sealShape,boatShape}=geometry.attributes;
  const n=Math.sqrt(position.count);
  if(!Number.isInteger(n))return null;
  const gpu=new GPUComputationRenderer(n,n,renderer).setDataType(HalfFloatType);
  const displacement=gpu.addVariable('offsetState',stepShader,gpu.createTexture());
  const velocity=gpu.addVariable('speedState',stepShader,gpu.createTexture());
  const {weights,glass,standView,clockTime,driftVolume}=uniforms;
  const pen=new Vector4(0,0,0,0);
  const params={
    weights,glass,standView,clockTime,driftVolume,
    surface:{value:new Matrix4()},foc:{value:0},dt:{value:0},tap:{value:0},
    pen:{value:pen},contact:{value:0},restart:{value:true},
    tern:{value:shape(position,n,2139)},seal:{value:shape(sealShape,n,0)},sail:{value:shape(boatShape,n,0)}
  };
  const dependencies=[displacement,velocity];
  for(const item of dependencies){
    Object.assign(item.material.uniforms,params);
    gpu.setVariableDependencies(item,dependencies);
  }
  displacement.material.defines.STORE_OFFSET=1;
  let needsReset=true,inside=false,last=-1,impulse=0;
  const reset=()=>{inside=false;needsReset=true;last=-1;impulse=0;pen.set(0,0,0,0);};
  function dispose(){
    renderer.domElement.removeEventListener('webglcontextrestored',reset);
    gpu.dispose();
    for(const key of ['tern','seal','sail'])params[key].value.dispose();
  }
  const issue=gpu.init();
  if(issue){dispose();return null;}
  renderer.domElement.addEventListener('webglcontextrestored',reset);
  const state={grainOffset:{value:null},grainSpeed:{value:null}};
  function step(cloud,camera,pointer,delta){
    const time=clockTime.value;
    if(!uniforms.onStand.value){reset();return;}
    if(time<last || time-last>.23)reset();
    last=time;
    const reach=Math.min(1,camera.aspect/.86);
    const active=!!pointer?.active;
    const x=active?pointer.x*camera.aspect/reach:pen.x;
    const y=active?pointer.y/reach:pen.y;
    const dt=Math.max(0,Math.min(delta,.084));
    // A tap has no swept distance. Fire once on contact and let the
    // pulse dissipate while held. A stationary mouse stays quiet.
    if(active && pointer.contact && !inside)impulse=1;
    if(!inside||!dt||!active)pen.set(x,y,0,0);
    const count=Math.max(1,Math.ceil(dt*60));
    const h=dt/count, sx=pen.x, sy=pen.y;
    const dx=x-sx,dy=y-sy;
    params.dt.value=h;
    params.contact.value=active?uniforms.onStand.value:0;
    params.foc.value=camera.projectionMatrix.elements[5]/reach;
    const parent=cloud.parent;
    cloud.updateWorldMatrix(true,false);
    standView.value.multiplyMatrices(camera.matrixWorldInverse,parent.parent.matrixWorld);
    params.surface.value.multiplyMatrices(parent.matrix,cloud.matrix);
    params.restart.value=needsReset;
    for(let i=1;i<=count;i++){
      const alpha=1-Math.exp(-h*24);
      const scale=1/Math.max(dt,1/240);
      pen.z+=alpha*(dx*scale-pen.z);
      pen.w+=alpha*(dy*scale-pen.w);
      pen.x=sx+dx*i/count;
      pen.y=sy+dy*i/count;
      params.tap.value=impulse*uniforms.onStand.value;
      impulse*=Math.exp(-h*12.5);
      gpu.compute();
      params.restart.value=false;
    }
    state.grainOffset.value=gpu.getCurrentRenderTarget(displacement).texture;
    state.grainSpeed.value=gpu.getCurrentRenderTarget(velocity).texture;
    inside=active;
    needsReset=false;
  }
  return {state,step,dispose};
}
