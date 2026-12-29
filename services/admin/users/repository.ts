import "server-only";

import { initialReceipt } from "@/services/auth/initial-credential";
import { Prisma, Role, UserStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import {
  ADMIN_MANAGED_ROLES,
  type AdminUserListQuery,
} from "@/services/admin/users/schemas";

const adminUserSelect = Prisma.validator<Prisma.UserSelect>()({
  id: true,
  email: true,
  username: true,
  mustChangePassword: true,
  initialCredential: { select: { userId: true } },
  collegeId: true,
  college: { select: { id: true, name: true } },
  role: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  profile: {
    select: {
      displayName: true,
      studentNo: true,
      teacherNo: true,
    },
  },
  _count: {
    select: {
      taughtClassrooms: true,
      classMemberships: true,
      createdQuestions: true,
      assignments: true,
      submissions: true,
      wrongQuestions: true,
      knowledgeMasteries: true,
      personalizedRecommendations: true,
      aiTutoringRecords: true,
    },
  },
});

export type AdminUserRecord = Prisma.UserGetPayload<{
  select: typeof adminUserSelect;
}>;

type DatabaseClient = typeof prisma | Prisma.TransactionClient;

export async function loadAdminUserPage(
  query: AdminUserListQuery,
  schoolId: string,
  managerIds?: string[],
): Promise<{
  total: number;
  records: AdminUserRecord[];
}> {
  if (managerIds && query.status === UserStatus.INACTIVE)
    return { total: 0, records: [] };
  const where: Prisma.UserWhereInput = {
    schoolId,
    deletedAt: null,
    role:
      query.role === "COLLEGE_ADMIN" || query.role === "MAJOR_ADMIN"
        ? Role.TEACHER
        : (query.role ?? { in: [...ADMIN_MANAGED_ROLES] }),
    ...(managerIds ? { id: { in: managerIds } } : {}),
    ...(query.keyword
      ? {
          OR: [
            { username: { contains: query.keyword, mode: "insensitive" } },
            {
              email: { contains: query.keyword, mode: "insensitive" },
            },
            {
              profile: {
                is: {
                  displayName: {
                    contains: query.keyword,
                    mode: "insensitive",
                  },
                },
              },
            },
            {
              profile: {
                is: {
                  studentNo: { contains: query.keyword, mode: "insensitive" },
                },
              },
            },
            {
              profile: {
                is: {
                  teacherNo: { contains: query.keyword, mode: "insensitive" },
                },
              },
            },
          ],
        }
      : {}),
    ...(managerIds
      ? { status: UserStatus.ACTIVE }
      : query.status
        ? { status: query.status }
        : {}),
  };
  const orderBy = {
    [query.sortBy]: query.sortOrder,
  } satisfies Prisma.UserOrderByWithRelationInput;

  const [total, records] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: adminUserSelect,
      orderBy: [orderBy, { id: query.sortOrder }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { total, records };
}

export function findAdminUserById(
  userId: string,
  schoolId: string,
  client: DatabaseClient = prisma,
): Promise<AdminUserRecord | null> {
  return client.user.findFirst({
    where: {
      id: userId,
      schoolId,
      deletedAt: null,
      role: { in: [...ADMIN_MANAGED_ROLES] },
    },
    select: adminUserSelect,
  });
}

export async function findUserWithEmail(
  client: DatabaseClient,
  email: string | null,
  excludeUserId?: string,
): Promise<{ id: string } | null> {
  if (!email) return null;
  return client.user.findFirst({
    where: {
      email: { equals: email, mode: "insensitive" },
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
    select: { id: true },
  });
}

/** 自选账号、学号与工号共用登录标识空间，避免同一字符串同时属于两个账号。 */
export async function findUserWithAccountIdentifier(
  client: DatabaseClient,
  identifier: string | null,
  excludeUserId?: string,
): Promise<{ id: string } | null> {
  if (!identifier) return null;
  return client.user.findFirst({
    where: {
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
      OR: [
        { username: identifier },
        { profile: { is: { studentNo: identifier } } },
        { profile: { is: { teacherNo: identifier } } },
      ],
    },
    select: { id: true },
  });
}

export async function createAdminManagedUser(
  transaction: Prisma.TransactionClient,
  input: {
    displayName: string;
    email: string | null;
    studentNo: string | null;
    teacherNo: string | null;
    passwordHash: string;
    password: string;
    role: Role;
    schoolId: string;
  },
): Promise<AdminUserRecord> {
  return transaction.user.create({
    data: {
      email: input.email,
      passwordHash: input.passwordHash,
      mustChangePassword: input.role !== Role.ADMIN,
      initialCredential:
        input.role === Role.ADMIN
          ? undefined
          : initialReceipt(input.password, input.passwordHash),
      role: input.role,
      status: UserStatus.ACTIVE,
      school: { connect: { id: input.schoolId } },
      profile: {
        create: {
          displayName: input.displayName,
          studentNo: input.studentNo,
          teacherNo: input.teacherNo,
        },
      },
    },
    select: adminUserSelect,
  });
}

export async function updateAdminManagedUser(
  transaction: Prisma.TransactionClient,
  userId: string,
  input: {
    username?: string;
    displayName?: string | null;
    email?: string | null;
    studentNo?: string | null;
    teacherNo?: string | null;
    collegeId?: string | null;
    role?: Role;
    schoolId?: string;
    status?: UserStatus;
  },
): Promise<AdminUserRecord> {
  return transaction.user.update({
    where: { id: userId },
    data: {
      ...(input.username ? { username: input.username } : {}),
      ...(input.email ? { email: input.email } : {}),
      ...(input.collegeId !== undefined
        ? {
            college: input.collegeId
              ? { connect: { id: input.collegeId } }
              : { disconnect: true },
          }
        : {}),
      ...(input.role
        ? {
            role: input.role,
            ...(input.schoolId
              ? { school: { connect: { id: input.schoolId } } }
              : {}),
          }
        : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.displayName ||
      input.studentNo !== undefined ||
      input.teacherNo !== undefined
        ? {
            profile: {
              upsert: {
                create: {
                  displayName: input.displayName ?? "",
                  studentNo: input.studentNo ?? null,
                  teacherNo: input.teacherNo ?? null,
                },
                update: {
                  ...(input.displayName
                    ? { displayName: input.displayName }
                    : {}),
                  ...(input.studentNo !== undefined
                    ? { studentNo: input.studentNo }
                    : {}),
                  ...(input.teacherNo !== undefined
                    ? { teacherNo: input.teacherNo }
                    : {}),
                },
              },
            },
          }
        : {}),
    },
    select: adminUserSelect,
  });
}

export function countActiveAdmins(
  transaction: Prisma.TransactionClient,
  schoolId: string,
): Promise<number> {
  return transaction.user.count({
    where: { role: Role.ADMIN, status: UserStatus.ACTIVE, schoolId },
  });
}

export async function deleteUserSessions(
  transaction: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await transaction.authSession.deleteMany({ where: { userId } });
}
