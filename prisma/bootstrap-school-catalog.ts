import "dotenv/config";

import { PrismaClient } from "@prisma/client";

import { ensureSchoolCatalogDefaults } from "../services/schools/catalog";
import { DEFAULT_ADMIN_SCHOOL } from "../services/schools/constants";

const prisma = new PrismaClient();

/**
 * 保障新库可用：至少有一所学校，且每所学校都有课程模板与课程分类。
 *
 * 教师端建课的前置条件是 `templates.length > 0 && categories.length > 0`，
 * 而这两类数据只在 seed.ts 里初始化过。生产环境不能跑 seed（会写入演示
 * 学生与成绩，且 assertSafeSeedDatabase 会直接拒绝 production），所以单独
 * 提供这个最小初始化脚本。
 *
 * 幂等：已有数据时只补缺失项，不会覆盖管理员改过的模板名称。
 */
async function main(): Promise<void> {
  const schools = await prisma.school.findMany({
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });

  if (schools.length === 0) {
    const school = await prisma.school.upsert({
      where: { key: DEFAULT_ADMIN_SCHOOL.key },
      update: {},
      create: DEFAULT_ADMIN_SCHOOL,
    });
    await ensureSchoolCatalogDefaults(prisma, school.id);
    console.info(`已创建默认学校：${school.name}`);
    console.info("已初始化默认课程模板与课程分类");
    return;
  }

  for (const school of schools) {
    const [templates, categories] = await Promise.all([
      prisma.courseTemplate.count({ where: { schoolId: school.id } }),
      prisma.questionCourseCategory.count({ where: { schoolId: school.id } }),
    ]);

    if (templates > 0 && categories > 0) {
      console.info(
        `${school.name}：模板 ${templates} 个、分类 ${categories} 个，无需处理`,
      );
      continue;
    }

    await ensureSchoolCatalogDefaults(prisma, school.id);
    console.info(`${school.name}：已补齐默认课程模板与课程分类`);
  }
}

main()
  .catch((error: unknown) => {
    console.error("Failed to bootstrap school catalog", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
