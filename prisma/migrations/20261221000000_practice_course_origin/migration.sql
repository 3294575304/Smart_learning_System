BEGIN;
ALTER TABLE "PersonalizedRecommendation" ADD COLUMN "historicalCourseId" TEXT REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "PersonalizedRecommendation_historicalCourseId_idx" ON "PersonalizedRecommendation"("historicalCourseId");
-- Only complete, unambiguous groups. Never infer a historical classroom.
WITH groups AS (
 SELECT r."studentId",r."cycleKey",min(b."courseId") AS course
 FROM "PersonalizedRecommendation" r LEFT JOIN "QuestionKnowledgeGraphBinding" b ON b."questionId"=r."questionId"
 GROUP BY 1,2 HAVING count(r."courseCycleId")=0 AND count(*)=count(b."courseId") AND count(DISTINCT b."courseId")=1
)
UPDATE "PersonalizedRecommendation" r SET "historicalCourseId"=g.course
FROM groups g WHERE r."studentId"=g."studentId" AND r."cycleKey"=g."cycleKey"
AND EXISTS(SELECT 1 FROM "ClassMembership" m JOIN "Classroom" c ON c.id=m."classroomId"
 WHERE m."studentId"=r."studentId" AND c."courseId"=g.course AND m.status='ACTIVE' AND c.status='ACTIVE');
COMMIT;
