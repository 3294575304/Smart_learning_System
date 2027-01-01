"use client";
import { EvaluationBadge } from "./evaluation-status";
import type { UploadStatus } from "./upload-feedback";
import { SyllabusFeedback } from "./syllabus-feedback";
import { IssueList, revealIssue } from "./issue-list";
import type { WizardIssue } from "@/services/accreditation/wizard-issues";
import { useMemo, useState } from "react";
import { Check, Search, FileText } from "lucide-react";
import { WizardFilePicker, WizardUploadArea } from "./wizard-upload-area";
import type {
  Plan,
  SyllabusEntry,
  Cycle,
} from "@/services/accreditation/schemas";
import { matchImportedCourseName } from "@/services/accreditation/helpers";
import { combineReviewedSyllabi } from "@/services/accreditation/syllabus-aliases";
import { adminConfirm } from "@/components/ui/admin-dialog";
import { AdminModal } from "@/components/ui/admin-modal";
import { SyllabusReview } from "./syllabus-review";
import {
  syllabusPreview,
  repeatedGoals,
  type Draft,
  type CoursePreview,
} from "./syllabus-preview";

const primaryBtn =
  "rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:opacity-40";
const secondaryBtn =
  "rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-sky-300 hover:text-sky-700 disabled:opacity-40";
type Edit = Partial<Pick<Draft, "skipped" | "selected" | "choices">>;

export function SyllabusStep({
  location,
  onLocate,
  plan,
  cycle,
  busy,
  locked,
  save,
  next,
  status,
  onStatus,
  previous,
  chooseSaved,
  pendingNames = 0,
}: {
  location?: WizardIssue;
  onLocate: (issue: WizardIssue) => void;
  status: UploadStatus | null;
  onStatus: (status: UploadStatus | null) => void;
  plan: Plan;
  cycle?: Cycle;
  busy: boolean;
  locked: boolean;
  save: (items: SyllabusEntry[]) => Promise<boolean>;
  next: () => void;
  previous?: () => void;
  pendingNames?: number;
  chooseSaved?: (
    course: string,
    pointId: string,
    goalId: string,
  ) => Promise<boolean>;
}) {
  const [raw, setRaw] = useState<SyllabusEntry[]>([]);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [issues, setIssues] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [savingChoice, setSavingChoice] = useState(false);
  const [choiceMessage, setChoiceMessage] = useState("");
  const [pickerIndex, setPickerIndex] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const names = useMemo(() => plan.courses.map((c) => c.name), [plan.courses]);
  // Keep original extracts until commit. A course-name decision in step 1 can
  // combine headings or renumber OBJ IDs without requiring a second upload.
  const rows = useMemo(() => {
    const counts = new Map<string, number>();
    return combineReviewedSyllabi(raw, cycle).map((item) => {
      const automatic =
        matchImportedCourseName(item.course, names).matched ?? "";
      const signature = JSON.stringify([
        item.file,
        item.course,
        item.targets.map((t) => [t.id, t.originalCourse, t.originalId]),
      ]);
      const n = counts.get(signature) ?? 0;
      counts.set(signature, n + 1);
      const key = n + ":" + signature;
      const edit = edits[key];
      const valid = edit && (!edit.selected || names.includes(edit.selected));
      return {
        ...item,
        automatic,
        selected: automatic,
        ...(valid ? edit : {}),
        key,
      };
    });
  }, [raw, cycle, names, edits]);
  const selected = rows.filter((r) => r.selected);
  const duplicates =
    new Set(selected.map((r) => r.selected)).size !== selected.length;
  const invalid = selected.some(repeatedGoals);
  const origins = selected.filter((r) => r.targets.some((t) => t.originalId));
  const saved = plan.courses.filter((c) => c.syllabusTargets?.length);
  const hasPrevious = saved.length > 0 || raw.length > 0 || !!status;
  const disabled =
    locked || busy || reading || savingChoice || status?.phase === "saving";
  const pickerRow = pickerIndex !== null ? rows[pickerIndex] : undefined;
  const pickerCandidates = names.filter((n) =>
    n.toLowerCase().includes(pickerQuery.trim().toLowerCase()),
  );
  const data = useMemo(
    () => syllabusPreview(plan, rows, cycle),
    [plan, rows, cycle],
  );
  const files = [
    ...new Set(
      rows.length
        ? rows.map((r) => r.file)
        : saved.map((c) => c.syllabusName).filter(Boolean),
    ),
  ];
  const label = reading
    ? status?.repeat
      ? "重新上传中…"
      : "上传中…"
    : hasPrevious
      ? "重新上传教学大纲"
      : "选择教学大纲";
  const picker = {
    label,
    repeat: hasPrevious,
    accept: ".docx",
    multiple: true,
    disabled,
    onFiles: (files: File[]) => void upload(files),
  };
  const supplement = (
    <label
      className={
        secondaryBtn +
        " relative inline-block cursor-pointer focus-within:ring-2 focus-within:ring-sky-400"
      }
    >
      {reading ? "读取中…" : rows.length ? "追加上传大纲" : "补传修订版大纲"}
      <input
        className="sr-only"
        type="file"
        multiple
        accept=".docx"
        disabled={disabled}
        onChange={(event) => {
          void upload(Array.from(event.currentTarget.files ?? []), true);
          event.currentTarget.value = "";
        }}
      />
    </label>
  );

  async function upload(files: File[], append = false) {
    if (!files.length || disabled) return;
    setPickerIndex(null);
    setIssues([]);
    setChoiceMessage("");
    setReading(true);
    const repeat = hasPrevious;
    const added: SyllabusEntry[] = [];
    const errors: string[] = [];
    for (const [i, file] of files.entries()) {
      onStatus({
        phase: "reading",
        repeat,
        detail: "正在读取 " + (i + 1) + " / " + files.length + "　" + file.name,
      });
      try {
        if (
          !/\.docx$/i.test(file.name) ||
          !file.size ||
          file.size > 20 * 1024 * 1024
        )
          throw Error("请上传有效的 DOCX 文件，每份不超过 20 MB。");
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
        added.push(...(json.data as SyllabusEntry[]));
      } catch (e) {
        errors.push(
          file.name +
            " · " +
            (e instanceof Error ? e.message : "读取失败，请重试"),
        );
      }
    }
    setReading(false);
    setIssues(errors);
    if (!added.length) {
      onStatus({
        phase: "failed",
        repeat,
        detail:
          (errors.length ? "请查看文件问题并重新上传。" : "没有识别到大纲。") +
          (rows.length ? " 上次待确认列表已保留。" : ""),
      });
      return;
    }
    const kept = append
      ? raw.filter((p) => !added.some((a) => a.file === p.file))
      : [];
    setRaw([...kept, ...added]);
    setEdits((prev) =>
      append
        ? Object.fromEntries(
            rows
              .filter(
                (r) => !added.some((a) => a.file === r.file) && prev[r.key],
              )
              .map((r) => [r.key, prev[r.key]]),
          )
        : {},
    );
    setRevision((v) => v + 1);
    // The summary follows the live preview, including later changes in step 1.
    onStatus({ phase: "review", repeat, detail: "" });
  }

  function openPicker(i: number) {
    setPickerIndex(i);
    setPickerQuery("");
  }
  function edit(i: number, patch: Edit) {
    const key = rows[i].key;
    setEdits((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  }
  function pickCourse(name: string) {
    if (pickerIndex === null || disabled) return;
    edit(pickerIndex, { selected: name, skipped: !name, choices: undefined });
    setPickerIndex(null);
    setChoiceMessage("");
    onStatus({
      phase: "review",
      repeat: status?.repeat ?? false,
      detail: name
        ? "已指定《" + name + "》，请核对映射后保存。"
        : "本条大纲已跳过，不会导入。",
    });
  }
  async function choose(
    row: CoursePreview,
    pointId: string,
    targetId: string,
    goalId: string,
  ) {
    if (disabled) return;
    if (row.index !== undefined) {
      const choices =
        row.draft?.choices?.filter((c) => c.pointId !== pointId) ?? [];
      edit(row.index, { choices: [...choices, { pointId, goalId: targetId }] });
      setChoiceMessage(
        row.name +
          " · " +
          pointId +
          " 已选 " +
          targetId +
          "，保存大纲映射后生效。",
      );
    } else if (chooseSaved) {
      setSavingChoice(true);
      setChoiceMessage("正在保存映射…");
      try {
        if (!(await chooseSaved(row.name, pointId, goalId)))
          throw Error("映射未保存，请核对目标后重试。");
        setChoiceMessage(row.name + " · " + pointId + " 已保存 " + targetId);
      } catch (err) {
        setChoiceMessage(
          err instanceof Error ? err.message : "保存失败，请重试。",
        );
      } finally {
        setSavingChoice(false);
      }
    }
  }
  async function commit() {
    if (disabled || pendingNames || duplicates || invalid || !selected.length)
      return;
    if (
      !(await adminConfirm({
        title: "保存教学大纲",
        message:
          "将保存 " +
          selected.length +
          " 门大纲。保留培养方案的权重和阈值，未选课程不会导入。未明确的映射可在第四步核对。" +
          (origins.length
            ? "其中 " +
              origins.length +
              " 门含合并来源，请确认已核对原课程名、原编号和当前编号。"
            : "") +
          (data.retained
            ? "有 " +
              data.retained +
              " 门旧成绩因目标变化将单独保留，不再参与计算。"
            : ""),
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
    setChoiceMessage("");
    try {
      const ok = await save(
        selected.map(({ selected: course, targets, file, choices }) => ({
          course,
          targets,
          file,
          ...(choices?.length ? { choices } : {}),
        })),
      );
      if (!ok) throw Error("保存失败，请核对课程与目标编号后重试。");
      const remaining = rows
        .filter((r) => !r.selected && !r.skipped)
        .map(({ course, targets, file }) => ({ course, targets, file }));
      setRaw(remaining);
      setEdits({});
      setRevision((n) => n + 1);
      onStatus({
        phase: remaining.length ? "review" : issues.length ? "failed" : "saved",
        repeat,
        detail:
          "已保存 " +
          selected.length +
          " 门大纲。" +
          (remaining.length
            ? remaining.length + " 门未匹配，请指定课程或跳过。"
            : issues.length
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
  const show = !!(rows.length || saved.length || locked);
  const pending = data.total - data.ready;
  const problems: WizardIssue[] = issues.map((message) => ({
    step: 2,
    field: "upload",
    message,
  }));
  if (show)
    for (const row of data.entries) {
      if (row.draft?.skipped) continue;
      const target = { step: 2 as const, rowId: row.id, course: row.name };
      if (
        row.duplicate ||
        row.invalid ||
        (row.draft && !row.draft.selected) ||
        !row.targets.length
      ) {
        problems.push({
          ...target,
          file: row.file,
          field: "name",
          message: row.duplicate
            ? "请更换或跳过重复匹配的课程。"
            : row.invalid
              ? "OBJ 编号重复，请更正后补传或跳过。"
              : row.warning || "缺少教学大纲",
        });
        continue;
      }
      for (const m of row.mappings.filter((m) => !m.goal))
        problems.push({
          ...target,
          field: "mapping",
          pointId: m.point.id,
          message: m.status,
        });
      for (const extra of row.extra)
        problems.push({
          ...target,
          field: "mapping",
          pointId: extra.id,
          goalId: extra.goal,
          message: "大纲标注的支撑关系未列入培养方案。",
        });
      for (const goal of row.unmarked)
        problems.push({
          ...target,
          field: "mapping",
          goalId: goal.id,
          message: "大纲未标明该目标的指标点。",
        });
    }
  const actions = (
    <>
      {!locked && !!selected.length && (
        <button
          type="button"
          className={primaryBtn}
          disabled={
            disabled ||
            !!pendingNames ||
            duplicates ||
            invalid ||
            !selected.length
          }
          onClick={commit}
        >
          {status?.phase === "saving"
            ? "正在保存…"
            : "保存大纲映射 (" + selected.length + ")"}
        </button>
      )}
      <button
        type="button"
        className={primaryBtn}
        disabled={
          busy ||
          reading ||
          savingChoice ||
          status?.phase === "saving" ||
          selected.length > 0 ||
          !!pendingNames
        }
        onClick={next}
      >
        下一步 · 上传课程质量报告 →
      </button>
    </>
  );
  return (
    <section
      id="wizard-upload-2"
      className="min-w-0 space-y-3 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900">上传教学大纲</h2>
          <p className="mt-1 text-xs text-slate-500">
            自动匹配课程目标（OBJ）与指标点。支持整册或多份 DOCX，每份不超过 20
            MB。
          </p>
        </div>
        {show && (
          <dl className="flex flex-wrap divide-x divide-slate-200 text-xs tabular-nums">
            {(
              [
                [
                  "大纲关联",
                  data.linked,
                  "/ " + names.length + " 门",
                  "text-sky-700",
                ],
                [
                  "已明确映射",
                  data.ready,
                  "/ " + data.total + " 条",
                  "text-emerald-700",
                ],
                [
                  "待核对",
                  pending,
                  "条",
                  pending ? "text-amber-700" : "text-emerald-700",
                ],
              ] as const
            ).map(([k, v, unit, color]) => (
              <div key={k} className="px-2 sm:px-4">
                <dt className="text-slate-500">{k}</dt>
                <dd className="text-slate-500">
                  <b className={"text-lg " + color}>{v}</b> {unit}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {pendingNames > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
          role="alert"
        >
          第一步还有 {pendingNames}{" "}
          组课程名称待确认，可先预览映射，确认课名后再保存。
          {previous && (
            <button
              type="button"
              className={secondaryBtn}
              disabled={busy || reading}
              onClick={previous}
            >
              返回确认课名
            </button>
          )}
        </div>
      )}
      <SyllabusFeedback
        data={data}
        rawCount={raw.length}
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
      >
        <IssueList
          plan={plan}
          issues={problems}
          title="大纲核对问题"
          disabled={
            busy || reading || savingChoice || status?.phase === "saving"
          }
          onLocate={(issue) =>
            issue.field === "upload"
              ? revealIssue("wizard-upload-2")
              : onLocate(issue)
          }
        />
        {show && !locked && (
          <div className="flex flex-wrap items-center gap-2">
            {!!rows.length && supplement}
            <WizardFilePicker
              {...picker}
              title="重新选择文件，替换尚未保存的识别列表"
            />
          </div>
        )}
      </SyllabusFeedback>
      {!show ? (
        <WizardUploadArea
          {...picker}
          prompt="将教学大纲（DOCX）拖放到此处，或点击下方按钮上传"
          dragPrompt="松开鼠标即可开始解析教学大纲"
          title="上传或替换教学大纲并自动匹配课程目标"
        />
      ) : (
        <div
          className="flex flex-wrap items-center gap-2 text-xs text-slate-500"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void upload(Array.from(e.dataTransfer.files), true);
          }}
        >
          <FileText size={15} className="shrink-0 text-sky-700" />
          <span
            className="min-w-0 flex-1 basis-44 truncate"
            title={files.join("、")}
          >
            {files[0] || "未关联教学大纲"}
            {files.length > 1 ? " 等 " + files.length + " 份文件" : ""}
          </span>
          {locked ? (
            <EvaluationBadge status="只读">当前方案只读</EvaluationBadge>
          ) : (
            <>
              <span>
                {rows.length
                  ? "预览中 · 已选 " + selected.length + " 门 · "
                  : ""}
                已保存 {saved.length} / {names.length} 门
              </span>
              <span className="rounded-md border border-dashed border-sky-200 px-2 py-1 text-sky-700">
                拖入 DOCX 补传
              </span>
            </>
          )}
        </div>
      )}
      {choiceMessage && (
        <p role="status" className="text-xs text-sky-800">
          {choiceMessage}
        </p>
      )}
      {show ? (
        <SyllabusReview
          location={location}
          key={revision}
          data={data}
          disabled={disabled}
          locked={locked}
          previous={previous}
          openPicker={openPicker}
          choose={choose}
          canChooseSaved={!!chooseSaved}
          actions={actions}
          supplement={supplement}
        />
      ) : (
        <div className="flex justify-end">{actions}</div>
      )}
      {pickerRow && (
        <AdminModal
          open
          title={"为《" + pickerRow.course + "》指定方案课程"}
          onClose={() => setPickerIndex(null)}
          footer={
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={() => pickCourse("")}
                className="text-xs font-semibold text-amber-800"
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
          }
        >
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              autoFocus
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              aria-label="筛选方案课程"
              placeholder="输入课程名称关键词筛选..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-900"
            />
          </div>
          <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
            {pickerCandidates.map((n) => (
              <button
                key={n}
                type="button"
                disabled={disabled}
                onClick={() => pickCourse(n)}
                className={
                  "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-sky-50 " +
                  (pickerRow.selected === n
                    ? "bg-sky-50 font-semibold text-sky-700"
                    : "text-slate-700")
                }
              >
                <span className="break-words">{n}</span>
                {pickerRow.selected === n && <Check size={14} />}
              </button>
            ))}
            {!pickerCandidates.length && (
              <p className="p-4 text-center text-xs text-slate-400">
                无匹配课程
              </p>
            )}
          </div>
        </AdminModal>
      )}
    </section>
  );
}
