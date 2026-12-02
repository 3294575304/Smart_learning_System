import { NotificationType } from "@prisma/client";
import type { NotificationListItem } from "@/services/notifications/types";

export function notificationDetailsHref(
  item: Pick<NotificationListItem, "id" | "type" | "action">,
): string {
  return (
    taskNotificationHref(item) ??
    `/notifications/${encodeURIComponent(item.id)}`
  );
}

export function taskNotificationHref(
  item: Pick<NotificationListItem, "type" | "action">,
): string | null {
  const isAssignmentNotification =
    item.type === "ASSIGNMENT_PUBLISHED" ||
    item.type === "ASSIGNMENT_DUE_SOON" ||
    item.type === "ASSIGNMENT_GRADED" ||
    item.type === "ASSIGNMENT_REVOKED";
  if (isAssignmentNotification && item.action?.kind === "LINK") {
    return item.action.href;
  }
  if (isAssignmentNotification && item.action?.kind === "START_ASSIGNMENT") {
    const params = new URLSearchParams({
      classroomId: item.action.classroomId,
    });
    if (item.action.courseId) params.set("courseId", item.action.courseId);
    return `/student/assignments/${encodeURIComponent(item.action.assignmentId)}?${params}`;
  }
  return null;
}

export function formatUnreadBadge(count: number): string | null {
  const safeCount = Math.max(0, Math.trunc(count));
  if (safeCount === 0) return null;
  return safeCount > 99 ? "99+" : String(safeCount);
}

export function resolveNotificationDestination(
  type: NotificationType,
  actionUrl: string | null,
): string | null {
  if (
    actionUrl &&
    (!actionUrl.startsWith("/") ||
      actionUrl.startsWith("//") ||
      actionUrl.includes("\\") ||
      /[\u0000-\u001f\u007f]/u.test(actionUrl))
  )
    return null;
  switch (type) {
    case NotificationType.ASSIGNMENT_PUBLISHED:
    case NotificationType.ASSIGNMENT_DUE_SOON:
      return "/student/assignments";
    case NotificationType.COURSE_SURVEY_PUBLISHED:
      return "/student/surveys";
    default:
      return actionUrl;
  }
}
