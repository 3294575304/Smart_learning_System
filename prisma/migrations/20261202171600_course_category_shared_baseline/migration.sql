-- 多教师同校共用课程资产基线与溯源字段
-- 1. 扩展审计与站内通知枚举
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SHARED_COURSE_ASSET_IMPORTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SHARED_COURSE_ASSET_SYNCED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'COURSE_SHARED_ASSET_UPDATED';
ALTER TYPE "NotificationSourceType" ADD VALUE IF NOT EXISTS 'COURSE';

-- 2. 新增课程分类共享基线索引表
CREATE TABLE "CourseCategorySharedBaseline" (
    "id" TEXT NOT NULL,
    "questionCategoryId" TEXT NOT NULL,
    "schoolId" TEXT,
    "latestSyllabusStructureId" TEXT,
    "latestAssessmentSchemeId" TEXT,
    "latestKnowledgeGraphVersionId" TEXT,
    "syllabusUpdatedById" TEXT,
    "syllabusUpdatedAt" TIMESTAMP(3),
    "assessmentUpdatedById" TEXT,
    "assessmentUpdatedAt" TIMESTAMP(3),
    "graphUpdatedById" TEXT,
    "graphUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseCategorySharedBaseline_pkey" PRIMARY KEY ("id")
);

-- 3. 课程资产草稿与正式版新增可选溯源列（历史数据保持 NULL）
ALTER TABLE "CourseSyllabus" ADD COLUMN "sharedFromSyllabusId" TEXT;
ALTER TABLE "SyllabusParseDraft" ADD COLUMN "sharedFromStructureId" TEXT;
ALTER TABLE "PublishedSyllabusStructure" ADD COLUMN "sharedFromStructureId" TEXT;
ALTER TABLE "AssessmentSchemeDraft" ADD COLUMN "sharedFromSchemeId" TEXT;
ALTER TABLE "PublishedAssessmentScheme" ADD COLUMN "sharedFromSchemeId" TEXT;
ALTER TABLE "KnowledgeGraphDraft" ADD COLUMN "sharedFromGraphVersionId" TEXT;
ALTER TABLE "PublishedKnowledgeGraphVersion" ADD COLUMN "sharedFromGraphVersionId" TEXT;

-- 4. 索引与外键约束
CREATE UNIQUE INDEX "CourseCategorySharedBaseline_questionCategoryId_key" ON "CourseCategorySharedBaseline"("questionCategoryId");
CREATE INDEX "CourseCategorySharedBaseline_schoolId_idx" ON "CourseCategorySharedBaseline"("schoolId");
CREATE INDEX "CourseCategorySharedBaseline_latestSyllabusStructureId_idx" ON "CourseCategorySharedBaseline"("latestSyllabusStructureId");
CREATE INDEX "CourseCategorySharedBaseline_latestAssessmentSchemeId_idx" ON "CourseCategorySharedBaseline"("latestAssessmentSchemeId");
CREATE INDEX "CourseCategorySharedBaseline_latestKnowledgeGraphVersionId_idx" ON "CourseCategorySharedBaseline"("latestKnowledgeGraphVersionId");

ALTER TABLE "CourseCategorySharedBaseline" ADD CONSTRAINT "CourseCategorySharedBaseline_questionCategoryId_fkey" FOREIGN KEY ("questionCategoryId") REFERENCES "QuestionCourseCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseCategorySharedBaseline" ADD CONSTRAINT "CourseCategorySharedBaseline_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseCategorySharedBaseline" ADD CONSTRAINT "CourseCategorySharedBaseline_latestSyllabusStructureId_fkey" FOREIGN KEY ("latestSyllabusStructureId") REFERENCES "PublishedSyllabusStructure"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CourseCategorySharedBaseline" ADD CONSTRAINT "CourseCategorySharedBaseline_latestAssessmentSchemeId_fkey" FOREIGN KEY ("latestAssessmentSchemeId") REFERENCES "PublishedAssessmentScheme"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CourseCategorySharedBaseline" ADD CONSTRAINT "CourseCategorySharedBaseline_latestKnowledgeGraphVersionId_fkey" FOREIGN KEY ("latestKnowledgeGraphVersionId") REFERENCES "PublishedKnowledgeGraphVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CourseCategorySharedBaseline" ADD CONSTRAINT "CourseCategorySharedBaseline_syllabusUpdatedById_fkey" FOREIGN KEY ("syllabusUpdatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CourseCategorySharedBaseline" ADD CONSTRAINT "CourseCategorySharedBaseline_assessmentUpdatedById_fkey" FOREIGN KEY ("assessmentUpdatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CourseCategorySharedBaseline" ADD CONSTRAINT "CourseCategorySharedBaseline_graphUpdatedById_fkey" FOREIGN KEY ("graphUpdatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 5. 为存量已发布资产的同校课程分类回填最新共享基线指针（按 publishedAt 最新优先）
WITH latest_syllabus AS (
    SELECT DISTINCT ON (c."questionCategoryId")
        c."questionCategoryId",
        ps."id" AS "structureId",
        ps."publishedById" AS "updatedById",
        ps."publishedAt" AS "updatedAt"
    FROM "Course" c
    INNER JOIN "PublishedSyllabusStructure" ps
        ON ps."id" = c."currentPublishedSyllabusStructureId"
    WHERE c."status" <> 'ARCHIVED'
    ORDER BY c."questionCategoryId", ps."publishedAt" DESC, ps."id" DESC
),
latest_assessment AS (
    SELECT DISTINCT ON (c."questionCategoryId")
        c."questionCategoryId",
        pa."id" AS "schemeId",
        pa."publishedById" AS "updatedById",
        pa."publishedAt" AS "updatedAt"
    FROM "Course" c
    INNER JOIN "PublishedAssessmentScheme" pa
        ON pa."id" = c."currentPublishedAssessmentSchemeId"
    WHERE c."status" <> 'ARCHIVED'
    ORDER BY c."questionCategoryId", pa."publishedAt" DESC, pa."id" DESC
),
latest_graph AS (
    SELECT DISTINCT ON (c."questionCategoryId")
        c."questionCategoryId",
        pg."id" AS "graphVersionId",
        pg."publishedById" AS "updatedById",
        pg."publishedAt" AS "updatedAt"
    FROM "Course" c
    INNER JOIN "PublishedKnowledgeGraphVersion" pg
        ON pg."id" = c."currentPublishedKnowledgeGraphVersionId"
    WHERE c."status" <> 'ARCHIVED'
    ORDER BY c."questionCategoryId", pg."publishedAt" DESC, pg."id" DESC
)
INSERT INTO "CourseCategorySharedBaseline" (
    "id",
    "questionCategoryId",
    "schoolId",
    "latestSyllabusStructureId",
    "latestAssessmentSchemeId",
    "latestKnowledgeGraphVersionId",
    "syllabusUpdatedById",
    "syllabusUpdatedAt",
    "assessmentUpdatedById",
    "assessmentUpdatedAt",
    "graphUpdatedById",
    "graphUpdatedAt",
    "createdAt",
    "updatedAt"
)
SELECT
    'ccsb_' || substr(md5(cat."id"), 1, 20),
    cat."id",
    cat."schoolId",
    ls."structureId",
    la."schemeId",
    lg."graphVersionId",
    ls."updatedById",
    ls."updatedAt",
    la."updatedById",
    la."updatedAt",
    lg."updatedById",
    lg."updatedAt",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "QuestionCourseCategory" cat
LEFT JOIN latest_syllabus ls ON ls."questionCategoryId" = cat."id"
LEFT JOIN latest_assessment la ON la."questionCategoryId" = cat."id"
LEFT JOIN latest_graph lg ON lg."questionCategoryId" = cat."id"
WHERE cat."schoolId" IS NOT NULL
  AND (
    ls."structureId" IS NOT NULL
    OR la."schemeId" IS NOT NULL
    OR lg."graphVersionId" IS NOT NULL
  )
ON CONFLICT ("questionCategoryId") DO NOTHING;
