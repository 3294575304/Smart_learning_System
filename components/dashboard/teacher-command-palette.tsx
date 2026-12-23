"use client";

import { ArrowRight, Clock, Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { buildBreadcrumbs } from "@/components/dashboard/breadcrumbs";
import { teacherModuleHref } from "@/lib/teacher-workbench-course";

interface CommandItem {
  id: string;
  title: string;
  description: string;
  href: string;
  tag: string;
  keywords: string;
}

interface RecentVisit {
  href: string;
  label: string;
}

const RECENT_KEY_PREFIX = "zhixue:teacher:recent-visits:v1:";
const MAX_RECENTS = 5;

const TEACHER_COMMANDS: CommandItem[] = [
  {
    id: "workbench",
    title: "教师工作台",
    description: "查看今日优先待办、快捷入口与教学概况",
    href: "/teacher",
    tag: "总览",
    keywords: "工作台 首页 待办 workbench home",
  },
  {
    id: "courses",
    title: "课程管理",
    description: "创建、管理课程并进入大纲、图谱与成绩册",
    href: "/teacher/courses",
    tag: "教学",
    keywords: "课程 大纲 知识图谱 考核方案 courses syllabus",
  },
  {
    id: "classrooms",
    title: "班级管理",
    description: "维护授课班级、邀请码与学生名册导入",
    href: "/teacher/classrooms",
    tag: "教学",
    keywords: "班级 学生 名单 导入 邀请码 classrooms",
  },
  {
    id: "questions",
    title: "题库管理",
    description: "浏览、筛选、批量导入与编辑课程题目",
    href: "/teacher/questions",
    tag: "备课",
    keywords: "题库 题目 导入 questions bank",
  },
  {
    id: "ai-questions",
    title: "AI 智能出题",
    description: "按课程与知识点生成候选题并审核入库",
    href: "/teacher/questions/ai",
    tag: "AI",
    keywords: "ai 出题 智能出题 生成题目",
  },
  {
    id: "assignments",
    title: "作业管理",
    description: "查看、批改与公布班级作业",
    href: "/teacher/assignments",
    tag: "考核",
    keywords: "作业 批改 提交 assignments",
  },
  {
    id: "new-assignment",
    title: "新建作业",
    description: "从题库组卷或布置巩固作业",
    href: "/teacher/assignments/new",
    tag: "考核",
    keywords: "新建 布置 作业 巩固",
  },
  {
    id: "exams",
    title: "考试管理",
    description: "管理随堂、期中、期末考试与考场监控",
    href: "/teacher/exams",
    tag: "考核",
    keywords: "考试 监考 成绩 试卷 exams",
  },
  {
    id: "new-exam",
    title: "新建考试",
    description: "分步创建考试场次并组卷",
    href: "/teacher/exams/new",
    tag: "考核",
    keywords: "新建 考试 组卷",
  },
  {
    id: "results",
    title: "学情分析",
    description: "查看薄弱知识点、章节掌握度与目标达成",
    href: "/teacher/results",
    tag: "评价",
    keywords: "学情 分析 薄弱 掌握度 达成度 诊断 results analytics",
  },
  {
    id: "standalone-report",
    title: "独立教学质量报告",
    description: "上传成绩与模板一键生成并导出 DOCX 质量报告",
    href: "/teacher/quality-reports/standalone",
    tag: "评价",
    keywords: "质量报告 报告 word docx obe 评价",
  },
  {
    id: "settings",
    title: "个人设置",
    description: "配置默认工作台课程、作业默认截止天数与助手显示",
    href: "/teacher/settings",
    tag: "设置",
    keywords: "设置 偏好 默认课程 助手 settings",
  },
];

export function TeacherCommandPalette({ teacherId }: { teacherId: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [recents, setRecents] = useState<RecentVisit[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const storageKey = `${RECENT_KEY_PREFIX}${teacherId}`;
  const courseId = searchParams.get("courseId");

  // Record recent teacher visits automatically
  useEffect(() => {
    if (!pathname.startsWith("/teacher")) return;
    const crumbs = buildBreadcrumbs(pathname);
    const label = crumbs
      .slice(-2)
      .map((item) => item.label)
      .join(" · ");
    if (!label) return;
    const search = searchParams.toString();
    const href = search ? `${pathname}?${search}` : pathname;
    try {
      const raw = localStorage.getItem(storageKey);
      const prev: RecentVisit[] = raw ? (JSON.parse(raw) as RecentVisit[]) : [];
      const next = [
        { href, label },
        ...prev.filter((item) => item.href !== href && item.label !== label),
      ].slice(0, MAX_RECENTS);
      localStorage.setItem(storageKey, JSON.stringify(next));
      setRecents(next);
    } catch {
      /* Ignore storage quota errors. */
    }
  }, [pathname, searchParams, storageKey]);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((prev) => !prev);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  const filteredCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = q
      ? TEACHER_COMMANDS.filter((item) =>
          `${item.title} ${item.description} ${item.keywords}`
            .toLowerCase()
            .includes(q),
        )
      : TEACHER_COMMANDS;
    return items.map((item) => ({
      ...item,
      resolvedHref: teacherModuleHref(item.href, pathname, courseId),
    }));
  }, [query, pathname, courseId]);

  const visibleRecents = useMemo(
    () =>
      query.trim()
        ? []
        : recents.filter((item) => item.href !== pathname).slice(0, 4),
    [query, recents, pathname],
  );

  function navigateTo(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="快速跳转功能或最近访问（快捷键 Ctrl+K）"
        className="hidden h-8 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 text-xs text-slate-600 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-slate-900 md:inline-flex"
      >
        <Search aria-hidden="true" className="size-3.5 text-slate-400" />
        <span>快速跳转…</span>
        <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
          Ctrl K
        </kbd>
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[100] flex items-start justify-center bg-slate-950/45 px-4 pt-[14vh] backdrop-blur-[2px]"
              onClick={() => setOpen(false)}
              role="dialog"
              aria-modal="true"
              aria-label="教师端快速跳转命令面板"
            >
              <div
                className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_24px_60px_-16px_rgba(15,23,42,0.32)]"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
                  <Search
                    aria-hidden="true"
                    className="size-4 shrink-0 text-slate-400"
                  />
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setActiveIndex(0);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        setActiveIndex((prev) =>
                          filteredCommands.length
                            ? (prev + 1) % filteredCommands.length
                            : 0,
                        );
                      } else if (event.key === "ArrowUp") {
                        event.preventDefault();
                        setActiveIndex((prev) =>
                          filteredCommands.length
                            ? (prev - 1 + filteredCommands.length) %
                              filteredCommands.length
                            : 0,
                        );
                      } else if (event.key === "Enter") {
                        const hit = filteredCommands[activeIndex];
                        if (hit) {
                          event.preventDefault();
                          navigateTo(hit.resolvedHref);
                        }
                      }
                    }}
                    placeholder="搜索教学功能：如 批改、AI 出题、质量报告、作业、学情…"
                    className="w-full !border-0 !bg-transparent !p-0 text-sm text-slate-900 !shadow-none !ring-0 !outline-none placeholder:text-slate-400 focus:!border-0 focus:!ring-0 focus:!outline-none"
                  />
                  <button
                    type="button"
                    aria-label="关闭快速跳转"
                    onClick={() => setOpen(false)}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </div>

                <div className="max-h-[360px] space-y-3 overflow-y-auto p-3 text-xs">
                  {visibleRecents.length > 0 ? (
                    <div>
                      <p className="px-2 pb-1.5 font-semibold text-slate-500">
                        最近访问
                      </p>
                      <div className="space-y-1">
                        {visibleRecents.map((item) => (
                          <button
                            key={item.href}
                            type="button"
                            onClick={() => navigateTo(item.href)}
                            className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-left transition hover:border-sky-200 hover:bg-sky-50/60"
                          >
                            <span className="flex min-w-0 items-center gap-2 font-medium text-slate-800">
                              <Clock
                                aria-hidden="true"
                                className="size-3.5 shrink-0 text-slate-400"
                              />
                              <span className="truncate">{item.label}</span>
                            </span>
                            <ArrowRight
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-sky-700"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div>
                    <p className="px-2 pb-1.5 font-semibold text-slate-500">
                      {query.trim()
                        ? `匹配功能（${filteredCommands.length}）`
                        : "常用教学功能直达"}
                    </p>
                    {filteredCommands.length > 0 ? (
                      <div className="space-y-1">
                        {filteredCommands.map((item, idx) => {
                          const active = idx === activeIndex;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onMouseEnter={() => setActiveIndex(idx)}
                              onClick={() => navigateTo(item.resolvedHref)}
                              className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                                active
                                  ? "bg-sky-50 text-sky-900"
                                  : "hover:bg-slate-50"
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900">
                                  {item.title}
                                </p>
                                <p className="truncate text-slate-600">
                                  {item.description}
                                </p>
                              </div>
                              <span className="shrink-0 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                {item.tag}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="py-6 text-center text-slate-500">
                        未找到匹配功能，试试输入“出题”“作业”“报告”或“学情”
                      </p>
                    )}
                  </div>
                </div>

                <footer className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px] text-slate-500">
                  <span>↑↓ 选择 · Enter 直达 · ESC 关闭</span>
                  <span>自动保留最近 {MAX_RECENTS} 条访问</span>
                </footer>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
