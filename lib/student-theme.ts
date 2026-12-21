export type StudentThemeId =
  | "sky"
  | "cloud"
  | "blossom"
  | "celadon"
  | "warm"
  | "nebula";

export interface StudentThemeMeta {
  id: StudentThemeId;
  name: string;
  badge?: string;
  description: string;
  sidebarPreview: string;
  topbarPreview: string;
  accentColor: string;
}

export const STUDENT_THEME_STORAGE_KEY = "zhixue:student-theme";
export const STUDENT_THEME_EVENT = "zhixue:student-theme-change";

export const STUDENT_THEMES: readonly StudentThemeMeta[] = [
  {
    id: "sky",
    name: "晴空经典",
    badge: "默认",
    description: "当前默认极简纯白侧栏与顶栏",
    sidebarPreview: "#FFFFFF",
    topbarPreview: "#FFFFFF",
    accentColor: "#0369A1",
  },
  {
    id: "cloud",
    name: "晴空白云",
    description: "蓝白侧顶栏 · 写意流云与飞鸟",
    sidebarPreview: "linear-gradient(180deg,#DFF1FE,#F4FAFF)",
    topbarPreview: "linear-gradient(90deg,#DFF1FE,#EEF8FF)",
    accentColor: "#0284C7",
  },
  {
    id: "blossom",
    name: "浅樱花涧",
    description: "淡樱粉白侧顶栏 · 飘落花瓣与微风",
    sidebarPreview: "linear-gradient(180deg,#FCEBF1,#FFF6F9)",
    topbarPreview: "linear-gradient(90deg,#FCEBF1,#FFF7FA)",
    accentColor: "#BE185D",
  },
  {
    id: "celadon",
    name: "青瓷书院",
    description: "青瓷侧顶栏 · 宋风写意青竹",
    sidebarPreview: "linear-gradient(180deg,#DFF2EC,#F3FBF8)",
    topbarPreview: "linear-gradient(90deg,#DFF2EC,#EEF9F5)",
    accentColor: "#0F766E",
  },
  {
    id: "warm",
    name: "暖阳书香",
    description: "暖杏侧顶栏 · 晨光圆晕银杏叶",
    sidebarPreview: "linear-gradient(180deg,#F5E9D6,#FCF7EF)",
    topbarPreview: "linear-gradient(90deg,#F5E9D6,#FBF5EA)",
    accentColor: "#B45309",
  },
  {
    id: "nebula",
    name: "星云紫境",
    description: "浅靛紫侧顶栏 · 抽象流体星芒",
    sidebarPreview: "linear-gradient(180deg,#E8E9FF,#F6F6FF)",
    topbarPreview: "linear-gradient(90deg,#E8E9FF,#F3F3FF)",
    accentColor: "#4F46E5",
  },
] as const;

const VALID_IDS = new Set<string>(STUDENT_THEMES.map((t) => t.id));

export function isStudentThemeId(value: unknown): value is StudentThemeId {
  return typeof value === "string" && VALID_IDS.has(value);
}

export function readStoredStudentTheme(): StudentThemeId {
  if (typeof window === "undefined") return "sky";
  try {
    const raw = window.localStorage.getItem(STUDENT_THEME_STORAGE_KEY);
    return isStudentThemeId(raw) ? raw : "sky";
  } catch {
    return "sky";
  }
}

export function writeStoredStudentTheme(theme: StudentThemeId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STUDENT_THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  window.dispatchEvent(
    new CustomEvent<StudentThemeId>(STUDENT_THEME_EVENT, { detail: theme }),
  );
}
