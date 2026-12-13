// The first part of the stroke follows the joint. Only after extraction
// do we use the independent roll/tilt springs and the curvature of the arch.
import {MathUtils, Vector3, Quaternion} from 'three';
const {smoothstep}=MathUtils;
const tilt=new Quaternion(),twist=new Quaternion(),fan=new Quaternion();
const entrance=new Vector3(.462,0,.887).normalize();
const across=new Vector3(entrance.z,0,-entrance.x);
export function articulate(b,distance,time,reduced){
  const p=b.mesh.position, q=b.mesh.quaternion.copy(b.restQuat);
  if(!distance) return;
  const out=smoothstep(distance,.14,1.22);
  const wave=reduced ? 0 : Math.sin(time*b.bobFreq+b.swayPhase);
  if(b.isArch){
    // negative left haunch, positive right haunch, zero keystone
    const span=b.archSpan;
    const end=Math.abs(span);
    p.addScaledVector(across,distance*span*(.21+.14*out));
    p.y+=distance*(.06+.156*(1-end));
    p.addScaledVector(entrance,distance*(.055+.065*end+.083*wave*out));
    const gate=smoothstep(distance,.18,1.16);
    tilt.setFromAxisAngle(b.tiltAxis,gate*(.04+.63*b.tiltAngle));
    twist.setFromAxisAngle(b.rollAxis,gate*.60*b.rollAngle);
    fan.setFromAxisAngle(entrance,gate*(-.12*span+.141*wave));
    q.premultiply(tilt).premultiply(twist).premultiply(fan);
  } else {
    const near=b.course<2||b.course===2&&b.nearArchJunction;
    const spin=Math.sin(b.id*4.63+.3);
    const amount=near ? .30 : 1;
    const gate=near ? smoothstep(distance,.40,1.45) : out;
    const tip=near ? .026 : .058;
    tilt.setFromAxisAngle(b.tiltAxis,gate*(tip+amount*.55*b.tiltAngle));
    twist.setFromAxisAngle(b.rollAxis,gate*amount*(spin*.24+.66*b.rollAngle));
    p.addScaledVector(b.localTangent,gate*amount*b.arcSide*.45);
    q.premultiply(tilt).premultiply(twist);
  }
}
