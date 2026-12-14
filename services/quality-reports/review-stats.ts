// Only return aggregate values, never the complete statistics snapshot.
export function reviewStats(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  function number(x: unknown) {
    return typeof x === "number" && Number.isFinite(x) ? x : null;
  }
  return {
    mean: number(v.mean),
    passRate: number(v.passRate),
    excellentRate: number(v.excellentRate),
    participantCount: number(v.participantCount),
  };
}
export type ReviewStats = NonNullable<ReturnType<typeof reviewStats>>;
