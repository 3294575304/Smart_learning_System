-- 记录平台数据考核项需要同步作业、考勤或两者。
CREATE TYPE "PlatformDataMode" AS ENUM ('ASSIGNMENT', 'ATTENDANCE', 'BOTH');

ALTER TABLE "PublishedAssessmentComponent"
ADD COLUMN "platformDataMode" "PlatformDataMode";
