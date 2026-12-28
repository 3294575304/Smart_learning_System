// Consume the original system's published class aggregates; never recalculate student marks.
export function aggregatePublishedResults(rows) {
  if (!rows.length) throw Error("没有绑定的正式课程目标结果");
  const students = new Set();
  let total = 0,
    count = 0;
  for (const row of rows) {
    const value = Number(row.attainmentIndex),
      n = row.participantCount;
    if (
      (typeof row.attainmentIndex !== "number" &&
        (typeof row.attainmentIndex !== "string" ||
          !row.attainmentIndex.trim())) ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > 1 ||
      !Number.isInteger(n) ||
      n <= 0
    )
      throw Error("源班级目标结果缺失或无有效参评学生");
    if (!Array.isArray(row.studentIds) || row.studentIds.length !== n)
      throw Error("源结果人数与正式学生结果不一致");
    for (const student of row.studentIds) {
      if (students.has(student))
        throw Error("所选教学班存在重复参评学生，不能重复汇总");
      students.add(student);
    }
    total += value * n;
    count += n;
  }
  return { value: Number((total / count).toFixed(4)), participantCount: count };
}
