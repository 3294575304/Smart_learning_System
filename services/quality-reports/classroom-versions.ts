interface VersionedReport {
  id: string;
  versionNumber: number;
  classroom: { id: string | null } | null;
}

// 输入为同一课程的全部相关版本，先按班级编号，再筛选待办，保持原展示顺序。
export function withClassroomVersions<T extends VersionedReport>(reports: T[]) {
  const counts = new Map<string | null, number>();
  const versions = new Map<string, number>();
  for (const report of [...reports].sort(
    (a, b) => a.versionNumber - b.versionNumber,
  )) {
    const key = report.classroom?.id ?? null;
    const version = (counts.get(key) ?? 0) + 1;
    counts.set(key, version);
    versions.set(report.id, version);
  }
  return reports.map((report) => ({
    ...report,
    classroomVersionNumber: versions.get(report.id) ?? report.versionNumber,
  }));
}
