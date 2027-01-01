export interface WorkbenchSchool {
  id: string;
  name: string;
  provinceCode: string | null;
  createdAt: string;
  pausedAt: string | null;
  teacherCount: number;
  studentCount: number;
  adminCount: number;
  boundUsers: number;
  courseCount: number;
  classroomCount: number;
  collegeCount: number;
  majorCount: number;
}

export interface WorkbenchAdmin {
  id: string;
  displayName: string;
  email: string | null;
  status: "ACTIVE" | "INACTIVE";
  schoolId: string | null;
  mustChangePassword: boolean;
  hasCredential: boolean;
  passwordChangedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  handoverFromId: string | null;
}

export interface WorkbenchData {
  schools: WorkbenchSchool[];
  admins: WorkbenchAdmin[];
  updatedAt: string;
}

export interface WorkbenchPage {
  page: number;
  totalPages: number;
  total: number;
  items: {
    id: string;
    title: string;
    subtitle: string;
    at: string | null;
  }[];
}
