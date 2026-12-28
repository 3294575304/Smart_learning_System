import type { Role } from "@prisma/client";

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  role: Role;
  displayName: string | null;
  mustChangePassword: boolean;
  accreditationManager?: boolean;
  accreditationManagementOnly?: boolean;
  schoolName?: string | null;
  schoolLogoUrl?: string | null;
  schoolNameImageUrl?: string | null;
}
