import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { prisma } from "../../../lib/prisma";
import { changeInitialPassword } from "../../../services/auth/change-password";
import {
  hashPasswordCore,
  verifyPasswordCore,
} from "../../../services/auth/password-core";
import {
  AuthorizationError,
  ResourceNotFoundError,
} from "../../../services/auth/policy";
import { generateTempPassword } from "../../../services/auth/temp-password";
import { operateSchoolAdmin } from "../../../services/super-admin/admin-operations";
import {
  adminOperationSchema,
  provisionAdminSchema,
  type AdminOperation,
} from "../../../services/super-admin/admin-operations-schemas";
import {
  createPartnerSchool,
  deleteSchoolAdmin,
  provisionSchoolAdmin,
} from "../../../services/super-admin/provisioning";
import { ProvisioningError } from "../../../services/super-admin/provisioning-errors";
import { assertIsolatedIntegrationEnvironment } from "../database";

assertIsolatedIntegrationEnvironment("SUPER_ADMIN_PROVISIONING_SCHEMA");
const context = {
  ipAddress: null,
  userAgent: "isolated-school-admin-operations",
};
const key = randomBytes(32).toString("hex");
const originalKey = process.env.INITIAL_CREDENTIAL_KEY;
const email = () => `admin-${randomUUID()}@example.invalid`;
let actor: string;
let fixtureHash: string;

before(async () => {
  process.env.INITIAL_CREDENTIAL_KEY = key;
  fixtureHash = await hashPasswordCore(generateTempPassword());
  actor = (
    await prisma.user.create({
      data: { role: "SUPER_ADMIN", email: email(), passwordHash: fixtureHash },
    })
  ).id;
});

after(async () => {
  if (originalKey === undefined) delete process.env.INITIAL_CREDENTIAL_KEY;
  else process.env.INITIAL_CREDENTIAL_KEY = originalKey;
  await prisma.$disconnect();
});

async function newSchool() {
  return (
    await createPartnerSchool(
      actor,
      { name: `合作学校${randomUUID()}`, provinceCode: "320000" },
      context,
    )
  ).id;
}
function invitation(schoolId: string, handoverFromId?: string) {
  return {
    schoolId,
    displayName: "受邀管理员",
    email: email(),
    handoverFromId,
  };
}
async function active(schoolId: string) {
  return (
    await prisma.user.create({
      data: {
        schoolId,
        role: "ADMIN",
        email: email(),
        passwordHash: fixtureHash,
      },
    })
  ).id;
}
const op = (id: string, command: AdminOperation) =>
  operateSchoolAdmin(actor, id, command, context);
const remove = (id: string) => deleteSchoolAdmin(actor, id, context);
const account = (id: string) =>
  prisma.user.findUniqueOrThrow({ where: { id } });
async function addSession(userId: string) {
  await prisma.authSession.create({
    data: {
      userId,
      tokenHash: randomBytes(32).toString("hex"),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
}
async function loginChange(id: string, currentPassword: string) {
  const password = generateTempPassword();
  await changeInitialPassword(id, {
    currentPassword,
    password,
    confirmPassword: password,
  });
}

test("管理员操作拒绝自定权限、未知参数、无版本的重置及模拟激活", () => {
  assert.equal(
    provisionAdminSchema.safeParse({
      ...invitation("school"),
      role: "SUPER_ADMIN",
    }).success,
    false,
  );
  for (const input of [
    { action: "reset" },
    { action: "activate" },
    { action: "reveal", password: "" },
    { action: "handover" },
    { action: "enable", replacementId: "x" },
  ]) {
    assert.equal(adminOperationSchema.safeParse(input).success, false);
  }
});

test("新建、查看、改密、重置、失效与审计均绑定当前账号，拒绝过期重置", async () => {
  const schoolId = await newSchool();
  const first = await provisionSchoolAdmin(
    actor,
    invitation(schoolId),
    context,
  );
  const { id } = first;
  assert.equal(first.retained, true);
  const receipt = await prisma.initialCredential.findUniqueOrThrow({
    where: { userId: id },
  });
  assert.equal(receipt.envelope.includes(first.password), false);
  const view = await op(id, { action: "reveal" });
  assert.ok("password" in view && view.password === first.password);
  await loginChange(id, first.password);
  assert.equal(
    await prisma.initialCredential.count({ where: { userId: id } }),
    0,
  );
  await assert.rejects(op(id, { action: "reveal" }), ProvisioningError);
  const ownChange = await prisma.auditLog.findFirstOrThrow({
    where: {
      actorId: id,
      targetType: "USER",
      targetId: id,
      action: "USER_UPDATED",
    },
  });
  assert.deepEqual(ownChange.afterData, { schoolId, role: "ADMIN" });

  const updatedAt = (await account(id)).updatedAt.toISOString();
  await addSession(id);
  const reset = await op(id, { action: "reset", updatedAt });
  assert.ok(
    "password" in reset && reset.retained && reset.password !== first.password,
  );
  const locked = await account(id);
  assert.equal(locked.mustChangePassword, true);
  assert.ok(locked.passwordChangedAt);
  assert.ok(await verifyPasswordCore(reset.password, locked.passwordHash));
  await assert.rejects(
    op(id, { action: "reset", updatedAt }),
    ProvisioningError,
  );
  await assert.rejects(remove(id), ProvisioningError);
  assert.equal(await prisma.authSession.count({ where: { userId: id } }), 0);
  const temp = await op(id, { action: "reveal" });
  assert.ok("password" in temp && temp.password === reset.password);
  await loginChange(id, reset.password);
  await assert.rejects(op(id, { action: "reveal" }), ProvisioningError);
  const records = await prisma.auditLog.findMany({
    where: { targetId: { in: [id, schoolId] } },
  });
  assert.equal(
    records.filter((row) => row.summary.startsWith("查看")).length,
    2,
  );
  const serialized = JSON.stringify(records);
  for (const secret of [
    first.password,
    reset.password,
    locked.passwordHash,
    receipt.envelope,
  ]) {
    assert.equal(serialized.includes(secret), false);
  }
});

test("未配置密钥时单次交付，重置清除旧凭据，不影响首次改密", async () => {
  const schoolId = await newSchool();
  const original = await provisionSchoolAdmin(
    actor,
    invitation(schoolId),
    context,
  );
  delete process.env.INITIAL_CREDENTIAL_KEY;
  try {
    const next = await provisionSchoolAdmin(
      actor,
      invitation(schoolId),
      context,
    );
    assert.equal(next.retained, false);
    await assert.rejects(op(next.id, { action: "reveal" }), ProvisioningError);
    await loginChange(next.id, next.password);
    const reset = await op(original.id, {
      action: "reset",
      updatedAt: (await account(original.id)).updatedAt.toISOString(),
    });
    assert.ok("password" in reset && !reset.retained);
    assert.equal((await account(original.id)).passwordChangedAt, null);
    assert.equal(
      await prisma.initialCredential.count({ where: { userId: original.id } }),
      0,
    );
    await loginChange(original.id, reset.password);
  } finally {
    process.env.INITIAL_CREDENTIAL_KEY = key;
  }
});

test("接任人须同校、已激活且已启用，交接清理旧会话和交接标记", async () => {
  const schoolId = await newSchool(),
    otherId = await newSchool();
  const source = await active(schoolId),
    outside = await active(otherId);
  const handover = (replacementId: string) =>
    op(source, { action: "handover", replacementId });
  await addSession(source);
  for (const id of [source, outside, actor])
    await assert.rejects(handover(id), ProvisioningError);
  await assert.rejects(
    provisionSchoolAdmin(actor, invitation(schoolId, outside), context),
    ProvisioningError,
  );
  const incoming = await provisionSchoolAdmin(
    actor,
    invitation(schoolId, source),
    context,
  );
  const { id } = incoming;
  assert.equal((await account(id)).handoverFromId, source);
  await assert.rejects(
    provisionSchoolAdmin(actor, invitation(schoolId, source), context),
    ProvisioningError,
  );
  await assert.rejects(handover(id), ProvisioningError);
  await assert.rejects(op(source, { action: "disable" }), ProvisioningError);
  await assert.rejects(remove(source), ProvisioningError);
  assert.equal((await account(source)).status, "ACTIVE");
  assert.equal(
    await prisma.authSession.count({ where: { userId: source } }),
    1,
  );
  await loginChange(id, incoming.password);
  await assert.rejects(
    provisionSchoolAdmin(actor, invitation(schoolId, id), context),
    ProvisioningError,
  );
  await assert.rejects(
    op(id, { action: "handover", replacementId: source }),
    ProvisioningError,
  );
  await handover(id);
  assert.equal((await account(source)).status, "INACTIVE");
  assert.equal((await account(id)).handoverFromId, null);
  assert.equal((await account(id)).status, "ACTIVE");
  assert.equal(
    await prisma.authSession.count({ where: { userId: source } }),
    0,
  );
  await assert.rejects(handover(id), ProvisioningError);
  await assert.rejects(remove(id), ProvisioningError);
  await op(source, { action: "enable" });
  await assert.rejects(op(source, { action: "enable" }), ProvisioningError);
  await op(id, { action: "disable" });
  await assert.rejects(handover(id), ProvisioningError);
  await assert.rejects(op(id, { action: "reveal" }), ProvisioningError);
  await remove(id);
  await assert.rejects(op(id, { action: "enable" }), ResourceNotFoundError);
});

test("并发停用与删除串行保护已激活的最后一位管理员", async () => {
  const schoolId = await newSchool();
  const one = await active(schoolId),
    two = await active(schoolId);
  const results = await Promise.allSettled([
    op(one, { action: "disable" }),
    remove(two),
  ]);
  assert.equal(results.filter((row) => row.status === "fulfilled").length, 1);
  assert.ok(
    results.some(
      (row) =>
        row.status === "rejected" && row.reason instanceof ProvisioningError,
    ),
  );
  assert.equal(
    await prisma.user.count({
      where: {
        schoolId,
        role: "ADMIN",
        deletedAt: null,
        status: "ACTIVE",
        mustChangePassword: false,
      },
    }),
    1,
  );
});

test("拒绝非超级管理员、错误角色目标、已暂停学校，撤销邀请会清除密文", async () => {
  const schoolId = await newSchool(),
    legacy = await active(schoolId);
  const invited = await provisionSchoolAdmin(
    actor,
    invitation(schoolId, legacy),
    context,
  );
  for (const userData of [
    { role: "SUPER_ADMIN" as const, deletedAt: new Date() },
    { role: "SUPER_ADMIN" as const, mustChangePassword: true },
    { role: "TEACHER" as const, schoolId },
  ]) {
    const { id } = await prisma.user.create({
      data: { ...userData, passwordHash: fixtureHash },
    });
    await assert.rejects(
      operateSchoolAdmin(id, invited.id, { action: "reveal" }, context),
      AuthorizationError,
    );
    await assert.rejects(op(id, { action: "disable" }), ResourceNotFoundError);
  }
  await assert.rejects(
    operateSchoolAdmin(legacy, invited.id, { action: "reveal" }, context),
    AuthorizationError,
  );
  await prisma.school.update({
    where: { id: schoolId },
    data: { pausedAt: new Date() },
  });
  await assert.rejects(op(invited.id, { action: "reveal" }), ProvisioningError);
  await assert.rejects(
    provisionSchoolAdmin(actor, invitation(schoolId), context),
    ProvisioningError,
  );
  await assert.rejects(remove(invited.id), ProvisioningError);
  await prisma.school.update({
    where: { id: schoolId },
    data: { pausedAt: null },
  });
  await remove(invited.id);
  assert.equal((await account(invited.id)).handoverFromId, null);
  assert.equal(
    await prisma.initialCredential.count({ where: { userId: invited.id } }),
    0,
  );
});
