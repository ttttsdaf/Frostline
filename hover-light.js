export const modelHoverLightProfile = Object.freeze({
  riseSeconds: 1.012,
  decaySeconds: 1.328,
  edgeGainScale: .86,
  sideGainScale: .90,
  cavityGainScale: .43,
  cavityResponse: 3.2,
  cavityRadius: 1.18,
});

export function advanceHoverLight(current, target, deltaSeconds, profile) {
  const tau = target > current ? profile.riseSeconds : profile.decaySeconds;
  const next = target + (current - target) * Math.exp(-deltaSeconds / tau);
  return target === 0 && next < .003 ? 0 : Math.max(0, Math.min(1, next));
}
