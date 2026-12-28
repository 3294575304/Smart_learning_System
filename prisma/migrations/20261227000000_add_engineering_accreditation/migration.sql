-- CreateTable
CREATE TABLE "AccreditationCollege" (
    "audit" JSONB NOT NULL DEFAULT '[]',
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "managerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccreditationCollege_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccreditationWorkspace" (
    "id" TEXT NOT NULL,
    "collegeId" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "managerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "data" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccreditationWorkspace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccreditationEvent" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" VARCHAR(60) NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccreditationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccreditationCollege_schoolId_name_key" ON "AccreditationCollege"("schoolId", "name");

-- CreateIndex
CREATE INDEX "AccreditationWorkspace_collegeId_idx" ON "AccreditationWorkspace"("collegeId");

-- CreateIndex
CREATE INDEX "AccreditationEvent_workspaceId_createdAt_idx" ON "AccreditationEvent"("workspaceId", "createdAt");

-- AddForeignKey
ALTER TABLE "AccreditationCollege" ADD CONSTRAINT "AccreditationCollege_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccreditationWorkspace" ADD CONSTRAINT "AccreditationWorkspace_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "AccreditationCollege"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccreditationEvent" ADD CONSTRAINT "AccreditationEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "AccreditationWorkspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

