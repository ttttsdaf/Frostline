import { MathUtils, Vector2, Vector3 } from 'three';

// The visible pointer and the pressure centre have different paths. Track the
// centre in the image, even in the empty sky. The projection below operates on
// the original centres of the stones so no block can pull the field after it.
const {smoothstep} = MathUtils;
export function handPath() {
  const point=new Vector2(), ray=new Vector3(), instantRay=new Vector3(), rel=new Vector3();
  const previous=new Vector2(), oldRay=new Vector3();
  let valid=false, travel=0, elapsed=0;
  const out={point, strength:0, wall:true};
  function reset(){ valid=false; travel=0; }
  function move(pointer,dt,mode='field') {
    const rate=pointer.mouse && mode==='field' ? 3.87 : 4.65;
    if(!valid) { point.set(pointer.x,pointer.y); previous.copy(point); }
    else point.lerp(pointer,1-Math.exp(-rate*dt));
    elapsed=dt;
    valid=true;
    return point;
  }
  function pressure(stones, shape, eye, toLocal, camera, pointer, target) {
    // Work in shelter radii perpendicular to the viewing ray. A lower-amplitude
    // direct footprint lets brief taps excite the surface before the follower arrives.
    const invR=1/shape.radius;
    const nearDepth=eye.distanceTo(shape.center)-.78*shape.radius;
    function direction(dest,src){
      return dest.set(src.x,src.y,.5).unproject(camera).applyMatrix4(toLocal).sub(eye).normalize();
    }
    direction(ray,point);
    direction(instantRay,pointer);
    // Only nearby samples build up speed. A large jump still takes the
    // pressure centre across the wall but does not add a swipe impulse.
    const step=direction(oldRay,previous).distanceTo(instantRay)*nearDepth*invR;
    previous.copy(pointer);
    travel=travel*Math.exp(-elapsed*11)+step*(1-smoothstep(step,.40,.85));
    const stroke=smoothstep(travel,.06,.32);
    const glide=smoothstep(ray.distanceTo(instantRay)*nearDepth*invR,.25,1.06);
    let wall=0,arch=0, nearest=Infinity;
    for (const b of stones) {
      rel.subVectors(b.restCenter,eye);
      const len=rel.lengthSq();
      const facing=-b.radialDir.dot(ray);
      const face=b.isArch ? 1 : smoothstep(facing,-.32,.25);
      const depth=rel.dot(ray), fastDepth=rel.dot(instantRay);
      const u=Math.sqrt(Math.max(0,len-depth*depth))*invR;
      const v=Math.sqrt(Math.max(0,len-fastDepth*fastDepth))*invR;
      nearest=Math.min(nearest,v);
      let field,weight;
      b.pickup=1;
      b.slip=0;
      b.unwind=0;
      if(!pointer.mouse) {
        // A finger touches the surface directly. Keep the existing response.
        const core=1-smoothstep(u,.16,b.isArch?.67:.91);
        const touch=(b.isArch?.13:.61)*(1-smoothstep(v,.13,.48));
        weight=b.isArch?.65:b.course===1?.43:b.course===2?.79:.91;
        field=face*Math.max(core,touch);
      } else if(b.isArch) {
        // Loaded from the moving bed. A pointer landing in the aperture
        // cannot press a second, distant group before the load arrives.
        field=1-smoothstep(u,.12,.61);
        weight=.65+.075*b.archSpan;
      } else {
        // Transverse pressure narrows across a bed. On the curved flank
        // the exposed end can slide before a head-on load turns the heel.
        const side=smoothstep(Math.abs(b.freeAxis.x),.70,.98);
        const foot=b.course<=2;
        const rim=foot && !b.nearArchJunction ? side : 0;
        const across=(rel.y-depth*ray.y)*invR;
        // A grazing contact sweeps the projecting joint just above it.
        // As the hand climbs, pressure concentrates near the fingertip.
        const brush=b.course===3 ? stroke*smoothstep(across,.03,.24)*(1-smoothstep(across,.35,.56)) : 0;
        const narrow=across<0 ? 0 : foot ? .32 : .80*(1-brush);
        const distance=Math.sqrt(u*u+narrow*across*across);
        const radius=b.course>=4 ? .93 : b.course===1 ? .85 : .77+.13*side+.12*brush;
        const core=1-smoothstep(distance,.13,radius);
        const direct=(b.nearArchJunction ? .13 : .51+.46*rim*stroke)*(1-smoothstep(v,.12,.48+.14*rim*stroke));
        field=face*Math.max(core,direct);
        if(b.course===1) weight=.30+.21*smoothstep(Math.abs(b.freeAxis.x),.24,.62)-.055*rim;
        else if(b.course===2) weight=.53+.18*side;
        else if(b.course===3) weight=.63+.21*Math.max(glide,brush);
        else weight=.91;
        // While the pointer slides off a heel faster than its pressure
        // centre, the upper joint takes the shear. A lift straight off
        // the page or a stationary press keeps its original moment.
        if(b.course===1)b.unwind=.75*stroke*(1-rim)*smoothstep(v-u,.035,.28);
        if(foot && b.nearArchJunction)weight*=.71+(b.course===2 ? .29*stroke : 0);
        if(b.course===2 && !b.nearArchJunction)weight*=1+.23*stroke*(1-rim)*core;
        if(b.course===2 && rim){
          // Split lower contact into a horizontal slide and a smaller
          // radial push. Only the latter bears on the next course.
          const skim=smoothstep(across,-.05,.30);
          b.slip=rim*field*(.38+.80*skim);
          weight*=1-rim*(.34+.30*skim);
        }
        const speed=b.course===3 ? .22*glide+.34*brush
          : b.course===1 && !b.nearArchJunction ? .24*(1-rim) : 0;
        const shoulder=b.nearArchJunction && b.course===2 ? .48*stroke*core : 0;
        b.pickup=1+shoulder+smoothstep(field,0,.24)*(rim*(.04+(b.course===1 ? .47 : .68)*stroke)+speed);
      }
      b.force=field*weight*(.93+.12*b.weathering);
      if(b.isArch) arch=Math.max(arch,field);
      else wall=Math.max(wall,field);
    }
    target.copy(eye).addScaledVector(ray,nearDepth);
    // The pressure centre lags the hand after it leaves the silhouette.
    out.onSurface=nearest<.5;
    out.strength=Math.max(wall,arch);
    out.wall=wall>=arch;
    return out;
  }
  return {reset,move,pressure};
}

// Rounded contact between two bearing surfaces, in the same units as
// their offsets. Outside one joint the higher surface wins exactly.
// Never lower either support, add height at rest, or feed this envelope
// back into the free spring. Maximum extra clearance is a quarter joint.
export function bearingTop(a,b,joint) {
  const span=.4*(a+b);
  if(span<=0 || Math.abs(a-b)>=joint) return Math.max(a,b);
  const width=joint*span/Math.sqrt(joint*joint+span*span);
  const overlap=Math.max(0,width-Math.abs(a-b));
  return Math.max(a,b)+overlap*overlap/(4*width);
}

// After radial extraction, a raised bed carries the blocks it supports.
// Work in local metres, so vertical clearance is shared even by courses
// with different radii and inclinations. The two foot courses stay seated.
export function raiseBeds(wall,active,dt,reduced,radius,shared=0) {
  for(const b of wall) {
    b.rise=0;
    if(reduced) { b.load=0; continue; }
    const next=active ? b.hoverComponent : 0;
    b.load=MathUtils.damp(b.load,next,next>b.load?13:2.35,dt);
    if(b.load<.0001)b.load=0;
    if(b.course<2)continue;
    const travel=smoothstep(b.lift,.035,.52);
    const freed=travel*smoothstep(b.load,.014,.22);
    b.rise=radius*(b.course===2?.149:.099)*freed;
    // Lift the adjacent overhang even when its own footprint is dark.
    // The slope of the upper joint already supplies part of the gap.
    for(const {lower,safeRatio} of b.lowerSupports)
      b.rise=shared ? bearingTop(b.rise,lower.rise*safeRatio,.045*shared) : Math.max(b.rise,lower.rise*safeRatio);
  }
}

// Collapse the uncovered portions of staggered seams into one virtual
// skylight. Area is estimated at a fixed offset down the bed. This is
// a diffuse approximation, not visibility or a ray through the facade.
export function cavityLight() {
  const p=new Vector3(), q=new Vector3(), r=new Vector3();
  return (wall,center,disk,enabled)=>{
    disk.set(0,0,0,0);
    if(!enabled)return;
    let sum=0;
    for(const b of wall) {
      if(b.load<.006 || b.lift<.015)continue;
      p.copy(b.restCenter);
      p.y-=.36;
      q.copy(p).applyMatrix4(b.bedTransform);
      r.copy(p).applyMatrix4(b.joints.uLower.value);
      const gap=Math.min(.84,Math.max(0,q.y-r.y-.021)+.29*q.distanceTo(r));
      const opening=gap*smoothstep(b.load,.012,.19);
      // The crown admits more sky per metre of open seam.
      const a=opening*(.67+.33*b.high);
      sum+=a;
      disk.x+=a*(p.x-center.x);
      disk.y+=a*(p.y-center.y);
      disk.z+=a*(p.z-center.z);
    }
    if(sum>1e-6){
      // Project inside the crust. A widely spread group of openings
      // naturally shortens the moment and softens the angular response.
      disk.multiplyScalar(.74/sum);
      disk.w=sum/Math.PI;
    }
  };
}
