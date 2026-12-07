export interface ObjectiveScopePoint {
  conceptId: string;
  code: string;
  name: string;
  objectiveCodes: readonly string[];
}

export function mappedObjectiveCodes(
  points: readonly Pick<ObjectiveScopePoint, "objectiveCodes">[],
) {
  return [...new Set(points.flatMap((point) => point.objectiveCodes))];
}

export function conflictingObjectiveCodes(
  codes: readonly string[],
  mapped: readonly string[],
) {
  return mapped.length ? codes.filter((code) => !mapped.includes(code)) : [];
}

export function matchImportObjectivePoint<T extends ObjectiveScopePoint>(
  text: string,
  points: readonly T[],
) {
  const normalized = text.normalize("NFKC").toLowerCase();
  const tokens = new Set(normalized.match(/[a-z0-9][a-z0-9_-]*/g));
  const byCode = points.filter(({ code }) =>
    tokens.has(code.normalize("NFKC").toLowerCase()),
  );
  const matches = byCode.length
    ? byCode
    : points.filter(({ name }) => {
        const label = name.normalize("NFKC").trim().toLowerCase();
        return /\p{Script=Han}/u.test(label)
          ? label.length >= 3 && normalized.includes(label)
          : label.length >= 4 && tokens.has(label);
      });
  return matches.length === 1 ? matches[0] : undefined;
}
