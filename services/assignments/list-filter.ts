import type { AssignmentListQuery } from "./schemas";
import type { AssignmentFilterStatus } from "./presentation";

export interface AssignmentFilterItem {
  id: string;
  title: string;
  category: string;
  classroomId: string;
  courseId: string | null;
  status: string;
  displayStatus: AssignmentFilterStatus;
  createdAt: number;
  publishedAt: number | null;
  dueAt: number | null;
  hasPendingSubmission: boolean;
}

export function assignmentListHref(query: AssignmentListQuery): string {
  const params = new URLSearchParams({
    section: query.section,
    page: String(query.page),
    pageSize: String(query.pageSize),
    sort: query.sort,
  });
  if (query.courseId) params.set("courseId", query.courseId);
  if (query.classroomId) params.set("classroomId", query.classroomId);
  if (query.category) params.set("category", query.category);
  if (query.status) params.set("status", query.status);
  if (query.keyword) params.set("keyword", query.keyword);
  if (query.pendingOnly) params.set("pendingOnly", "1");
  return `/teacher/assignments?${params}`;
}

export function needsGrading(
  item: Pick<AssignmentFilterItem, "status" | "hasPendingSubmission">,
) {
  return (
    !["DRAFT", "REVOKED"].includes(item.status) && item.hasPendingSubmission
  );
}

export function filterAssignmentItems<T extends AssignmentFilterItem>(
  items: T[],
  query: AssignmentListQuery,
): T[] {
  const keyword = query.keyword?.toLocaleLowerCase();
  const filtered = items.filter(
    (item) =>
      (!keyword || item.title.toLocaleLowerCase().includes(keyword)) &&
      (!query.courseId || item.courseId === query.courseId) &&
      (!query.classroomId || item.classroomId === query.classroomId) &&
      (!query.category || item.category === query.category) &&
      (!query.status ||
        (query.status === "PUBLISHED"
          ? item.status === "PUBLISHED"
          : item.displayStatus === query.status)) &&
      (!query.pendingOnly || needsGrading(item)),
  );
  const field =
    query.sort === "CREATED_DESC"
      ? "createdAt"
      : query.sort === "PUBLISHED_DESC"
        ? "publishedAt"
        : "dueAt";
  const direction = query.sort === "DUE_ASC" ? 1 : -1;
  return filtered.sort((left, right) => {
    const a = left[field];
    const b = right[field];
    // PostgreSQL puts null first for DESC and last for ASC.
    if (a === null && b !== null) return direction;
    if (b === null && a !== null) return -direction;
    const difference = a !== null && b !== null ? (a - b) * direction : 0;
    return difference || (left.id < right.id ? 1 : left.id > right.id ? -1 : 0);
  });
}
