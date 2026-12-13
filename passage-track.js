// Distances are in chamber units. The wheel and keys drive a common
// continuous path. Integrate velocity ramps to avoid a cut at ring centres.
const unit=x=>Math.max(0,Math.min(1,x));
function ease(x,a,b){
  const t=unit((x-a)/(b-a));return t*t*(3-2*t);
}
function ramp(x,a,b){
  if(x<=a)return 0;
  return x>=b?x-(a+b)/2:(x-a)**2/(2*(b-a));
}
// Reparameterize only the moving lens. Keep input distances, the gallery
// stops and both ends of the return unchanged. One smooth, monotone map
// applies to coasting, reverse travel, keys and drags alike.
export function flightStation(x){
  if(x>=4.25)return x;
  const settle=(ramp(x,3.07,3.27)-ramp(x,4.05,4.25))/.98;
  return x+.24*ease(x,1.86,2.73)*(1-settle);
}
export function runout(x){
  return 9*ramp(x,1.98,2.39)+11*ramp(x,2.15,2.52)
    +22*ramp(x,2.76,3.08)+30*ramp(x,3.329,3.48);
}
const depth=[10.78,24.44,36.95];
const gather=[1.85,2.245,2.52];
const seat=[2.26,2.735,3.19];
export function ringPose(index,s,portrait,pose={}){
  const start=depth[index], travel=runout(s);
  // Ease the near plane out of the way gradually. A closing ring must
  // not overtake the eye while the hand is still decelerating.
  const gap=start-travel+(index===0?.49*ease(s,2.22,2.52)+.35*ease(s,2.41,2.56)
    :index===2?1.52*ease(s,2.94,3.26)*(1-ease(s,3.30,3.42)):0);
  const approach=1-ease(s,1.58,2.06);
  const sidestep=index===0 ? -.045-.18*ease(s,2.25,2.58)
    :index===1 ? -.87+.96*ease(s,2.42,2.91) : 1.07-1.14*ease(s,2.56,3.21);
  pose.x=sidestep*ease(gap,.6,4.8);
  pose.y=(index===0 ? -1.71*(1-ease(s,2.,2.46)) : .37*(1-ease(s,2.54,2.92)))
      -approach*(5.7+.50*start);
  pose.depth=gap*portrait;
  pose.closed=ease(s,gather[index],seat[index]);
  pose.power=ease(s,seat[index]-(index?.06:.10),seat[index]+(index?.19:.12));
  pose.frost=ease(gap,-.15,1.94)*(1-ease(gap,3.1,6.35));
  return pose;
}
// Freeze the final sculpture in its established camera space.
export function nucleus(s,portrait,pose={}){
  const remaining=33.05-runout(s);
  // Stay behind the last ice course. Coast into the pedestal while
  // the lens passes through the arch and rounds down to the horizon.
  const coast=remaining>8 ? remaining : Math.max(0,remaining+8)**2/32;
  pose.distance=(8.4+coast)*portrait;
  pose.fold=1-ease(s,3.385,3.717);
  pose.condense=ease(s,2.19,2.61);
  pose.spark=pose.condense*(1-ease(s,3.424,3.582));
  return pose;
}
