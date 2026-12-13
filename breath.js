// Seconds, measured from idle lifts on the live public page (two sessions).
// Two passes: the outward sweep continues over the cap into the arch,
// then a narrower response returns through the middle of the west wall.
export const breathPeriod = 6.28;
function pulse(t, peak, attack, release) {
  const u = (t - peak) / (t < peak ? attack : release);
  return Math.abs(u) >= 1 ? 0 : (1-u*u)**2;
}

export function sampleBreath(b, phase) {
  const { x, z } = b.restCenter;
  const side = Math.max(-1,Math.min(1,(x + .20*z + .16) / 2.45));
  const scatter = b.weathering - .5;
  if (b.isArch) {
    const delay = (x - .68) * .19;
    const crest = pulse(phase,1.67+delay,.97,1.08);
    return (.345+.34*delay+.116*scatter) * crest
      + .21*pulse(phase,3.68+delay,.83,.62);
  }
  const level = b.course;
  const amplitude = [0,.107,.192,.206,.309,.532][level];
  const peak = 1.33 + .59*side + .070*(level-2) + .23*scatter + (level===5 ? .37*side : 0);
  // The ridge seam separates in stages. The half facing the door clears
  // last. The rear cap remains partially seated.
  const cap = level === 5;
  const capBias = x > -.20 ? .135 : -.136;
  const first = cap ? pulse(phase,peak+capBias,.81,.79) : pulse(phase,peak,.91,1);
  const returnWeight = [0,.052,.304,.213,.073,.038][level];
  const second = pulse(phase,3.24+.20*side-.19*scatter,1.22,1.21);
  return (amplitude * first*(1+.123*side)*(cap && z < 0 ? .69 : 1) + returnWeight * second * Math.exp(-((side+.34)**2)/.58)) * (1+.42*scatter);
}

