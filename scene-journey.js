import { MathUtils } from 'three';

export const journeyStops = Object.freeze({
  overview: 0,
  approach: .30,
  frostStart: .48,
  outdoorEnd: .88,
  chamberLabel: .94,
  end: 1,
});

const chamberHandoff = { start: .535, end: .908 };

export function sampleJourney(progress, reducedMotion = false, inspection = 0) {
  const value = Number.isNaN(progress) || typeof progress !== 'number' ? 0 : progress;
  const position = MathUtils.clamp(value, journeyStops.overview, journeyStops.end);
  const ease = (start, end) => MathUtils.smoothstep(position, start, end);
  const chamberActive = position >= journeyStops.outdoorEnd;
  const shelterHover = position < journeyStops.frostStart;
  const advance = MathUtils.clamp(inspection, 0, 1) * (1 - ease(journeyStops.approach, journeyStops.frostStart));
  const chamberReveal = ease(.84, .98);

  if (reducedMotion) {
    return {
      pullback: 0,
      advance,
      descend: 0,
      frost: 0,
      sweep: 0,
      mask: 0,
      handoff: Number(chamberActive),
      chamberVerticalOffset: 0,
      chamberReveal,
      chamberActive,
      shelterHover,
    };
  }

  return {
    pullback: ease(0, journeyStops.outdoorEnd),
    advance,
    descend: ease(.52, journeyStops.outdoorEnd),
    frost: ease(.4, .60) * (1 - ease(.895, .985)),
    sweep: ease(.26, .84),
    mask: ease(.73, .865) * (1 - ease(.895, .958)),
    handoff: ease(chamberHandoff.start, chamberHandoff.end),
    chamberVerticalOffset: .49 * (1 - ease(.746, .976)),
    chamberReveal,
    chamberActive,
    shelterHover,
  };
}


// The control wraps at the end of the scroll track. The eye and the loose
// masonry keep their own inertia across that wrap. A reverse stroke can
// unwind an incomplete crossing. A fresh approach cancels residual travel.
export function createHomecoming() {
  let u=0, prev=0, age=-1, uphill=false;
  const state={cross:0,height:0,flight:0,phase:0};
  function clear(){
    u=prev=0;age=-1;uphill=false;
    state.cross=state.height=state.flight=state.phase=0;
    return state;
  }
  function sample(d,delta,reduced=false,retreat=false){
    if(reduced||!Number.isFinite(d))return clear();
    const dt=Math.min(.15,Math.max(0,delta||0));
    // Leaving the shelter uphill is a scrub, including when a finger
    // reverses direction halfway up. Carry any unfinished landing along.
    if(retreat && d>4.35){
      uphill=true;
      const t=4.95-d;
      if(age>=0)age+=dt;
      const tail=age>=0 && age<2.87;
      const arc=1-MathUtils.smoothstep(t,.32,.60);
      if(tail)u=MathUtils.damp(u,1,4.8,dt);
      state.phase=tail?Math.min(u,arc):arc;
      state.cross=Math.min(1-MathUtils.smoothstep(t,.35,.58),
        tail?MathUtils.smoothstep(u,.515,.962):1);
      state.height=Math.max(MathUtils.smoothstep(t,.244,.51),tail?1-MathUtils.smoothstep(age,.28,2.86):0);
      state.flight=Math.max(MathUtils.smoothstep(t,.22,.51),tail?1-MathUtils.smoothstep(age,.12,1.68):0);
      return state;
    }
    if(uphill){
      if(age<0||d>.56)return clear();
      uphill=false;
    }
    if(prev>4.84 && d<.1)age=0;
    prev=d;
    if(age>=0){
      age+=dt;
      if(age>2.87||d>=.56)return clear();
    }else if(d<=4.35)return clear();
    const target=age>=0?1:MathUtils.clamp((d-4.35)/.43,0,1);
    // Faster withdrawal than pickup. Maintain continuity at either end
    // even when a keyboard command skips most of the scroll deltas.
    u=MathUtils.damp(u,target,target<u?12:age>=0?4.8:4.2,dt);
    if(age<0)u=Math.min(u,target+.24*MathUtils.smoothstep(target,0,.34));
    const fade=1-MathUtils.smoothstep(d,.09,.56);
    const release=age<0?1:fade;
    state.phase=u;
    state.cross=MathUtils.smoothstep(u,.515,.962);
    state.height=MathUtils.smoothstep(u,.03,.43)*(1-MathUtils.smoothstep(age,.28,2.86))*release;
    state.flight=MathUtils.smoothstep(u,.04,.44)*(1-MathUtils.smoothstep(age,.12,1.68))*release;
    return state;
  }
  return {sample,clear};
}
