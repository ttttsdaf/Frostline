import {InterpolateSmooth, MathUtils, Quaternion, Vector3, KeyframeTrack, NumberKeyframeTrack} from 'three';
import {bearingTop} from './hand.js';

// Keyframes are sampled by actual lift, in both directions. Front pieces
// turn over a heel while the ends of the same course slide out earlier.
const strip=new KeyframeTrack('bearing',[0,.08,.17,.26,.35,.41],[
  0,0,  0,0,  .078,.068,  .245,.172,  .353,.256,  .365,.27
],InterpolateSmooth).createInterpolant();
const flank=new NumberKeyframeTrack('outer',[0,.035,.105,.17,.26,.35,.41],
  [0,.137,.331,.37,.384,.4,.402],InterpolateSmooth).createInterpolant();
const pivot=new Vector3(), turn=new Quaternion();
const {clamp,damp,smoothstep}=MathUtils;

// Enclose each uneven, hand-cut block in its own support rectangle.
// Measure in parent space so left and right turns use the same envelope.
export function measureBearing(b){
  if(!b.movable || b.isArch || b.course!==1 || b.nearArchJunction)return;
  const positions=b.mesh.geometry.attributes.position;
  b.halfSpan=b.top=0;
  for(let i=0;i<positions.count;i++){
    pivot.fromBufferAttribute(positions,i).multiply(b.mesh.scale).applyQuaternion(b.restQuat);
    b.halfSpan=Math.max(b.halfSpan,Math.abs(pivot.dot(b.localTangent)));
    b.top=Math.max(b.top,pivot.y);
  }
}

// Evaluated bottom up, before projecting the labels or updating joint matrices.
export function bearOnCourse(b,dt,projected,sliding=false,shared=0){
  if(b.isArch || (b.nearArchJunction && !(sliding && b.course===2)))return;
  if(b.course===1){
    b.carriedHeight=0;
    // A passing hand may turn the gesture. A departing hand leaves its
    // direction to the moving stone, including touches ending off canvas.
    if(!b.load || !b.lift){b.heading=0;return;}
    if(projected && b.force>0){
      const target=(1-(b.unwind||0))*Math.sign(b.cursorBias)*smoothstep(Math.abs(b.cursorBias),.10,.43);
      b.heading=damp(b.heading||0,target,9*smoothstep(b.force,0,.1),dt);
    }
    const grip=smoothstep(b.load,.012,.15);
    const [roll,out]=strip.evaluate(clamp(b.lift,.08,.41));
    const slide=flank.evaluate(clamp(b.lift,0,.41))[0];
    const spin=grip*(b.heading||0);
    // The blend mask belongs to the model, independent of the viewpoint.
    const side=smoothstep(Math.abs(b.freeAxis.x),.53,.95);
    const stroke=MathUtils.lerp(Math.abs(spin)*out,smoothstep(b.load,.015,.11)*slide,side);
    if(!spin || !roll){b.mesh.position.addScaledVector(b.freeAxis,stroke);return;}
    // Countertranslate around the heel on the loaded side in parent space.
    pivot.copy(b.localTangent).multiplyScalar(.53*Math.sign(spin));
    pivot.y=.19;
    turn.setFromAxisAngle(b.rollAxis,spin*roll);
    b.mesh.position.add(pivot).sub(pivot.applyQuaternion(turn));
    b.mesh.position.addScaledVector(b.freeAxis,stroke);
    b.mesh.position.y+=.16*Math.abs(spin)*roll;
    b.mesh.quaternion.premultiply(turn);
    // The other end of this same moving block bears the next course.
    // Measure the raised shoulder on the tilted brick, in parent metres.
    pivot.copy(b.localTangent).multiplyScalar(-b.halfSpan*Math.sign(spin));
    pivot.y=b.top;
    b.carriedHeight=b.mesh.position.y-b.restPos.y+pivot.applyQuaternion(turn).y-b.top;
  }else if(b.course===2){
    let height=0,weight=0;
    for(const {lower} of b.lowerSupports)if(!lower.nearArchJunction){
      height=shared ? bearingTop(height,lower.carriedHeight,.04*shared) : Math.max(height,lower.carriedHeight);
      weight=shared ? bearingTop(weight,lower.load,.03*shared) : Math.max(weight,lower.load);
    }
    // The collar retains its own angle. A tilted heel beneath it still
    // occupies space, even when the cursor has never touched the arch.
    const mix=b.nearArchJunction ? 0 : smoothstep(weight,.01,.09)*smoothstep(b.load,.02,.20);
    if(!mix && !(sliding && height))return;
    const free=b.mesh.position.y-b.rise;
    if(sliding){
      // Lower pressure is not a clamp. The raised shoulder is a floor,
      // and surplus pressure on the next course can open a second gap.
      const release=smoothstep(b.load-weight,.05,.23);
      b.rise=bearingTop(b.rise*(1-mix*(1-release)),b.restPos.y+height-free,.04*shared);
      b.mesh.position.y=free+b.rise;
    }else b.mesh.position.y=MathUtils.lerp(b.mesh.position.y,Math.max(free,b.restPos.y+height),mix);
    b.mesh.quaternion.slerp(b.restQuat,.94*mix);
  }
}
