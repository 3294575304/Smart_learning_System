import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import {
  AuditAction,
  AuditTargetType,
  ClassroomStatus,
  CourseFileKind,
  CourseStatus,
  PrismaClient,
  StudentImportBatchStatus,
} from "@prisma/client";

import {
  createAdminCourseTemplate,
  createTeacherCourse,
  deleteTeacherCourse,
  getTeacherCourse,
  linkTeacherClassroomToCourse,
  listTeacherCourses,
  listTeacherCourseTemplates,
  setAdminCourseTemplateActive,
  updateAdminCourseTemplate,
  updateTeacherCourse,
  unlinkTeacherClassroomFromCourse,
} from "@/services/courses/service";
import { ensureTestQuestionCategory } from "@/tests/helpers/question-course-category";
import { createPublishedGraphFixture } from "@/tests/helpers/teaching-graph-fixture";
import { getTeacherCourseContentCoverage } from "@/services/courses/content-coverage";
import { getGraphQuestionCoverage } from "@/services/question-graph-bindings/service";
import {
  deriveConceptObjectiveLinks,
  getCourseObjectiveMap,
  reviewConceptObjectiveLink,
} from "@/services/learner-profiles/concept-objectives";
const prisma = new PrismaClient();

test("知识点推断预览按正式版本统计并保护人工确认", async () => {
  const [teacher, template] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { email: "teacher@example.com" } }),
    prisma.courseTemplate.findFirstOrThrow(),
  ]);
  const category = await ensureTestQuestionCategory(prisma, teacher.id);
  const course = await prisma.course.create({
    data: {
      teacherId: teacher.id,
      templateId: template.id,
      questionCategoryId: category.id,
      name: "目标映射预览测试",
      courseNo: `MAP-${randomBytes(4).toString("hex")}`,
      term: "2026-2027-1",
    },
  });
  const concepts = await Promise.all(
    Array.from({ length: 6 }, (_, index) =>
      prisma.knowledgeGraphConcept.create({
        data: { courseId: course.id, stableKey: `concept-${index}` },
      }),
    ),
  );
  const fixture = await createPublishedGraphFixture(course.id, teacher.id);
  const version = await fixture.publishVersion(
    1,
    concepts.map(({ id }) => id),
  );
  await prisma.publishedKnowledgeGraphNode.update({
    where: { id: version.nodes[5]?.id },
    data: { nodeType: "CHAPTER" },
  });
  const syllabusStructureId = version.sourceSyllabusStructureId;
  await prisma.publishedSyllabusStructure.update({
    where: { id: syllabusStructureId },
    data: {
      structureJson: {
        objectives: [
          { code: "O1", title: "目标一" },
          { code: "O2", title: "目标二" },
        ],
      },
    },
  });
  await prisma.course.update({
    where: { id: course.id },
    data: { currentPublishedSyllabusStructureId: syllabusStructureId },
  });
  const questions = await Promise.all(
    [1, 2, 3].map((number) =>
      prisma.question.create({
        data: {
          creatorId: teacher.id,
          questionCategoryId: category.id,
          title: `目标预览题 ${number}`,
          content: "判断题",
          explanation: "测试",
          type: "TRUE_FALSE",
          correctBoolean: true,
          status: "ACTIVE",
        },
      }),
    ),
  );
  for (const [index, question] of questions.entries()) {
    await prisma.questionCourseObjective.createMany({
      data: (index < 2 ? ["O1", "O2"] : ["O2"]).map((objectiveCode) => ({
        questionId: question.id,
        courseId: course.id,
        syllabusStructureId,
        objectiveCode,
        source: "TEACHER",
      })),
    });
    await prisma.questionKnowledgeGraphBindingSet.create({
      data: {
        questionId: question.id,
        courseId: course.id,
        bindings: {
          create: (index < 2 ? version.nodes : version.nodes.slice(0, 1)).map(
            (node) => ({
              questionId: question.id,
              courseId: course.id,
              conceptId: node.conceptId,
              sourceGraphVersionId: version.id,
              sourceNodeId: node.id,
              createdById: teacher.id,
              bindingType: "SECONDARY",
            }),
          ),
        },
      },
    });
  }
  const view = await getCourseObjectiveMap(teacher.id, course.id);
  assert.ok(view.preview);
  assert.equal(view.preview.additions.length, 10);
  assert.equal(view.preview.overlapping.length, 5);
  assert.equal(
    await prisma.conceptObjectiveLink.count({ where: { courseId: course.id } }),
    0,
  );
  assert.equal(
    await deriveConceptObjectiveLinks(
      teacher.id,
      course.id,
      view.preview.token,
    ),
    true,
  );
  assert.equal(
    await deriveConceptObjectiveLinks(
      teacher.id,
      course.id,
      view.preview.token,
    ),
    false,
  );
  const saved = await getCourseObjectiveMap(teacher.id, course.id);
  const link = saved.objectives
    .find((objective) => objective.code === "O1")
    ?.links.find((item) => item.conceptId === version.nodes[0]?.conceptId);
  assert.ok(link);
  assert.equal(link.support, 2 / 3);
  await reviewConceptObjectiveLink({
    teacherId: teacher.id,
    courseId: course.id,
    linkId: link.id,
    action: "confirm",
  });
  assert.equal(
    (
      await prisma.conceptObjectiveLink.findUniqueOrThrow({
        where: { id: link.id },
      })
    ).confidence.toNumber(),
    0.6667,
  );
});

test("覆盖自检区分未绑题、已绑题无证据与仍有有效证据", async () => {
  const [teacher, student, template] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { email: "teacher@example.com" } }),
    prisma.user.findUniqueOrThrow({ where: { email: "student@example.com" } }),
    prisma.courseTemplate.findFirstOrThrow(),
  ]);
  const category = await ensureTestQuestionCategory(prisma, teacher.id);
  const course = await prisma.course.create({
    data: {
      name: "覆盖自检测试",
      courseNo: `COVERAGE-${randomBytes(4).toString("hex")}`,
      term: "2026-2027-1",
      teacherId: teacher.id,
      templateId: template.id,
      questionCategoryId: category.id,
    },
  });
  const concepts = await Promise.all(
    ["unbound", "withdrawn", "evidenced"].map((stableKey) =>
      prisma.knowledgeGraphConcept.create({
        data: { courseId: course.id, stableKey },
      }),
    ),
  );
  const fixture = await createPublishedGraphFixture(course.id, teacher.id);
  const version = await fixture.publishVersion(
    1,
    concepts.map(({ id }) => id),
  );
  const [unboundNode] = version.nodes;
  if (!unboundNode) throw new Error("发布图谱缺少知识点节点");
  const question = await prisma.question.create({
    data: {
      creatorId: teacher.id,
      questionCategoryId: category.id,
      title: "覆盖自检用题",
      content: "选择真或假。",
      explanation: "测试解析",
      status: "ACTIVE",
      type: "TRUE_FALSE",
      correctBoolean: true,
    },
  });
  const boundNodes = version.nodes.slice(1);
  await prisma.questionKnowledgeGraphBindingSet.create({
    data: {
      questionId: question.id,
      courseId: course.id,
      bindings: {
        create: boundNodes.map((node, index) => ({
          questionId: question.id,
          courseId: course.id,
          conceptId: node.conceptId,
          sourceGraphVersionId: version.id,
          sourceNodeId: node.id,
          bindingType: index === 0 ? "PRIMARY" : "SECONDARY",
          createdById: teacher.id,
        })),
      },
    },
  });
  /*
   * 归档题目必须被排除在覆盖之外。修复前「内容覆盖自检」按 ACTIVE 过滤、
   * 「知识图谱题库覆盖」只过滤 deletedAt，同一条归档题会让两页给出不同数字。
   */
  const archived = await prisma.question.create({
    data: {
      creatorId: teacher.id,
      questionCategoryId: category.id,
      title: "已归档的覆盖自检用题",
      content: "选择真或假。",
      explanation: "测试解析",
      status: "ARCHIVED",
      type: "TRUE_FALSE",
      correctBoolean: true,
    },
  });
  await prisma.questionKnowledgeGraphBindingSet.create({
    data: {
      questionId: archived.id,
      courseId: course.id,
      bindings: {
        create: [
          {
            questionId: archived.id,
            courseId: course.id,
            conceptId: unboundNode.conceptId,
            sourceGraphVersionId: version.id,
            sourceNodeId: unboundNode.id,
            bindingType: "PRIMARY",
            createdById: teacher.id,
          },
        ],
      },
    },
  });
  const evidence = (conceptId: string) => ({
    conceptId,
    evidenceCount: 1,
    distinctAnswerCount: 1,
    earnedPoints: 1,
    availablePoints: 1,
    masteryScore: 100,
    level: "MASTERED" as const,
    firstEvidenceAt: new Date(),
    lastEvidenceAt: new Date(),
  });
  await prisma.studentCourseConceptMasteryState.create({
    data: {
      courseId: course.id,
      studentId: student.id,
      revisions: {
        create: [
          {
            revisionNumber: 1,
            inputFingerprint: "a".repeat(64),
            calculationRuleVersion: "concept-mastery-v1",
            entries: {
              create: boundNodes.map((node) => evidence(node.conceptId)),
            },
          },
          {
            revisionNumber: 2,
            inputFingerprint: "b".repeat(64),
            calculationRuleVersion: "concept-mastery-v1",
            entries: {
              create: boundNodes
                .slice(1)
                .map((node) => evidence(node.conceptId)),
            },
          },
        ],
      },
    },
  });
  const coverage = await getTeacherCourseContentCoverage(teacher.id, course.id);
  assert.deepEqual(
    coverage.gaps.map((row) => row.conceptId),
    [concepts[0]?.id],
  );
  assert.deepEqual(
    coverage.pointsWithoutEvidence.map((row) => row.conceptId),
    [concepts[1]?.id],
  );
  assert.equal(coverage.totals.boundConceptCount, 2);
  assert.equal(coverage.totals.evidencedConceptCount, 1);

  /*
   * 口径一致性回归：同一门课在「内容覆盖自检」与「知识图谱题库覆盖」
   * 必须给出同一个"有题"结论。修复前前者按 ACTIVE 过滤、后者只过滤
   * deletedAt，归档题会让两页数字不同。
   */
  const graphCoverage = await getGraphQuestionCoverage(teacher.id, course.id);
  const graphBoundCount = graphCoverage.points.filter(
    (point) => point.questionCount > 0,
  ).length;
  assert.equal(
    graphBoundCount,
    coverage.totals.boundConceptCount,
    "两处覆盖统计必须给出同一个「有题」数量",
  );
  assert.deepEqual(
    graphCoverage.points
      .filter((point) => point.questionCount === 0)
      .map((point) => point.conceptId),
    coverage.gaps.map((row) => row.conceptId),
    "两处覆盖统计必须给出同一批未绑题知识点",
  );
  // 归档题不计入覆盖：3 个知识点中只有 2 个被启用题目绑定。
  assert.equal(graphBoundCount, 2);
});

const auditContext = {
  ipAddress: "127.0.0.1",
  userAgent: "course-service-test",
};

process.on("exit", () => {
  void prisma.$disconnect();
});

test("课程模板可以创建、编辑、停用和重新启用", async () => {
  const suffix = randomBytes(4).toString("hex");
  const templateCode = `it-course-template-${suffix}`;
  const template = await prisma.user.findUniqueOrThrow({
    where: { email: "admin@example.com" },
    select: { id: true },
  });

  const created = await createAdminCourseTemplate(
    template.id,
    {
      code: templateCode,
      name: "测试课程模板",
      description: "模板说明",
      version: "1.0",
      coverKey: "science",
    },
    auditContext,
  );
  assert.equal(created.code, templateCode);
  assert.equal(created.isActive, true);
  assert.equal(created.isBuiltin, false);

  const updated = await updateAdminCourseTemplate(
    template.id,
    created.id,
    {
      name: "测试课程模板（更新）",
      description: "更新后的说明",
      version: "1.1",
    },
    auditContext,
  );
  assert.equal(updated.name, "测试课程模板（更新）");
  assert.equal(updated.version, "1.1");

  const disabled = await setAdminCourseTemplateActive(
    template.id,
    created.id,
    false,
    auditContext,
  );
  assert.equal(disabled.isActive, false);

  const activeTemplatesAfterDisable = await listTeacherCourseTemplates(
    template.id,
  );
  assert.equal(
    activeTemplatesAfterDisable.some((item) => item.id === created.id),
    false,
  );

  const reenabled = await setAdminCourseTemplateActive(
    template.id,
    created.id,
    true,
    auditContext,
  );
  assert.equal(reenabled.isActive, true);
  assert.equal(
    (await listTeacherCourseTemplates(template.id)).some(
      (item) => item.id === created.id,
    ),
    true,
  );

  await prisma.auditLog.deleteMany({
    where: { targetId: created.id },
  });
  await prisma.courseTemplate.delete({
    where: { id: created.id },
  });
});

test("教师课程可以按模板创建、避免重复并关联班级", async () => {
  const suffix = randomBytes(4).toString("hex");
  const [teacher, teacherTwo] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { email: "teacher@example.com" },
      select: { id: true },
    }),
    prisma.user.findUniqueOrThrow({
      where: { email: "teacher2@example.com" },
      select: { id: true },
    }),
  ]);
  const pythonTemplate = (await listTeacherCourseTemplates(teacher.id)).find(
    (template) => template.code === "python-programming-v1",
  );
  assert.ok(pythonTemplate);
  const questionCategory = await ensureTestQuestionCategory(prisma, teacher.id);

  const courseNo = `IT-COURSE-${suffix.toUpperCase()}`;
  const created = await createTeacherCourse(
    teacher.id,
    {
      templateId: pythonTemplate.id,
      questionCategoryId: questionCategory.id,
      courseNo,
      term: "2026-2027-1",
      name: "课程服务测试",
      description: "课程说明",
    },
    auditContext,
  );
  assert.equal(created.courseNo, courseNo);
  assert.equal(created.status, CourseStatus.ACTIVE);
  assert.equal(created.classroomCount, 0);

  await assert.rejects(
    () =>
      createTeacherCourse(
        teacher.id,
        {
          templateId: pythonTemplate.id,
          questionCategoryId: questionCategory.id,
          courseNo,
          term: "2026-2027-1",
          name: "课程服务测试重复",
          description: "重复课程",
        },
        auditContext,
      ),
    /同一教师在同一学期下已经存在相同课程号的课程/u,
  );

  const classroom = await prisma.classroom.create({
    data: {
      teacherId: teacher.id,
      joinCode: `ITCOURSE${suffix.toUpperCase()}`,
      name: "课程服务关联班级",
      description: "用于课程服务测试",
      status: ClassroomStatus.ACTIVE,
      allowStudentLeave: true,
    },
    select: { id: true },
  });

  const linked = await linkTeacherClassroomToCourse(
    teacher.id,
    created.id,
    classroom.id,
    auditContext,
  );
  assert.equal(linked.linkedClassrooms.length, 1);
  assert.equal(linked.linkedClassrooms[0]?.id, classroom.id);
  assert.equal(
    linked.classrooms.find((item) => item.id === classroom.id)?.currentCourse
      ?.id,
    created.id,
  );

  const updated = await updateTeacherCourse(
    teacher.id,
    created.id,
    {
      questionCategoryId: questionCategory.id,
      courseNo,
      term: "2026-2027-1",
      name: "课程服务测试（更新）",
      description: "更新后的课程说明",
    },
    auditContext,
  );
  assert.equal(updated.name, "课程服务测试（更新）");
  assert.equal(updated.linkedClassrooms.length, 1);

  const fetched = await getTeacherCourse(teacher.id, created.id);
  assert.equal(fetched.linkedClassrooms.length, 1);
  assert.equal(fetched.activeClassroomCount, 1);

  const unlinked = await unlinkTeacherClassroomFromCourse(
    teacher.id,
    created.id,
    classroom.id,
    auditContext,
  );
  assert.equal(unlinked.linkedClassrooms.length, 0);
  assert.equal(
    (await getTeacherCourse(teacher.id, created.id)).classrooms.find(
      (item) => item.id === classroom.id,
    )?.currentCourse,
    null,
  );

  await assert.rejects(
    () => getTeacherCourse(teacherTwo.id, created.id),
    /课程不存在/u,
  );

  await prisma.classroom.delete({ where: { id: classroom.id } });
  await prisma.auditLog.deleteMany({
    where: { targetId: created.id },
  });
  await prisma.course.delete({ where: { id: created.id } });
});

test("教师可以软删除课程并保留班级、名单、文件、成员和账号", async () => {
  const suffix = randomBytes(4).toString("hex");
  const [teacher, student, template] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { email: "teacher@example.com" },
      select: { id: true },
    }),
    prisma.user.findUniqueOrThrow({
      where: { email: "student@example.com" },
      select: { id: true },
    }),
    prisma.courseTemplate.findFirstOrThrow({
      where: { code: "python-programming-v1" },
      select: { id: true },
    }),
  ]);
  const course = await prisma.course.create({
    data: {
      questionCategory: {
        connectOrCreate: {
          where: {
            id: "test-category-automated-test-category",
          },
          create: {
            id: "test-category-automated-test-category",
            name: "自动化测试课程分类",
            normalizedName: "automated-test-category",
          },
        },
      },
      template: { connect: { id: template.id } },
      teacher: { connect: { id: teacher.id } },
      courseNo: `DELETE-${suffix.toUpperCase()}`,
      term: "2026-2027-1",
      name: "待删除空草稿课程",
      status: CourseStatus.DRAFT,
    },
  });
  const classroom = await prisma.classroom.create({
    data: {
      teacherId: teacher.id,
      courseId: course.id,
      joinCode: `DELETE${suffix.toUpperCase()}`,
      name: "删除课程保留班级",
      status: ClassroomStatus.ACTIVE,
      memberships: {
        create: {
          studentId: student.id,
        },
      },
    },
    select: { id: true },
  });
  const courseFile = await prisma.courseFileVersion.create({
    data: {
      courseId: course.id,
      uploadedById: teacher.id,
      fileKind: CourseFileKind.IMPORT_SOURCE,
      fileKey: "student-roster",
      title: "学生名单",
      originalFileName: "students.xlsx",
      storageKey: `course/${course.id}/students.xlsx`,
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sizeBytes: 128,
      checksumSha256: "a".repeat(64),
    },
  });
  const batch = await prisma.studentImportBatch.create({
    data: {
      courseId: course.id,
      classroomId: classroom.id,
      createdById: teacher.id,
      sourceFileVersionId: courseFile.id,
      status: StudentImportBatchStatus.PREVIEW_READY,
      idempotencyKey: `delete-preview-${suffix}`,
      sourceFileName: "students.xlsx",
      sourceFileChecksum: "a".repeat(64),
      sourceFileMimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sourceFileSizeBytes: 128,
      mappingConfig: {},
      rows: {
        create: {
          rowNumber: 1,
          rowKey: `delete-row-${suffix}`,
          sourceRow: {},
          academicTerm: "2026-2027-1",
          courseNo: course.courseNo,
          studentNo: `S${suffix}`,
          studentName: "预览学生",
          className: classroom.id,
        },
      },
    },
  });
  const syllabus = await prisma.courseSyllabus.create({
    data: {
      courseId: course.id,
      uploadedById: teacher.id,
      originalName: "syllabus.pdf",
      mimeType: "application/pdf",
      sizeBytes: 64,
      storageKey: `course-syllabi/${course.id}.pdf`,
    },
  });

  const result = await deleteTeacherCourse(teacher.id, course.id, auditContext);
  assert.equal(result.id, course.id);
  assert.equal(
    (await listTeacherCourses(teacher.id)).some(
      (item) => item.id === course.id,
    ),
    false,
  );
  assert.equal(
    await prisma.studentImportBatch.count({ where: { id: batch.id } }),
    1,
  );
  assert.equal(
    await prisma.courseFileVersion.count({ where: { id: courseFile.id } }),
    1,
  );
  assert.equal(
    await prisma.courseSyllabus.count({ where: { id: syllabus.id } }),
    1,
  );

  const deletedCourse = await prisma.course.findUniqueOrThrow({
    where: { id: course.id },
    select: { status: true, archivedAt: true },
  });
  assert.equal(deletedCourse.status, CourseStatus.ARCHIVED);
  assert.ok(deletedCourse.archivedAt);

  const replacementCourse = await prisma.course.create({
    data: {
      questionCategory: {
        connectOrCreate: {
          where: {
            id: "test-category-automated-test-category",
          },
          create: {
            id: "test-category-automated-test-category",
            name: "自动化测试课程分类",
            normalizedName: "automated-test-category",
          },
        },
      },
      template: { connect: { id: template.id } },
      teacher: { connect: { id: teacher.id } },
      courseNo: course.courseNo,
      term: course.term,
      name: "删除后重建课程",
      status: CourseStatus.ACTIVE,
    },
  });

  const preservedClassroom = await prisma.classroom.findUniqueOrThrow({
    where: { id: classroom.id },
    select: {
      courseId: true,
      status: true,
      completedAt: true,
      joinCodeExpiresAt: true,
      memberships: {
        where: { studentId: student.id },
        select: { id: true },
      },
    },
  });
  assert.equal(preservedClassroom.courseId, course.id);
  assert.equal(preservedClassroom.status, ClassroomStatus.COMPLETED);
  assert.ok(preservedClassroom.completedAt);
  assert.ok(preservedClassroom.joinCodeExpiresAt);
  assert.equal(preservedClassroom.memberships.length, 1);
  assert.equal(result.autoCompletedClassroomCount, 1);
  assert.equal(
    await prisma.user.count({
      where: { id: { in: [teacher.id, student.id] } },
    }),
    2,
  );

  const audit = await prisma.auditLog.findFirstOrThrow({
    where: {
      action: AuditAction.COURSE_DELETED,
      targetType: AuditTargetType.COURSE,
      targetId: course.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.match(audit.summary, /待删除空草稿课程/u);
  assert.equal(
    (audit.beforeData as { teacherId?: string } | null)?.teacherId,
    teacher.id,
  );

  await prisma.auditLog.delete({ where: { id: audit.id } });
  await prisma.studentImportRow.deleteMany({ where: { batchId: batch.id } });
  await prisma.studentImportBatch.delete({ where: { id: batch.id } });
  await prisma.courseFileVersion.delete({ where: { id: courseFile.id } });
  await prisma.courseSyllabus.delete({ where: { id: syllabus.id } });
  await prisma.classMembership.deleteMany({
    where: { classroomId: classroom.id },
  });
  await prisma.classroom.delete({ where: { id: classroom.id } });
  await prisma.course.delete({ where: { id: replacementCourse.id } });
  await prisma.course.delete({ where: { id: course.id } });
});

test("课程可在已有正式教学数据时删除，跨教师访问受限且审计异常完整回滚", async () => {
  const suffix = randomBytes(4).toString("hex");
  const [teacher, teacherTwo, template] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { email: "teacher@example.com" },
      select: { id: true },
    }),
    prisma.user.findUniqueOrThrow({
      where: { email: "teacher2@example.com" },
      select: { id: true },
    }),
    prisma.courseTemplate.findFirstOrThrow({
      where: { code: "python-programming-v1" },
      select: { id: true },
    }),
  ]);
  const createDraft = (label: string) =>
    prisma.course.create({
      data: {
        questionCategory: {
          connectOrCreate: {
            where: {
              id: "test-category-automated-test-category",
            },
            create: {
              id: "test-category-automated-test-category",
              name: "自动化测试课程分类",
              normalizedName: "automated-test-category",
            },
          },
        },
        template: { connect: { id: template.id } },
        teacher: { connect: { id: teacher.id } },
        courseNo: `DELETE-${label}-${suffix.toUpperCase()}`,
        term: "2026-2027-1",
        name: `删除测试-${label}`,
        status: CourseStatus.DRAFT,
      },
    });

  const protectedCourse = await createDraft("FORMAL");
  const protectedClassroom = await prisma.classroom.create({
    data: {
      teacherId: teacher.id,
      courseId: protectedCourse.id,
      joinCode: `FORMAL${suffix.toUpperCase()}`,
      name: "已有正式教学数据",
    },
  });
  const assignment = await prisma.assignment.create({
    data: {
      classroomId: protectedClassroom.id,
      teacherId: teacher.id,
      title: "已发布作业",
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });

  await assert.rejects(
    () => deleteTeacherCourse(teacherTwo.id, protectedCourse.id, auditContext),
    /课程不存在/u,
  );
  await deleteTeacherCourse(teacher.id, protectedCourse.id, auditContext);
  const archivedCourse = await prisma.course.findUniqueOrThrow({
    where: { id: protectedCourse.id },
    select: { status: true, archivedAt: true },
  });
  assert.equal(archivedCourse.status, CourseStatus.ARCHIVED);
  assert.ok(archivedCourse.archivedAt);
  assert.equal(
    await prisma.assignment.count({ where: { id: assignment.id } }),
    1,
  );
  assert.equal(
    (
      await prisma.classroom.findUniqueOrThrow({
        where: { id: protectedClassroom.id },
        select: { courseId: true },
      })
    ).courseId,
    protectedCourse.id,
  );
  await assert.rejects(
    () =>
      deleteTeacherCourse(
        teacher.id,
        "cm12345678901234567890123",
        auditContext,
      ),
    /课程不存在/u,
  );

  const rollbackCourse = await createDraft("ROLLBACK");
  const rollbackClassroom = await prisma.classroom.create({
    data: {
      teacherId: teacher.id,
      courseId: rollbackCourse.id,
      joinCode: `ROLLBACK${suffix.toUpperCase()}`,
      name: "事务回滚班级",
    },
  });
  await assert.rejects(
    () =>
      deleteTeacherCourse(teacher.id, rollbackCourse.id, auditContext, {
        writeAuditLog: async () => {
          throw new Error("simulated audit database failure");
        },
      }),
    /simulated audit database failure/u,
  );
  assert.equal(
    (
      await prisma.course.findUniqueOrThrow({
        where: { id: rollbackCourse.id },
        select: { status: true, archivedAt: true },
      })
    ).status,
    CourseStatus.DRAFT,
  );
  assert.equal(
    (
      await prisma.classroom.findUniqueOrThrow({
        where: { id: rollbackClassroom.id },
        select: { courseId: true },
      })
    ).courseId,
    rollbackCourse.id,
  );

  await prisma.assignment.delete({ where: { id: assignment.id } });
  await prisma.auditLog.deleteMany({
    where: { targetId: protectedCourse.id },
  });
  await prisma.classroom.deleteMany({
    where: { id: { in: [protectedClassroom.id, rollbackClassroom.id] } },
  });
  await prisma.course.deleteMany({
    where: { id: { in: [protectedCourse.id, rollbackCourse.id] } },
  });
});

test("课程删除不清理已上传文件", async () => {
  const suffix = randomBytes(4).toString("hex");
  const [teacher, template] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { email: "teacher@example.com" },
      select: { id: true },
    }),
    prisma.courseTemplate.findFirstOrThrow({
      where: { code: "python-programming-v1" },
      select: { id: true },
    }),
  ]);
  const course = await prisma.course.create({
    data: {
      questionCategory: {
        connectOrCreate: {
          where: {
            id: "test-category-automated-test-category",
          },
          create: {
            id: "test-category-automated-test-category",
            name: "自动化测试课程分类",
            normalizedName: "automated-test-category",
          },
        },
      },
      template: { connect: { id: template.id } },
      teacher: { connect: { id: teacher.id } },
      courseNo: `DELETE-FILE-${suffix.toUpperCase()}`,
      term: "2026-2027-1",
      name: "文件清理失败草稿",
      status: CourseStatus.DRAFT,
    },
  });
  await prisma.courseSyllabus.create({
    data: {
      courseId: course.id,
      uploadedById: teacher.id,
      originalName: "cleanup-failure.pdf",
      mimeType: "application/pdf",
      sizeBytes: 64,
      storageKey: `course-syllabi/cleanup-failure-${suffix}.pdf`,
    },
  });
  const result = await deleteTeacherCourse(teacher.id, course.id, auditContext);

  assert.equal(result.id, course.id);
  assert.equal(
    (
      await prisma.course.findUniqueOrThrow({
        where: { id: course.id },
        select: { status: true },
      })
    ).status,
    CourseStatus.ARCHIVED,
  );
  const preservedSyllabus = await prisma.courseSyllabus.findFirstOrThrow({
    where: { courseId: course.id },
  });
  assert.match(preservedSyllabus.storageKey, /cleanup-failure/u);

  await prisma.auditLog.deleteMany({ where: { targetId: course.id } });
  await prisma.courseSyllabus.deleteMany({ where: { courseId: course.id } });
  await prisma.course.delete({ where: { id: course.id } });
});

test("课程软删除保留已执行的空导入批次", async () => {
  const suffix = randomBytes(4).toString("hex");
  const [teacher, template] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { email: "teacher@example.com" },
      select: { id: true },
    }),
    prisma.courseTemplate.findFirstOrThrow({
      where: { code: "python-programming-v1" },
      select: { id: true },
    }),
  ]);
  const course = await prisma.course.create({
    data: {
      questionCategory: {
        connectOrCreate: {
          where: {
            id: "test-category-automated-test-category",
          },
          create: {
            id: "test-category-automated-test-category",
            name: "自动化测试课程分类",
            normalizedName: "automated-test-category",
          },
        },
      },
      template: { connect: { id: template.id } },
      teacher: { connect: { id: teacher.id } },
      courseNo: `EMPTY-IMPORT-${suffix.toUpperCase()}`,
      term: "2026-2027-1",
      name: "空导入批次删除测试",
    },
  });
  const file = await prisma.courseFileVersion.create({
    data: {
      courseId: course.id,
      uploadedById: teacher.id,
      fileKind: CourseFileKind.IMPORT_SOURCE,
      fileKey: "empty-import",
      title: "空名单",
      originalFileName: "empty.xlsx",
      storageKey: `empty-import/${suffix}.xlsx`,
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sizeBytes: 1,
      checksumSha256: suffix.padEnd(64, "0"),
    },
  });
  await prisma.studentImportBatch.create({
    data: {
      courseId: course.id,
      createdById: teacher.id,
      sourceFileVersionId: file.id,
      status: StudentImportBatchStatus.SUCCEEDED,
      idempotencyKey: `empty-${suffix}`,
      sourceFileName: "empty.xlsx",
      sourceFileChecksum: suffix.padEnd(64, "0"),
      sourceFileMimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sourceFileSizeBytes: 1,
      mappingConfig: {},
      importedRows: 0,
    },
  });
  await deleteTeacherCourse(teacher.id, course.id, auditContext);
  assert.equal(
    (
      await prisma.course.findUniqueOrThrow({
        where: { id: course.id },
        select: { status: true },
      })
    ).status,
    CourseStatus.ARCHIVED,
  );
  assert.equal(
    await prisma.studentImportBatch.count({ where: { courseId: course.id } }),
    1,
  );
  await prisma.auditLog.deleteMany({ where: { targetId: course.id } });
  await prisma.studentImportBatch.deleteMany({
    where: { courseId: course.id },
  });
  await prisma.courseFileVersion.delete({ where: { id: file.id } });
  await prisma.course.delete({ where: { id: course.id } });
});
