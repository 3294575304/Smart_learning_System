import "server-only";

export function isStudyAssistantPilotStudent(studentId: string) {
  const configured = (process.env.STUDENT_STUDY_ASSISTANT_PILOT_IDS ?? "").trim();
  if (!configured) return true;
  return configured.split(",").some((id) => id.trim() === studentId);
}
