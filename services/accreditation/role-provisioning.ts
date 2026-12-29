import "server-only";

import crypto from "node:crypto";
import {
  AuditAction,
  AuditTargetType,
  Prisma,
  Role,
  UserStatus,
} from "@prisma/client";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { hashPasswordCore } from "@/services/auth/password-core";
import type { AuthenticatedUser } from "@/services/auth/types";
import { requireUserSchoolId } from "@/services/schools/tenant";
import {
  parseSpreadsheetWorkbook,
  parsedRowValues,
} from "@/services/student-imports/spreadsheet-parser";
import { findSystemConfig } from "@/services/system-config/repository";
import { resolveSystemConfigValues } from "@/services/system-config/values";
import { validGrant } from "./access";
import { AccreditationError } from "./errors";

export const createTieredAccountSchema = z.object({
  kind: z.enum(["COLLEGE_ADMIN", "COLLEGE_TEACHER", "MAJOR_ADMIN"]),
  collegeId: z.string().trim().min(1, "请选择所属学院"),
  workspaceId: z.string().trim().optional(),
  username: z
    .string()
    .trim()
    .min(2, "账号至少 2 位")
    .max(50, "账号不超过 50 位")
    .refine((v) => !v.includes("@"), "账号不能包含 @"),
  displayName: z.string().trim().min(2, "姓名至少 2 个字").max(50),
  teacherNo: z.string().trim().max(50).optional(),
  email: z.string().trim().email("邮箱格式不正确").optional().or(z.literal("")),
  reason: z.string().trim().min(1, "请填写创建说明").max(500).default("分级管理员创建账号"),
});

export type CreateTieredAccountInput = z.infer<typeof createTieredAccountSchema>;

export interface CreatedAccountCredential {
  userId: string;
  username: string;
  displayName: string;
  teacherNo: string | null;
  tempPassword: string;
  roleLabel: string;
  collegeName: string;
  workspaceName?: string;
}

function generateTempPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const pick = (pool: string, count: number) =>
    Array.from({ length: count }, () => pool[crypto.randomInt(pool.length)]).join("");
  return `${pick(upper, 3)}${pick(lower, 4)}@${pick(digits, 4)}`;
}

function latestRosterIds(audit: Prisma.JsonValue): string[] {
  if (!Array.isArray(audit)) return [];
  const record = [...audit]
    .reverse()
    .find(
      (x) =>
        x &&
        typeof x === "object" &&
        !Array.isArray(x) &&
        (x as { action?: string }).action === "roster",
    ) as { userIds?: string[] } | undefined;
  return record?.userIds ?? [];
}

function appendRosterAudit(
  audit: Prisma.JsonValue,
  actorId: string,
  addedUserIds: string[],
  reason: string,
): Prisma.InputJsonValue {
  const prev = Array.isArray(audit) ? audit : [];
  const nextIds = Array.from(new Set([...latestRosterIds(audit), ...addedUserIds]));
  return [
    ...prev,
    {
      action: "roster",
      by: actorId,
      at: new Date().toISOString(),
      reason,
      userIds: nextIds,
    },
  ] as Prisma.InputJsonValue;
}

export async function createTieredAccount(
  actor: AuthenticatedUser,
  rawInput: CreateTieredAccountInput,
): Promise<CreatedAccountCredential> {
  const input = createTieredAccountSchema.parse(rawInput);
  const normalizedUsername = input.username.trim().toUpperCase();
  const normalizedTeacherNo = input.teacherNo?.trim() || null;
  const normalizedEmail = input.email?.trim().toLowerCase() || null;
  const tempPassword = generateTempPassword();
  const passwordHash = await hashPasswordCore(tempPassword);

  return prisma.$transaction(async (tx) => {
    const schoolId = await requireUserSchoolId(actor.id, tx);

    const college = await tx.accreditationCollege.findFirst({
      where: { id: input.collegeId, schoolId },
      select: {
        id: true,
        name: true,
        managerIds: true,
        audit: true,
      },
    });
    if (!college) {
      throw new AccreditationError("所属学院不存在", 404);
    }

    const isSchoolAdmin = actor.role === Role.ADMIN;
    const hasCollegeGrant =
      actor.role === Role.TEACHER && college.managerIds.includes(actor.id);
    if (hasCollegeGrant && !validGrant(college.audit)) {
      throw new AccreditationError(
        "您的院级管理员授权已到期，请联系校级管理员续期后再操作",
        403,
      );
    }
    const isCollegeAdminOfTarget =
      hasCollegeGrant && validGrant(college.audit);

    // 严格分级权限边界检查 + P0-10 校级建号治理策略校验
    if (input.kind === "COLLEGE_ADMIN") {
      if (!isSchoolAdmin) {
        throw new AccreditationError("仅校级管理员可创建独立院级管理员账号", 403);
      }
    } else {
      if (!isSchoolAdmin && !isCollegeAdminOfTarget) {
        throw new AccreditationError("无权跨学院创建本院教师或专业管理员账号", 403);
      }
      if (!isSchoolAdmin) {
        const cfg = resolveSystemConfigValues(await findSystemConfig(tx));
        if (cfg.accreditationAccountPolicy === "SCHOOL_ONLY") {
          throw new AccreditationError(
            "当前学校已启用「校级集中建号」策略，院级不可直接创建账号，请联系校级管理员统一办理",
            403,
          );
        }
        if (
          cfg.accreditationAccountPolicy === "HYBRID" &&
          input.kind === "MAJOR_ADMIN"
        ) {
          throw new AccreditationError(
            "当前学校已启用「混合治理」策略，专业管理员建号须由校级管理员执行",
            403,
          );
        }
      }
    }

    let targetWorkspace: { id: string; name: string; managerIds: string[] } | null =
      null;
    if (input.kind === "MAJOR_ADMIN") {
      if (!input.workspaceId) {
        throw new AccreditationError("创建专业管理员必须指定所属专业", 422);
      }
      targetWorkspace = await tx.accreditationWorkspace.findFirst({
        where: { id: input.workspaceId, collegeId: college.id },
        select: { id: true, name: true, managerIds: true },
      });
      if (!targetWorkspace) {
        throw new AccreditationError("目标专业不存在或不属于当前学院", 404);
      }
    }

    // 查重：账号 / 工号 / 邮箱唯一性
    const conflict = await tx.user.findFirst({
      where: {
        OR: [
          { username: { equals: normalizedUsername, mode: "insensitive" } },
          ...(normalizedEmail
            ? [{ email: { equals: normalizedEmail, mode: "insensitive" as const } }]
            : []),
          ...(normalizedTeacherNo
            ? [{ profile: { teacherNo: normalizedTeacherNo } }]
            : []),
        ],
      },
      select: { id: true, username: true },
    });
    if (conflict) {
      throw new AccreditationError(
        `账号、邮箱或工号已被占用（${normalizedUsername}）`,
        409,
      );
    }

    const created = await tx.user.create({
      data: {
        username: normalizedUsername,
        email: normalizedEmail,
        passwordHash,
        role: Role.TEACHER,
        status: UserStatus.ACTIVE,
        schoolId,
        collegeId: college.id,
        mustChangePassword: true,
        profile: {
          create: {
            displayName: input.displayName,
            teacherNo: normalizedTeacherNo,
          },
        },
      },
      select: { id: true },
    });

    // 同步加入学院教师库及对应管理授权
    if (input.kind === "COLLEGE_ADMIN") {
      await tx.accreditationCollege.update({
        where: { id: college.id },
        data: {
          managerIds: Array.from(new Set([...college.managerIds, created.id])),
          audit: appendRosterAudit(
            college.audit,
            actor.id,
            [created.id],
            `校级创建院级管理员：${input.displayName}`,
          ),
        },
      });
    } else if (input.kind === "COLLEGE_TEACHER") {
      await tx.accreditationCollege.update({
        where: { id: college.id },
        data: {
          audit: appendRosterAudit(
            college.audit,
            actor.id,
            [created.id],
            `创建本院教师：${input.displayName}`,
          ),
        },
      });
    } else if (input.kind === "MAJOR_ADMIN" && targetWorkspace) {
      await tx.accreditationCollege.update({
        where: { id: college.id },
        data: {
          audit: appendRosterAudit(
            college.audit,
            actor.id,
            [created.id],
            `创建专业管理员（${targetWorkspace.name}）：${input.displayName}`,
          ),
        },
      });
      await tx.accreditationWorkspace.update({
        where: { id: targetWorkspace.id },
        data: {
          managerIds: Array.from(
            new Set([...targetWorkspace.managerIds, created.id]),
          ),
        },
      });
    }

    const roleLabel =
      input.kind === "COLLEGE_ADMIN"
        ? "院级管理员"
        : input.kind === "MAJOR_ADMIN"
          ? "专业管理员"
          : "本院教师";

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: AuditAction.USER_CREATED,
        targetType: AuditTargetType.USER,
        targetId: created.id,
        summary: `分级创建${roleLabel}「${input.displayName}（${normalizedUsername}）」归属「${college.name}${targetWorkspace ? ` / ${targetWorkspace.name}` : ""}」`,
        afterData: {
          username: normalizedUsername,
          displayName: input.displayName,
          collegeId: college.id,
          workspaceId: targetWorkspace?.id ?? null,
          kind: input.kind,
        },
      },
    });

    return {
      userId: created.id,
      username: normalizedUsername,
      displayName: input.displayName,
      teacherNo: normalizedTeacherNo,
      tempPassword,
      roleLabel,
      collegeName: college.name,
      workspaceName: targetWorkspace?.name,
    };
  });
}

export async function batchImportCollegeTeachersFromFile(
  actor: AuthenticatedUser,
  collegeId: string,
  buffer: Buffer,
  fileName: string,
): Promise<{
  collegeName: string;
  created: CreatedAccountCredential[];
  skipped: Array<{ row: number; username: string; displayName: string; reason: string }>;
}> {
  const extMatch = fileName.toLowerCase().match(/\.(xlsx|xls|csv)$/u);
  if (!extMatch) {
    throw new AccreditationError("请上传 Excel (.xlsx/.xls) 或 CSV 教师名单文件", 422);
  }
  const ext = extMatch[1] as "xlsx" | "xls" | "csv";
  const workbook = parseSpreadsheetWorkbook(ext, buffer);
  const sheet = workbook.sheets[0];
  if (!sheet || sheet.rows.length < 2) {
    throw new AccreditationError("文件内容为空，至少需要表头与 1 行教师数据", 422);
  }

  const header = parsedRowValues(sheet.rows[0]!).map((h) => h.trim());
  const usernameCol = header.findIndex((h) => /账号|用户名|工号|username/iu.test(h));
  const nameCol = header.findIndex((h) => /姓名|名称|name/iu.test(h));
  const teacherNoCol = header.findIndex((h) => /工号|编号|teacherNo/iu.test(h));
  const emailCol = header.findIndex((h) => /邮箱|email/iu.test(h));

  if (usernameCol < 0 || nameCol < 0) {
    throw new AccreditationError(
      "表头需包含「账号」（或工号）与「姓名」列，请先下载模板核对",
      422,
    );
  }

  const parsedRows: Array<{
    row: number;
    username: string;
    displayName: string;
    teacherNo: string | null;
    email: string | null;
  }> = [];

  for (let r = 1; r < sheet.rows.length; r++) {
    const cells = parsedRowValues(sheet.rows[r]!);
    const username = (cells[usernameCol] ?? "").trim().toUpperCase();
    const displayName = (cells[nameCol] ?? "").trim();
    if (!username && !displayName) continue;
    const teacherNo =
      teacherNoCol >= 0 ? (cells[teacherNoCol] ?? "").trim() || null : null;
    const email =
      emailCol >= 0 ? (cells[emailCol] ?? "").trim().toLowerCase() || null : null;
    parsedRows.push({ row: r + 1, username, displayName, teacherNo, email });
  }

  if (parsedRows.length === 0) {
    throw new AccreditationError("未解析到有效教师行", 422);
  }
  if (parsedRows.length > 500) {
    throw new AccreditationError("单次批量导入最多支持 500 名教师", 422);
  }

  // 预先并行生成密码哈希（避免事务内 CPU 耗时过长）
  const prepared = await Promise.all(
    parsedRows.map(async (item) => {
      const tempPassword = generateTempPassword();
      const passwordHash = await hashPasswordCore(tempPassword);
      return { ...item, tempPassword, passwordHash };
    }),
  );

  return prisma.$transaction(async (tx) => {
    const schoolId = await requireUserSchoolId(actor.id, tx);
    const college = await tx.accreditationCollege.findFirst({
      where: { id: collegeId, schoolId },
      select: { id: true, name: true, managerIds: true, audit: true },
    });
    if (!college) {
      throw new AccreditationError("目标学院不存在", 404);
    }

    const isSchoolAdmin = actor.role === Role.ADMIN;
    const hasCollegeGrant =
      actor.role === Role.TEACHER && college.managerIds.includes(actor.id);
    if (hasCollegeGrant && !validGrant(college.audit)) {
      throw new AccreditationError(
        "您的院级管理员授权已到期，请联系校级管理员续期后再操作",
        403,
      );
    }
    const isCollegeAdminOfTarget =
      hasCollegeGrant && validGrant(college.audit);
    if (!isSchoolAdmin && !isCollegeAdminOfTarget) {
      throw new AccreditationError("仅校级管理员或本院管理员可批量导入本院教师", 403);
    }
    if (!isSchoolAdmin) {
      const cfg = resolveSystemConfigValues(await findSystemConfig(tx));
      if (
        cfg.accreditationAccountPolicy === "SCHOOL_ONLY" ||
        cfg.accreditationAccountPolicy === "HYBRID"
      ) {
        throw new AccreditationError(
          "当前学校建号治理策略要求批量导入教师须由校级管理员执行",
          403,
        );
      }
    }

    const existingUsers = await tx.user.findMany({
      where: {
        OR: [
          { username: { in: prepared.map((p) => p.username) } },
          {
            email: {
              in: prepared.map((p) => p.email).filter((e): e is string => Boolean(e)),
            },
          },
          {
            profile: {
              teacherNo: {
                in: prepared
                  .map((p) => p.teacherNo)
                  .filter((t): t is string => Boolean(t)),
              },
            },
          },
        ],
      },
      select: {
        username: true,
        email: true,
        profile: { select: { teacherNo: true } },
      },
    });

    const usedUsernames = new Set(
      existingUsers.map((u) => (u.username ?? "").toUpperCase()).filter(Boolean),
    );
    const usedEmails = new Set(
      existingUsers.map((u) => (u.email ?? "").toLowerCase()).filter(Boolean),
    );
    const usedTeacherNos = new Set(
      existingUsers.map((u) => u.profile?.teacherNo ?? "").filter(Boolean),
    );

    const created: CreatedAccountCredential[] = [];
    const skipped: Array<{
      row: number;
      username: string;
      displayName: string;
      reason: string;
    }> = [];

    for (const item of prepared) {
      if (!item.username || item.username.length < 2 || item.username.includes("@")) {
        skipped.push({
          row: item.row,
          username: item.username,
          displayName: item.displayName,
          reason: "账号格式无效（需 ≥ 2 位且不含 @）",
        });
        continue;
      }
      if (!item.displayName || item.displayName.length < 2) {
        skipped.push({
          row: item.row,
          username: item.username,
          displayName: item.displayName,
          reason: "姓名至少 2 个字符",
        });
        continue;
      }
      if (usedUsernames.has(item.username)) {
        skipped.push({
          row: item.row,
          username: item.username,
          displayName: item.displayName,
          reason: "账号已存在",
        });
        continue;
      }
      if (item.email && usedEmails.has(item.email)) {
        skipped.push({
          row: item.row,
          username: item.username,
          displayName: item.displayName,
          reason: "邮箱已被占用",
        });
        continue;
      }
      if (item.teacherNo && usedTeacherNos.has(item.teacherNo)) {
        skipped.push({
          row: item.row,
          username: item.username,
          displayName: item.displayName,
          reason: "工号已被占用",
        });
        continue;
      }

      const userRow = await tx.user.create({
        data: {
          username: item.username,
          email: item.email,
          passwordHash: item.passwordHash,
          role: Role.TEACHER,
          status: UserStatus.ACTIVE,
          schoolId,
          collegeId: college.id,
          mustChangePassword: true,
          profile: {
            create: {
              displayName: item.displayName,
              teacherNo: item.teacherNo,
            },
          },
        },
        select: { id: true },
      });

      usedUsernames.add(item.username);
      if (item.email) usedEmails.add(item.email);
      if (item.teacherNo) usedTeacherNos.add(item.teacherNo);

      created.push({
        userId: userRow.id,
        username: item.username,
        displayName: item.displayName,
        teacherNo: item.teacherNo,
        tempPassword: item.tempPassword,
        roleLabel: "本院教师",
        collegeName: college.name,
      });
    }

    if (created.length > 0) {
      await tx.accreditationCollege.update({
        where: { id: college.id },
        data: {
          audit: appendRosterAudit(
            college.audit,
            actor.id,
            created.map((c) => c.userId),
            `批量导入本院教师 ${created.length} 名（${fileName}）`,
          ),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: AuditAction.USER_CREATED,
          targetType: AuditTargetType.USER,
          targetId: college.id,
          summary: `批量导入「${college.name}」教师 ${created.length} 名（跳过 ${skipped.length} 条）`,
          afterData: {
            collegeId: college.id,
            createdCount: created.length,
            skippedCount: skipped.length,
            fileName,
          },
        },
      });
    }

    return { collegeName: college.name, created, skipped };
  });
}
