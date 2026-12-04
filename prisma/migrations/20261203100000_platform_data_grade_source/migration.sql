-- 平台数据作为一个考核来源，统一同步平台作业与考勤数据。
ALTER TYPE "GradeSourceType" ADD VALUE IF NOT EXISTS 'PLATFORM_DATA';
