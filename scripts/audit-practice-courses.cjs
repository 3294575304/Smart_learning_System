// Read-only aggregate audit. No student identifiers in output.
async function audit(db) {
  const rows = await db.personalizedRecommendation.findMany({
    select: {
      studentId: true,
      cycleKey: true,
      historicalCourseId: true,
      courseCycle: {
        select: { courseId: true, classroom: { select: { courseId: true } } },
      },
      question: { select: { graphBindings: { select: { courseId: true } } } },
    },
  });
  const groups = new Map();
  let missing = 0,
    mismatches = 0;
  for (const row of rows) {
    const id = row.courseCycle?.courseId ?? row.historicalCourseId;
    if (!id) {
      missing++;
      continue;
    }
    const key = row.studentId + ":" + row.cycleKey;
    if (
      (groups.has(key) && groups.get(key) !== id) ||
      (row.courseCycle && row.courseCycle.classroom.courseId !== id) ||
      (row.question.graphBindings.length &&
        !row.question.graphBindings.some((b) => b.courseId === id))
    )
      mismatches++;
    groups.set(key, id);
  }
  const favoritesWithoutCourse = await db.studentQuestionFavorite.count({
    where: { courseId: null },
  });
  const wrongWithoutCourse = await db.wrongQuestion.count({
    where: {
      AND: [
        {
          OR: [
            { assignmentQuestion: null },
            {
              assignmentQuestion: {
                is: { assignment: { classroom: { courseId: null } } },
              },
            },
          ],
        },
        {
          OR: [
            { recommendationAnswer: null },
            {
              recommendationAnswer: {
                is: {
                  recommendation: {
                    courseCycleId: null,
                    historicalCourseId: null,
                  },
                },
              },
            },
          ],
        },
      ],
    },
  });
  console.log({
    wrongWithoutCourse,
    groups: groups.size,
    questions: rows.length,
    missing,
    mismatches,
    favoritesWithoutCourse,
  });
  if (wrongWithoutCourse || missing || mismatches || favoritesWithoutCourse)
    process.exitCode = 1;
}

async function main() {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient();
  try {
    await audit(db);
  } finally {
    await db.$disconnect();
  }
}

void main();
