-- CreateTable
CREATE TABLE "AssignmentCourseObjective" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "syllabusStructureId" TEXT,
    "objectiveCode" VARCHAR(100) NOT NULL,
    "weight" DECIMAL(6,3) NOT NULL DEFAULT 1,
    "source" VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssignmentCourseObjective_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssignmentCourseObjective_courseId_objectiveCode_idx" ON "AssignmentCourseObjective"("courseId", "objectiveCode");

-- CreateIndex
CREATE INDEX "AssignmentCourseObjective_syllabusStructureId_idx" ON "AssignmentCourseObjective"("syllabusStructureId");

-- CreateIndex
CREATE UNIQUE INDEX "AssignmentCourseObjective_assignment_code_key" ON "AssignmentCourseObjective"("assignmentId", "objectiveCode");

-- AddForeignKey
ALTER TABLE "AssignmentCourseObjective" ADD CONSTRAINT "AssignmentCourseObjective_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "Assignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentCourseObjective" ADD CONSTRAINT "AssignmentCourseObjective_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentCourseObjective" ADD CONSTRAINT "AssignmentCourseObjective_syllabusStructureId_fkey" FOREIGN KEY ("syllabusStructureId") REFERENCES "PublishedSyllabusStructure"("id") ON DELETE SET NULL ON UPDATE CASCADE;
