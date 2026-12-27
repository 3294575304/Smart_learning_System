// Only migrate legacy keys that already contain a teacher identifier.
export function readCreationDraft(key: string, migrateScopedSession = false) {
  const local = window.localStorage.getItem(key);
  if (!migrateScopedSession) return local;
  const legacy = window.sessionStorage.getItem(key);
  if (legacy === null) return local;
  if (local === null) window.localStorage.setItem(key, legacy);
  window.sessionStorage.removeItem(key);
  return local ?? legacy;
}
export function writeCreationDraft(key: string, raw: string) {
  window.localStorage.setItem(key, raw);
}
export function removeCreationDraft(key: string) {
  window.localStorage.removeItem(key);
  window.sessionStorage.removeItem(key);
}
export function examMemoryKey(teacherId: string, query: string) {
  const params = new URLSearchParams(query);
  return (
    "exam:create:v1:" +
    JSON.stringify([
      teacherId,
      params.get("courseId"),
      params.get("classroomId"),
    ])
  );
}
