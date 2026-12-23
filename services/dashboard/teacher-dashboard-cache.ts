const DEFAULT_TTL_MS = 15_000;
const MAX_CACHE_ENTRIES = 200;

interface CacheEntry<T> {
  teacherId: string;
  value: T;
  expiresAt: number;
}

const runtime = globalThis as typeof globalThis & {
  teacherDashboardCache?: Map<string, CacheEntry<unknown>>;
};

function getStore(): Map<string, CacheEntry<unknown>> {
  return (runtime.teacherDashboardCache ??= new Map());
}

export function isTeacherDashboardCacheEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (env.TEACHER_DASHBOARD_CACHE === "off") return false;
  if (env.TEACHER_DASHBOARD_CACHE === "on") return true;
  return env.NODE_ENV !== "test";
}

export function buildTeacherDashboardCacheKey(
  teacherId: string,
  query: { courseId?: string; classroomId?: string },
): string {
  return `${teacherId}:${query.courseId ?? ""}:${query.classroomId ?? ""}`;
}

export function getCachedTeacherDashboard<T>(
  key: string,
  now = Date.now(),
): T | null {
  const store = getStore();
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    store.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setCachedTeacherDashboard<T>(
  teacherId: string,
  key: string,
  value: T,
  now = Date.now(),
  ttlMs = DEFAULT_TTL_MS,
): void {
  const store = getStore();
  if (store.size >= MAX_CACHE_ENTRIES && !store.has(key)) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) store.delete(oldestKey);
  }
  store.set(key, {
    teacherId,
    value,
    expiresAt: now + ttlMs,
  });
}

export function invalidateTeacherDashboardCache(teacherId: string): void {
  const store = getStore();
  for (const [key, entry] of store.entries()) {
    if (entry.teacherId === teacherId) {
      store.delete(key);
    }
  }
}

export function clearTeacherDashboardCache(): void {
  getStore().clear();
}
