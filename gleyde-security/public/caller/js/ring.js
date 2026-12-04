/* Progress rings (today's goal, the check grade). The fill is set on the next frame so the
   CSS transition sweeps it in; with reduced motion the transition is off and it just appears. */
export const RING = 2 * Math.PI * 52;

export function sweepRing(circle, fraction) {
  circle.style.strokeDashoffset = String(RING);
  requestAnimationFrame(() => requestAnimationFrame(() => { circle.style.strokeDashoffset = String(RING * (1 - fraction)); }));
}
