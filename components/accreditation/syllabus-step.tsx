"use client";
import { UploadFeedback, type UploadStatus } from "./upload-feedback";
import { useMemo, useState } from "react";
import { Check, Search, UploadCloud, X } from "lucide-react";
import type { Plan, SyllabusEntry } from "@/services/accreditation/schemas";
import { matchImportedCourseName } from "@/services/accreditation/helpers";
import { adminConfirm } from "@/components/ui/admin-dialog";

const primaryBtn =
  "rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:opacity-40";
const secondaryBtn =
  "rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-sky-300 hover:text-sky-700 disabled:opacity-40";

type Draft = SyllabusEntry & {
  selected: string;
  automatic: string;
};

type FilterTab = "all" | "attention" | "matched";

export function SyllabusStep({
  plan,
  busy,
  locked,
  save,
  next,
  status,
  onStatus,
}: {
  status: UploadStatus | null;
  onStatus: (status: UploadStatus | null) => void;
  plan: Plan;
  busy: boolean;
  locked: boolean;
  save: (items: SyllabusEntry[]) => Promise<boolean>;
  next: () => void;
}) {
  const [rows, setRows] = useState<Draft[]>([]);
  const [issues, setIssues] = useState("");
  const [reading, setReading] = useState(false);
  const [filter, setFilter] = useState<FilterTab>("all");
  const [pickerIndex, setPickerIndex] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [showSavedList, setShowSavedList] = useState(false);

  const names = useMemo(() => plan.courses.map((c) => c.name), [plan.courses]);
  const saved = useMemo(
    () => plan.courses.filter((c) => c.syllabusTargets?.length),
    [plan.courses],
  );
  const selected = rows.filter((r) => r.selected);
  const disabled = locked || busy || reading || status?.phase === "saving";
  const hasPrevious = saved.length > 0 || rows.length > 0 || !!status;
  const actionLabel = reading
    ? status?.repeat
      ? "重新上传中…"
      : "上传中…"
    : hasPrevious
      ? "重新上传教学大纲"
      : "选择教学大纲";
  const duplicates =
    new Set(selected.map((r) => r.selected)).size !== selected.length;

  const attentionCount = rows.length - selected.length;
  const diffCount = rows.filter(
    (r) => r.selected && r.selected !== r.course,
  ).length;

  const visibleRows = useMemo(() => {
    const indexed = rows.map((row, index) => ({ row, index }));
    const filtered = indexed.filter(({ row }) => {
      if (filter === "attention") return !row.selected;
      if (filter === "matched") return Boolean(row.selected);
      return true;
    });
    // 需确认项置顶，方便优先处理
    return filtered.sort((a, b) => {
      const aNeeds = a.row.selected ? 1 : 0;
      const bNeeds = b.row.selected ? 1 : 0;
      return aNeeds - bNeeds || a.index - b.index;
    });
  }, [rows, filter]);

  const pickerRow = pickerIndex !== null ? rows[pickerIndex] : null;
  const pickerCandidates = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return names.filter((n) => !q || n.toLowerCase().includes(q));
  }, [names, pickerQuery]);

  async function upload(files: File[], append = false) {
    if (!files.length || disabled) return;
    setFilter("all");
    setShowSavedList(false);
    setPickerIndex(null);
    setIssues("");
    setReading(true);
    const repeat = hasPrevious;
    const added: Draft[] = [];
    const errors: string[] = [];
    for (const [i, file] of files.entries()) {
      onStatus({
        phase: "reading",
        repeat,
        detail: "正在读取 " + (i + 1) + " / " + files.length + "　" + file.name,
      });
      try {
        const form = new FormData();
        form.set("file", file);
        form.set("mode", "matrix");
        const res = await fetch("/api/accreditation/ai/parse-syllabus", {
          method: "POST",
          body: form,
          signal: AbortSignal.timeout(60000),
        });
        const json = await res.json();
        if (!res.ok || !json.success)
          throw Error(json.error || "请检查文件后重试");
        for (const item of json.data as SyllabusEntry[]) {
          const matched =
            matchImportedCourseName(item.course, names).matched ?? "";
          added.push({ ...item, selected: matched, automatic: matched });
        }
      } catch (e) {
        errors.push(
          file.name +
            " · " +
            (e instanceof Error ? e.message : "读取失败，请重试"),
        );
      }
    }
    setReading(false);
    if (!added.length) {
      onStatus({
        phase: "failed",
        repeat,
        detail:
          (errors.join("；") || "没有识别到大纲。") +
          (rows.length ? " 上次待确认列表已保留。" : ""),
      });
      return;
    }
    const drafts = append
      ? [...rows.filter((p) => !added.some((a) => a.file === p.file)), ...added]
      : added;
    setRows(drafts);
    setIssues(errors.join("；"));
    onStatus({
      phase: "review",
      repeat,
      detail: "本次识别 " + added.length + " 门，请核对课程并保存大纲映射。",
    });
  }

  async function commit() {
    if (disabled || duplicates || !selected.length) return;
    if (
      !(await adminConfirm({
        title: "保存教学大纲",
        message:
          "将按所选 " +
          selected.length +
          " 门大纲重新匹配目标，替换这些课程的旧映射，并停止对缺失映射使用全部 OBJ 平均值。保留课程权重、阈值和已录成绩。未选课程不会导入。",
        confirmLabel: "确认保存",
      }))
    )
      return;
    const repeat = status?.repeat ?? saved.length > 0;
    onStatus({
      phase: "saving",
      repeat,
      detail: "正在保存 " + selected.length + " 门大纲映射…",
    });
    try {
      const ok = await save(
        selected.map(({ selected: course, targets, file }) => ({
          course,
          targets,
          file,
        })),
      );
      if (!ok) throw Error("保存失败，请核对课程与目标编号后重试。");
      const remaining = rows.filter((r) => !r.selected);
      setRows(remaining);
      setFilter("all");
      onStatus({
        phase: remaining.length ? "review" : issues ? "failed" : "saved",
        repeat,
        detail:
          "已保存 " +
          selected.length +
          " 门大纲。" +
          (remaining.length
            ? remaining.length + " 门未匹配，请指定课程或跳过。"
            : issues
              ? "部分文件读取失败，请核对后补传。"
              : "可继续上传课程质量报告。"),
      });
    } catch (e) {
      onStatus({
        phase: "failed",
        repeat,
        detail: e instanceof Error ? e.message : "保存失败，请重试。",
      });
    }
  }

  function openPicker(index: number) {
    setPickerIndex(index);
    setPickerQuery("");
  }

  function pickCourse(courseName: string) {
    if (pickerIndex === null) return;
    setRows((prev) =>
      prev.map((row, i) =>
        i === pickerIndex ? { ...row, selected: courseName } : row,
      ),
    );
    setPickerIndex(null);
    setPickerQuery("");
  }

  const savedPct = names.length
    ? Math.min(100, Math.round((saved.length / names.length) * 100))
    : 0;

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">上传教学大纲</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            拖入整册或多份 DOCX 大纲，自动提取课程对应的 OBJ 编号与指标点映射。
          </p>
        </div>
        {saved.length > 0 && (
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 tabular-nums">
            已关联 {saved.length} / {names.length} 门
          </span>
        )}
      </div>

      <UploadFeedback
        status={
          status ??
          (saved.length
            ? {
                phase: "saved",
                repeat: false,
                detail: "已保存 " + saved.length + " 门教学大纲。",
              }
            : null)
        }
      />
      {/* 未解析出待确认行时显示完整拖拽区；已有行时折叠为紧凑上传条 */}
      {rows.length === 0 ? (
        <div
          className="rounded-xl border-2 border-dashed border-sky-200 bg-sky-50/40 p-6 text-center"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void upload(Array.from(e.dataTransfer.files));
          }}
        >
          <UploadCloud className="mx-auto mb-2 size-6 text-sky-600" />
          <p className="mb-3 text-xs text-slate-600">
            拖入整册或多份 DOCX 大纲，自动识别课程目标 OBJ 编号。每份不超过 20
            MB。
          </p>
          <label
            className={
              primaryBtn +
              " relative inline-block cursor-pointer focus-within:ring-2"
            }
          >
            {actionLabel}
            <input
              className="absolute inset-0 w-full cursor-pointer opacity-0"
              type="file"
              multiple
              accept=".docx"
              disabled={disabled}
              onChange={(e) => {
                void upload(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </label>
        </div>
      ) : (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-4 py-3"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void upload(Array.from(e.dataTransfer.files));
          }}
        >
          <div hidden={reading} className="text-xs text-slate-700">
            <span className="font-semibold text-slate-900">
              已识别 {rows.length} 门课程
            </span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span>已选 {selected.length} 门</span>
            {attentionCount > 0 ? (
              <>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="font-medium text-amber-700">
                  {attentionCount} 门未匹配
                </span>
              </>
            ) : (
              <>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="font-medium text-emerald-700">全部已匹配</span>
              </>
            )}
          </div>
          <label
            className={secondaryBtn + " relative inline-block cursor-pointer"}
          >
            {reading ? "读取中…" : "追加上传大纲"}
            <input
              className="absolute inset-0 w-full cursor-pointer opacity-0"
              type="file"
              multiple
              accept=".docx"
              disabled={disabled}
              onChange={(e) => {
                void upload(Array.from(e.target.files ?? []), true);
                e.target.value = "";
              }}
            />
          </label>
          <label
            className={secondaryBtn + " relative inline-block cursor-pointer"}
            title="重新选择文件，替换尚未保存的识别列表"
          >
            {actionLabel}
            <input
              className="absolute inset-0 w-full cursor-pointer opacity-0"
              type="file"
              multiple
              accept=".docx"
              disabled={disabled}
              onChange={(e) => {
                void upload(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </label>
        </div>
      )}

      {locked && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          当前方案只读，请先返回可编辑草稿。
        </p>
      )}
      {issues && (
        <p
          className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800"
          role="status"
        >
          {issues}
        </p>
      )}

      {!reading && !!rows.length && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {(
                [
                  ["all", `全部 (${rows.length})`],
                  ["attention", `未匹配 (${attentionCount})`],
                  ["matched", `已匹配 (${selected.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={
                    "rounded-md px-3 py-1 font-medium transition " +
                    (filter === key
                      ? "bg-white text-sky-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900")
                  }
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {diffCount > 0 && (
                <span className="text-xs text-slate-500">
                  {diffCount} 门课程名称有差异，仅作提示，不影响保存
                </span>
              )}
              <button
                type="button"
                className={primaryBtn}
                disabled={disabled || duplicates || !selected.length}
                onClick={commit}
              >
                {status?.phase === "saving"
                  ? "正在保存…"
                  : "保存大纲映射 (" + selected.length + ")"}
              </button>
            </div>
          </div>

          {duplicates && (
            <p
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              多份大纲选中了同一课程，请更换或跳过重复项后再保存。
            </p>
          )}

          <div className="max-h-[52vh] overflow-auto rounded-xl border border-slate-200">
            <div className="sticky top-0 z-10 hidden grid-cols-[1.2fr_1.4fr_1.8fr_auto] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-500 md:grid">
              <span>大纲课程</span>
              <span>方案匹配结果</span>
              <span>已识别 OBJ 编号（悬停看指标点）</span>
              <span className="text-right">操作</span>
            </div>
            <div className="divide-y divide-slate-100">
              {visibleRows.map(({ row: r, index }) => {
                const matched = Boolean(r.selected);
                return (
                  <div
                    key={`${r.file}-${r.course}-${index}`}
                    className={
                      "grid gap-2.5 px-4 py-2.5 text-xs md:grid-cols-[1.2fr_1.4fr_1.8fr_auto] md:items-center " +
                      (!matched ? "bg-amber-50/40" : "bg-white")
                    }
                  >
                    <div className="min-w-0">
                      <div
                        className="truncate font-semibold text-slate-900"
                        title={r.course}
                      >
                        {r.course}
                      </div>
                      <div
                        className="truncate text-[11px] text-slate-400"
                        title={r.file}
                      >
                        {r.file}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {matched ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                          <Check className="size-3" />
                          {r.selected}
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md border border-dashed border-slate-300 px-2 py-0.5 text-slate-500">
                          未匹配（将跳过）
                        </span>
                      )}
                      {matched && r.selected !== r.course && (
                        <span className="text-[11px] text-slate-500">
                          {r.selected === r.automatic
                            ? "已自动匹配"
                            : "已手动选择"}{" "}
                          · 课程名称有差异
                        </span>
                      )}
                    </div>

                    {/* 精简 OBJ 胶囊：仅显示识别到的 OBJ 编号，悬停显示对应指标点 */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {r.targets.length}项
                      </span>
                      {r.targets.map((t, j) => (
                        <span
                          key={`${t.id}-${j}`}
                          title={`${t.id}${t.name ? " · " + t.name : ""} → ${t.points.join("、") || "待核对"}`}
                          className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700"
                        >
                          {t.id}
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center justify-end gap-2.5">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => openPicker(index)}
                        className="font-medium text-slate-500 hover:text-slate-900 disabled:opacity-40"
                      >
                        {r.selected ? "更换" : "指定"}
                      </button>
                    </div>
                  </div>
                );
              })}
              {visibleRows.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-slate-400">
                  当前筛选条件下暂无课程
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* 底部进度条与下一步 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="text-slate-500">已关联进度</span>
          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-sky-600 transition-all"
              style={{ width: `${savedPct}%` }}
            />
          </div>
          <span className="font-semibold text-slate-700 tabular-nums">
            {saved.length} / {names.length} 门
          </span>
          {saved.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSavedList((v) => !v)}
              className="text-sky-700 hover:underline"
            >
              {showSavedList ? "收起明细" : "查看明细"}
            </button>
          )}
        </div>

        <button
          type="button"
          className={primaryBtn}
          disabled={busy || reading || selected.length > 0}
          onClick={next}
        >
          下一步 · 上传课程质量报告 →
        </button>
      </div>

      {showSavedList && saved.length > 0 && (
        <div className="grid gap-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
          {saved.map((c) => (
            <div
              key={c.name}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-white px-2.5 py-1.5"
            >
              <span className="truncate font-medium text-slate-800">
                {c.name}
              </span>
              <span className="shrink-0 font-mono text-[11px] text-slate-500">
                {c.syllabusTargets?.length ?? 0} 个 OBJ
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 搜索式课程选择弹窗（替代原生 <select>） */}
      {pickerRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setPickerIndex(null)}
        >
          <div
            className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="truncate text-sm font-bold text-slate-900">
                为《{pickerRow.course}》指定方案课程
              </h3>
              <button
                type="button"
                aria-label="关闭课程选择弹窗"
                onClick={() => setPickerIndex(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="输入课程名称关键词筛选..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-sky-500 focus:bg-white"
              />
            </div>
            <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
              {pickerCandidates.map((n) => {
                const active = pickerRow.selected === n;
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => pickCourse(n)}
                    className={
                      "flex w-full items-center justify-between px-3 py-2 text-left text-xs transition " +
                      (active
                        ? "bg-sky-50 font-semibold text-sky-700"
                        : "text-slate-700 hover:bg-slate-50")
                    }
                  >
                    <span className="truncate">{n}</span>
                    {active && <Check className="size-3.5 shrink-0" />}
                  </button>
                );
              })}
              {pickerCandidates.length === 0 && (
                <div className="p-4 text-center text-xs text-slate-400">
                  无匹配课程
                </div>
              )}
            </div>
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => pickCourse("")}
                className="text-xs font-medium text-slate-500 hover:text-amber-700"
              >
                设为跳过（不导入）
              </button>
              <button
                type="button"
                onClick={() => setPickerIndex(null)}
                className={secondaryBtn}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
