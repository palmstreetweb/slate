/** Click-through vs submissions. Null when there are no submissions yet. */
export function clickThroughPct(clicks: number, responses: number): number | null {
  if (!(responses > 0) || !(clicks >= 0)) return null;
  return Math.round((clicks / responses) * 100);
}
