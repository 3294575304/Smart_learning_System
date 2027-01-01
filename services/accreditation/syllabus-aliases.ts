import { matchCourseName } from "./helpers";
import type { Cycle, SyllabusEntry } from "./schemas";

/** Only reconcile headings explicitly confirmed for this batch. Repeated files
 * for the same spelling still go through the normal duplicate-course check. */
export function combineReviewedSyllabi(
  entries: SyllabusEntry[],
  cycle?: Cycle,
): SyllabusEntry[] {
  const merges =
    cycle?.courseNameReviews?.filter((r) => r.action === "merge") ?? [];
  if (!merges.length) return entries;
  const aliases = new Map(merges.map((r) => [r.from, r.to]));
  const names = [...new Set(merges.flatMap((r) => [r.from, r.to]))];
  const grouped = new Map<string, { entry: SyllabusEntry; name: string }[]>();
  entries.forEach((entry) => {
    const name = matchCourseName(entry.course, names).matched ?? entry.course;
    const course = aliases.get(name) ?? name;
    const group = grouped.get(course) ?? [];
    group.push({ entry, name });
    grouped.set(course, group);
  });
  const result: SyllabusEntry[] = [];
  for (const [course, group] of grouped) {
    const distinct = new Set(group.map((r) => r.name));
    if (
      !group.some((r) => aliases.has(r.name)) ||
      distinct.size !== group.length ||
      group.some(
        ({ entry }) =>
          new Set(entry.targets.map((t) => t.id)).size !== entry.targets.length,
      ) ||
      group.reduce((n, r) => n + r.entry.targets.length, 0) > 30
    ) {
      result.push(...group.map((r) => r.entry));
      continue;
    }
    // Keep numbering stable even if the same files are picked in reverse order.
    const points = cycle?.plan?.points ?? [];
    const rank = (name: string) => {
      const review = merges.find((r) => r.from === name || r.to === name);
      const refs = review?.from === name ? review.fromRefs : review?.toRefs;
      const pos = points.findIndex((p) =>
        refs?.some((ref) => ref.pointId === p.id),
      );
      return pos >= 0 ? pos : points.length + (aliases.has(name) ? 0 : 1);
    };
    group.sort(
      (a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name),
    );
    const reserved = new Set(
      group.flatMap((r) => r.entry.targets.map((t) => t.id)),
    );
    const used = new Set<string>();
    let next = 1;
    const targets = group.flatMap(({ entry }) =>
      entry.targets.map((target) => {
        let id = target.id;
        if (used.has(id)) {
          while (reserved.has("OBJ-" + next) || used.has("OBJ-" + next)) next++;
          id = "OBJ-" + next++;
        }
        used.add(id);
        return {
          ...target,
          id,
          originalCourse: target.originalCourse ?? entry.course,
          originalId: target.originalId ?? target.id,
          originalFile: target.originalFile ?? entry.file,
        };
      }),
    );
    result.push({ ...group[0].entry, course, targets });
  }
  return result;
}
