import * as T from 'three';

// Ribbons of suspended frost reveal the depth between the moving arcs.
export function veil(r,arc=false){
 const material = new T.ShaderMaterial({
   transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
   uniforms:{gain:{value:0},radius:{value:r},t:{value:0}},
   vertexShader:`varying vec2 p;
     void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
   fragmentShader:`varying vec2 p;
   uniform float gain,radius,t;
   // Distort triangular lattice continuously, keeping adjacent strands joined.
   float lattice(vec2 uv){
     uv.x+=uv.y*.49;
     vec2 k=fract(uv);
     vec3 e=abs(fract(vec3(uv,uv.x-uv.y)+.5)-.5);
     float line=min(e.x,min(e.y,e.z)*.85);
     float aa=clamp(fwidth(uv.x)*.52,.014,.18);
     return (1.-smoothstep(.0,.014+aa,line))*.63+.85*exp(-23.*length(e.xy));
   }
   void main(){
     float d=length(p)-radius;
     float a=atan(p.y,p.x);
     vec2 uv=p*5.4+vec2(.0,t*.09);
     uv+=.24*sin(mat2(.91,.67,-.32,1.17)*uv+t*.65)+.095*cos(2.4*uv.yx-t*.29);
     float web=lattice(uv);
     float m=sin(9.*a+t*.21+1.8*d)+.5*cos(37.*a-t*.71-2.5*d)+.34*cos(57.*a+t*.23);
     float band=exp(-3.8*abs(d))*(.21+.068*m)+exp(-15.*abs(d))*.10;
     // A dense core just inside the lip, with glancing peaks that walk
     // across neighbouring blocks as the arch turns. The threads are
     // broken up in the same space as the crystal surface.
     ${arc?`
     float focus=pow(.5+.5*cos(3.*a+t*.71+.5*cos(a*5.-d*2.)),12.);
     float pulse=pow(.5+.5*sin(7.*a+.63*t+1.17*sin(3.*a)),28.);
     float flare=exp(-4.3*abs(d-.079))*(.33*focus+.57*pulse);
     float filament=web*(.032+.029*cos(11.*a+2.*d)+.035*focus)
       *(1.-smoothstep(.095,.64,abs(d+.31)));
     float lobe=.64+.31*cos(2.*a+t*.31)+.1*m;
     float line=exp(-12.6*abs(d-.039))*(.34+.11*m);
     float strength=gain*(line+band*lobe*.49+flare+filament);
     gl_FragColor=vec4(.61,.80,1.,strength*(1.-smoothstep(.66,1.10,abs(d))));`
     :`
     float strength=gain*(1.86*band+web*(.029+.017*m)*(1.-smoothstep(.12,.62,abs(d+.26))));
     gl_FragColor=vec4(.76,.87,1.,strength);`}
   }`
 });
 material.forceSinglePass=true;
 const node=new T.Mesh(new T.RingGeometry(r-1.1,r+(arc?1.14:.84),128,1),material);
 node.renderOrder=3;
 return node;
}
// A sparse curtain of frost blown off the rotating rim. Only grazing rays
// catch a net of crystals. Leave a clear view of the sculpture at the axis.
export function makeCurtain(){
 const mat=new T.ShaderMaterial({transparent:true,side:T.DoubleSide,depthWrite:false,blending:T.AdditiveBlending,
  uniforms:{clock:{value:0},power:{value:0}},
  vertexShader:`varying vec2 v;varying float edge;
    void main(){
      v=uv;
      vec4 eye=modelViewMatrix*vec4(position,1.);
      edge=1.-abs(dot(normalize(normalMatrix*normal),normalize(eye.xyz)));
      gl_Position=projectionMatrix*eye;
    }`,
  fragmentShader:`varying vec2 v;varying float edge;uniform float clock,power;
    void main(){
      vec2 p=v*vec2(155.,53.)+vec2(clock*.26,clock*.68);
      p+=.25*sin(p.yx*.47+clock*.31)+.13*sin(p*.84-clock*.14);
      p.x+=p.y*.5;
      vec3 l=abs(fract(vec3(p,p.x-p.y)+.5)-.5);
      float knots=exp(-23.*length(l.xy));
      float lines=1.-smoothstep(.0,.077,min(l.z,min(l.x,l.y)));
      float veil=smoothstep(.22,.64,edge)*(1.-smoothstep(.74,1.,edge))*(.009+.174*knots+.044*lines);
      veil*=.69+.24*cos(9.43*v.y+clock*.37)+.17*sin(31.*v.x-2.53*v.y);
      gl_FragColor=vec4(.75,.88,1.,power*veil*smoothstep(0.,.09,v.y)*(1.-smoothstep(.86,1.,v.y)));
    }`
 });
 mat.forceSinglePass=true;
 const node=new T.Mesh(new T.CylinderGeometry(2.49,2.56,5.7,120,1,true),mat);
 node.position.y=.68;
 node.renderOrder=5;
 return node;
}
export function makeVortex(){
 let seed=209;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 const n=17400,paths=new Float32Array(n*3);
 for(let i=0;i<n;i++){
  paths[i*3]=rand()*6.283185;
  paths[i*3+1]=Math.pow(rand(),.44);
  paths[i*3+2]=rand()*2-1;
 }
 const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  uniforms:{clock:{value:0},open:{value:0},power:{value:0}},
  vertexShader:`uniform float clock,open,power;varying float strength;
   void main(){
    float r=position.y,z=position.z;
    float a=position.x+clock*(.48+.34*r);
    float u=r*sqrt(max(.0,1.-z*z));
    vec3 h=vec3(u*cos(a),u*sin(a),r*z);
    vec3 p=h+.14*sin(4.1*h.yzx+clock)+.065*cos(7.6*h.zxy-clock*.51);
    p+=.036*sin(19.*h+clock*.72);
    p*=1.+open*(.88+.7*r);
    vec4 eye=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*eye;
    gl_PointSize=clamp((91.+37.*z)/max(1.,-eye.z),1.,6.5);
    strength=power*(.83+.27*z)*(1.-.41*r);
   }`,
  fragmentShader:`varying float strength;
   void main(){float shade=max(0.,1.-2.*length(gl_PointCoord-.5));gl_FragColor=vec4(.46,.74,1.,strength*shade);}`
 });
 const obj=new T.Points(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(paths,3)),mat);
 obj.frustumCulled=false;
 return obj;
}
