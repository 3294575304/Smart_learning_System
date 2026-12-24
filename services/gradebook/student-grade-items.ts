import { importedComponentSourceKey } from "./constants";

// A partial import overrides platform items only for the student it covers.
export function studentGradeItems<
  T extends {
    sourceKey?: string;
    entries: Array<{ studentId: string; revisions: Array<{ status: string }> }>;
  },
>(items: T[], componentId: string, studentId: string): T[] {
  const key = importedComponentSourceKey(componentId);
  const summary = items.find((item) => item.sourceKey === key);
  if (!summary) return items;
  const current = summary.entries.find((entry) => entry.studentId === studentId)
    ?.revisions[0];
  return current && current.status !== "NOT_ENTERED"
    ? [summary]
    : items.filter((item) => item !== summary);
}
