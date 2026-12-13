import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const tau = Math.PI * 2;
const v = (...xyz) => new T.Vector3(...xyz);

// All specimen parts are static in the same frame. Collapse each finish to one draw.
function specimen(finish) {
  const parts = [];
  function add(shape, color, pos=[0,0,0], angles=[0,0,0], scale=[1,1,1]) {
    shape.scale(...scale).applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...angles))).translate(...pos);
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.deleteAttribute('uv');
    const c = new Float32Array(g.attributes.position.count*3);
    if(typeof color==='function'){
      const p=g.attributes.position;
      for(let i=0;i<p.count;i++)color(p.getX(i),p.getY(i),p.getZ(i)).toArray(c,i*3);
    } else {
      const pigment = new T.Color(color);
      for(let i=0;i<c.length;i+=3) pigment.toArray(c,i);
    }
    g.setAttribute('color',new T.BufferAttribute(c,3));
    parts.push(g);
  }
  function surface(points,col) {
    const g = new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(points.flat(1),3));
    g.computeVertexNormals();
    add(g,col);
  }
  function sphere(pos,scale,col) {
    add(new T.SphereGeometry(1,24,14),col,pos,undefined,scale);
  }
  function build() {
    const g = mergeGeometries(parts);
    return new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,...finish}));
  }
  return {add,surface,sphere,build};
}

// A swept, banked silhouette. Each strip tapers beyond the wing membrane to a separate quill.
export function tern() {
  const {add,surface,sphere,build} = specimen({roughness:.47,metalness:.055});
  const white=0xf6f9fb, silver=0xc2d2e1, slate=0x8696a9, black=0x09101f;
  function feather(base,tip,width,color,lift=0) {
    const a=v(...base), b=v(...tip),d=b.clone().sub(a);
    const axis=v(-d.y,d.x,0).normalize().multiplyScalar(width);
    const shape=[];
    let last;
    for(const t of [0,.13,.29,.52,.68,.82,.935,1]){
      const mid=a.clone().lerp(b,t);
      const k=Math.sin(Math.PI*t);
      mid.z+=k*lift+Math.sin(t*tau)*width*.085;
      const h=mid.clone(); h.z+=width*.29;
      const w=.07+.94*k**.59;
      const next=[mid.clone().addScaledVector(axis,-w).toArray(),h.toArray(),mid.clone().addScaledVector(axis,w).toArray()];
      if(last)for(let j=0;j<2;j++)shape.push(last[j],next[j],next[j+1],last[j],next[j+1],last[j+1]);
      last=next;
    }
    const tint=new T.Color(color);
    // Occluded feather roots and pale outer vanes are part of the specimen, under the lens.
    surface(shape,(x,y,z)=>{
      const q=v(x,y,z).sub(a),t=T.MathUtils.clamp(q.dot(d)/d.lengthSq(),0,1);
      const edge=Math.abs(q.dot(axis))/axis.lengthSq();
      return tint.clone().multiplyScalar((.48+.65*Math.sqrt(t))*(1-.33*edge));
    });
  }
  for(const s of [-1,1]){
    // Leading wrist, swept primaries, shorter fan of secondaries.
    const root=[-.02,.03*s,.05*s], wrist=[.28,s*.82,s*.36], tip=[-.48,s*1.80,s*.32];
    const trailing=[-.43,.65*s,s*.19];
    surface([root,wrist,trailing,root,trailing,[-.48,0,.02],trailing,wrist,tip],s>0?silver:slate);
    for(let i=0;i<10;i++){
      const t=i/9;
      const end=[-.48-.22*Math.sin(t*Math.PI),s*(1.8-.97*t),s*(.32-.13*t)];
      const base=[.25-.42*t,s*(.76-.37*t),s*(.34-.22*t)];
      feather(base,end,.076+.036*t,
        i===0?0x344458:i===1?0x64768b:i%2?silver:0xa1b5ca,.078);
      feather(base,end,.009,i<3?0x728291:white,.101);
    }
    for(let i=0;i<6;i++){
      const f=i/6;
      feather([.16*s*.3,s*(.11+f*.56),s*(.13+f*.23)],[-.52-.11*f,s*(.20+.53*f),.08+s*f*.13],
        .105,i%2?0xc1cfe0:white,.07);
    }
    feather(root,wrist,.16,white,.11);
    for(let i=0;i<8;i++){
      const f=i/8, y=.13+.63*f;
      feather([.02+.195*f,s*y,s*(y*.32+.05)+.097],[-.35+.073*f,s*(y+.10),s*y*.29+.14],.061,i%2?white:0xe2e8ed,.053);
    }
    feather([-.45,s*.025,0],[-1.30,s*.32,-.06],.074,white,.064);
    feather([-.39,s*.035,0],[-.91,s*.08,-.05],.09,silver,.013);
  }
  const body=new T.SphereGeometry(1,36,24);
  const p=body.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i);
    const girth=.92+.18*x+.13*Math.cos(3*x);
    p.setXYZ(i,x,p.getY(i)*girth+.16*x*x,p.getZ(i)*girth);
  }
  body.computeVertexNormals();
  add(body,(x,y,z)=>new T.Color(white).multiplyScalar(.43+.65*T.MathUtils.smoothstep(x,-.49,.27)+.18*Math.abs(z)),
    [-.063,0,.012],[0,0,0],[.648,.206,.224]);
  // The crown and cheeks share a single ellipsoid. Their edges meet along one latitude.
  const cut=1.595;
  const head=[.418,.045,.021], turn=[0,0,-.135], size=[.226,.177,.188];
  add(new T.SphereGeometry(1,36,14,0,tau,cut,Math.PI-cut),white,head,turn,size);
  add(new T.SphereGeometry(1,36,14,0,tau,0,cut),black,head,turn,size);
  for(const s of [-1,1]){
    sphere([.503,.075,.171*s+.021],[.035,.035,.014],0x465162);
    sphere([.503,.075,.181*s+.021],[.030,.030,.012],0x02050c);
    sphere([.512,.084,.192*s+.021],[.009,.009,.004],white);
  }
  add(new T.ConeGeometry(.051,.342,16),(x,y)=>new T.Color(y>.016?0xff4018:0xbb2c15),[.777,.022,.021],[0,0,-1.68],[1,1,.66]);
  const bird=build();
  bird.rotation.set(.21,-.23,.31);
  bird.position.set(.032,.028,.02);
  bird.name='Arctic tern / breeding plumage';
  return bird;
}

export function astrolabe(){
  const {add,surface,sphere,build}=specimen({metalness:.63,roughness:.32});
  const gold=0xe7b874, light=0xffe2a3, bronze=0x91603b, ink=0x182e40;
  const ring=(radius,tube,color,pos=[0,0,0],rotation)=>add(new T.TorusGeometry(radius,tube,8,96),color,pos,rotation);
  const disk=(radius,h,z,col)=>add(new T.CylinderGeometry(radius,radius,h,80),col,[0,0,z],[Math.PI/2,0,0]);
  disk(1.09,.13,-.12,bronze);
  disk(1.06,.038,-.041,ink);
  ring(1.058,.054,gold);
  ring(.895,.024,gold);
  ring(.85,.01,bronze);
  ring(.68,.013,light);
  ring(.37,.017,gold,[0,.3,.04]);
  for(let i=0;i<120;i++){
    const a=i*tau/120;
    const h=i%10===0?.13:i%5===0?.09:.053;
    const r=1.016-h/2;
    add(new T.BoxGeometry(i%10===0?.022:.01,h,.022),i%10===0?light:gold,[r*Math.sin(a),r*Math.cos(a),.008],[0,0,-a]);
  }
  for(let i=0;i<16;i++){
    const a=i*tau/16;
    const p=(r,d,z)=>[r*Math.cos(a+d),r*Math.sin(a+d),z];
    const n=p(i%4===0?.84:i%2===0?.66:.426,0,.055), m=p(.19,0,.136);
    surface([[0,0,.05],p(.23,.31,.052),m,m,p(.23,.31,.052),n],i===4?0xe06432:light);
    surface([[0,0,.05],m,p(.23,-.31,.052),m,n,p(.23,-.31,.052)],bronze);
    if(i%2===0)sphere(p(.77,.384,.024),[.025,.025,.017],light);
  }
  disk(.135,.11,.154,bronze);
  ring(.128,.016,light,[0,0,.206]);
  sphere([0,0,.19],[.079,.079,.072],0x408ca2);
  for(const s of [-1,1]){
    add(new T.BoxGeometry(.063,.92,.031),gold,[s*.398,s*.232,.17],[0,0,-1.044]);
    sphere([s*.76,s*.437,.19],[.046,.046,.026],bronze);
  }
  ring(1.193,.034,gold,[0,0,0],[.58,.14,-.3]);
  ring(1.224,.026,bronze,[0,0,0],[-.24,-.62,.33]);
  ring(.208,.044,gold,[0,1.413,0]);
  add(new T.CylinderGeometry(.092,.15,.22,16),gold,[0,1.162,0]);
  add(new T.ConeGeometry(.112,.207,8),bronze,[0,-1.196,0],[0,0,Math.PI]);
  const instrument=build();
  instrument.name='Brass marine astrolabe';
  instrument.rotation.set(.17,.24,-.155);
  instrument.position.y=-.074;
  return instrument;
}
