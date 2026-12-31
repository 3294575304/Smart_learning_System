import type { AuthenticatedUser } from "@/services/auth/types";

type Query = Pick<URLSearchParams, "get">;

// The hint identifies which workspace a dual-role teacher came from. Only the
// server-provided grant can enable the management menu.
export function notificationNavigation(
  user: Pick<
    AuthenticatedUser,
    "role" | "accreditationManager" | "accreditationManagementOnly"
  >,
  pathname: string,
  params: Query,
) {
  const inNotifications =
    pathname === "/notifications" || pathname.startsWith("/notifications/");
  const sharedPage = inNotifications || pathname === "/teacher/settings";
  const inEvaluation =
    pathname === "/teacher/accreditation" ||
    pathname.startsWith("/teacher/accreditation/");
  const management =
    user.role === "TEACHER" &&
    user.accreditationManager === true &&
    (user.accreditationManagementOnly === true ||
      inEvaluation ||
      (sharedPage && params.get("from") === "accreditation"));
  const workspaceId = params.get("workspaceId");
  const cycleId = params.get("cycleId");
  const batch = new URLSearchParams();
  if (
    (inEvaluation ||
      (management && sharedPage) ||
      pathname.startsWith("/admin/accreditation/")) &&
    workspaceId &&
    cycleId &&
    workspaceId.length <= 100 &&
    cycleId.length <= 100
  ) {
    batch.set("workspaceId", workspaceId);
    batch.set("cycleId", cycleId);
  }
  const batchQuery = batch.size ? "?" + batch : "";
  if (management) batch.set("from", "accreditation");
  return {
    management,
    batchQuery,
    notificationQuery: management ? "?" + batch : "",
  };
}

export function managementIdentity(
  scope: "college" | "major",
  batchQuery = "",
) {
  const college = scope === "college";
  return {
    role: college ? "院级管理员" : "专业管理员",
    label: college ? "院级评价管理" : "专业评价管理",
    home: "/teacher/accreditation/home" + batchQuery,
    homeLabel: college ? "院级评价驾驶舱" : "专业总览",
  };
}
