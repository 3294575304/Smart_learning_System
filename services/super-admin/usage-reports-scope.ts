import { Prisma } from "@prisma/client";

// 学校概览与报告详情共用。按发起人当前学校归集，独立上传及历史未绑定账号仍可统计。
// 课程与发起人不属同校时不得通过关联读取另一所学校的课程信息。
export const usageReportScope = Prisma.sql`
  FROM "CourseQualityReport" r
  LEFT JOIN "Course" c ON c.id = r."courseId"
  LEFT JOIN "User" owner ON owner.id = c."teacherId"
  JOIN "User" u ON u.id = r."requestedById" AND u.role <> 'STUDENT'
    AND (r."courseId" IS NULL OR owner.id=u.id OR owner."schoolId"=u."schoolId")
`;
