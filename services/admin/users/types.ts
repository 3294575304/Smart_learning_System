import type { UserStatus } from "@prisma/client";
import type { AdminManagedRole } from "@/services/admin/users/schemas";

export interface AdminUserRoleSummary {
  studentNo: string | null;
  teacherNo: string | null;
  taughtClassroomCount: number;
  classMembershipCount: number;
  submissionCount: number;
}

export type ManagerRole = "COLLEGE_ADMIN" | "MAJOR_ADMIN";

export interface AdminUserView {
  username: string | null;
  loginAccount: string | null;
  loginPath: "/admin-login" | "/login";
  managerRoles: ManagerRole[];
  mustChangePassword: boolean;
  canViewInitial: boolean;
  id: string;
  displayName: string | null;
  email: string | null;
  collegeId: string | null;
  collegeName: string | null;
  role: AdminManagedRole;
  status: UserStatus;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  summary: AdminUserRoleSummary;
}

export interface AdminUserPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AdminUserListResult {
  items: AdminUserView[];
  pagination: AdminUserPagination;
}

export interface RoleBoundRecordCounts {
  taughtClassrooms: number;
  assignments: number;
  createdQuestions: number;
  classMemberships: number;
  submissions: number;
  wrongQuestions: number;
  knowledgeMasteries: number;
  personalizedRecommendations: number;
  aiTutoringRecords: number;
}
