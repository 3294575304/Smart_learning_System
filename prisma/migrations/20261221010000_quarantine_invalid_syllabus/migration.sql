BEGIN;
ALTER TABLE "CourseSyllabus" ADD COLUMN "quarantinedAt" TIMESTAMP(3);
-- Preserve originals, reviews and version sequence. Only isolate an unpublished,
-- unchanged copy from a differently named archived course in the same category.
UPDATE "CourseSyllabus" dst SET "quarantinedAt" = CURRENT_TIMESTAMP
FROM "CourseSyllabus" src, "Course" old, "Course" target
WHERE dst."sharedFromSyllabusId" = src.id AND old.id = src."courseId"
  AND target.id = dst."courseId" AND old.status = 'ARCHIVED'
  AND old."questionCategoryId" = target."questionCategoryId"
  AND lower(trim(old.name)) <> lower(trim(target.name))
  AND EXISTS (SELECT 1 FROM "SyllabusReviewRevision" rev JOIN "AuditLog" log ON log."targetId"=rev.id
    WHERE rev."syllabusId"=dst.id AND log."userAgent"='system:shared-baseline-auto-preload'
    AND log."targetType"='SYLLABUS_REVIEW' AND log.action='SHARED_COURSE_ASSET_IMPORTED')
  AND src."checksumSha256" = dst."checksumSha256"
  AND target."currentPublishedSyllabusStructureId" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "PublishedSyllabusStructure" pub WHERE pub."syllabusId"=dst.id)
  AND (SELECT count(*) FROM "SyllabusReviewRevision" rev WHERE rev."syllabusId"=dst.id) = 1;
COMMIT;
