"use client";
import { useCallback, useEffect, useId, useState } from "react";
import {
  CheckCircle2,
  FileText,
  ChevronDown,
  AlertCircle,
  Search,
  Download,
} from "lucide-react";
import Link from "next/link";
import { FileDropzone } from "@/components/ui/file-dropzone";
import { TemplateFormatHint } from "@/components/ui/template-format-hint";
import {
  reportTemplateFields,
  type TemplateManifest,
  type TemplateSelection,
} from "@/services/quality-reports/template-schema";
import {
  suggestTemplateMappings,
  getTemplateSelection,
  missingNarrativeFields,
  narrativeFieldKeys,
} from "@/services/quality-reports/template-matching";

type Template = TemplateManifest & { id: string; name: string };
export function QualityReportTemplatePicker({
  courseId,
  disabled,
  initialSelectedId = "",
  onChange,
  onBusyChange,
  onTemplateMetaChange,
  onConfirmClose,
}: {
  courseId?: string;
  disabled: boolean;
  initialSelectedId?: string;
  onChange: (value: TemplateSelection) => void;
  onBusyChange: (value: boolean) => void;
  onTemplateMetaChange?: (
    meta: {
      id: string;
      name: string;
      matchedCount: number;
      confirmed: boolean;
    } | null,
  ) => void;
  onConfirmClose?: () => void;
}) {
  const templateSelectId = useId();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [selected, setSelected] = useState(initialSelectedId);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [onlyPending, setOnlyPending] = useState(false);
  const [query, setQuery] = useState("");
  const [switchFeedback, setSwitchFeedback] = useState<{
    name: string;
    matchedCount: number;
    source: "upload" | "select" | "default";
    confirmed: boolean;
  } | null>(null);
  const endpoint = courseId
    ? `/api/teacher/courses/${courseId}/quality-report-templates`
    : "/api/teacher/quality-reports/standalone/templates";
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok || !payload.success)
        throw new Error(payload.error ?? "模板加载失败");
      const values = payload.data as Template[];
      setTemplates(values);
      return values;
    } finally {
      setLoading(false);
    }
  }, [endpoint]);
  useEffect(() => {
    void load()
      .then((values) => {
        if (!initialSelectedId) return;
        const item = values.find((value) => value.id === initialSelectedId);
        if (!item) return;
        const proposed = suggestTemplateMappings(item);
        const selection = getTemplateSelection(initialSelectedId, item, proposed);
        setSelected(initialSelectedId);
        setMappings(proposed);
        setExpanded(!selection.templateMappingConfirmed);
        setOnlyPending(!selection.templateMappingConfirmed);
      })
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "模板加载失败"),
      );
  }, [load, initialSelectedId]);
  const choose = (
    id: string,
    values = templates,
    source: "upload" | "select" = "select",
  ) => {
    const item = values.find((value) => value.id === id);
    setSelected(id);
    setQuery("");
    if (!item) {
      setMappings({});
      setExpanded(false);
      onChange({});
      onTemplateMetaChange?.(null);
      setSwitchFeedback({
        name: "系统默认 · 2024 版 Word 模板",
        matchedCount: 0,
        source: "default",
        confirmed: true,
      });
      return;
    }
    const proposed = suggestTemplateMappings(item),
      selection = getTemplateSelection(id, item, proposed);
    const matchedCount = Object.values(proposed).filter(Boolean).length;
    const confirmed = Boolean(selection.templateMappingConfirmed);
    setMappings(proposed);
    setExpanded(!confirmed);
    setOnlyPending(!confirmed);
    onChange(selection);
    onTemplateMetaChange?.({
      id,
      name: item.name,
      matchedCount,
      confirmed,
    });
    setSwitchFeedback({
      name: item.name,
      matchedCount,
      source,
      confirmed,
    });
  };
  async function upload(file: File) {
    if (
      !file.name.toLowerCase().endsWith(".docx") ||
      file.size > 10 * 1024 * 1024 ||
      !file.size
    ) {
      setError("请选择 10 MB 以内的 DOCX 模板。");
      return;
    }
    setBusy(true);
    onBusyChange(true);
    setError("");
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch(endpoint, { method: "POST", body });
      const payload = await response.json();
      if (!response.ok || !payload.success)
        throw new Error(payload.error ?? "模板上传失败");
      const values = await load();
      if (!values.some((item) => item.id === payload.data.id))
        throw new Error("模板已上传，请刷新列表后选择。");
      choose(payload.data.id, values, "upload");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "模板上传失败");
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }
  const template = templates.find((item) => item.id === selected);
  const pending =
    template?.slots.filter(
      (slot) => slot.kind === "TOKEN" && !mappings[slot.id],
    ) ?? [];
  const ready = template
    ? Boolean(
        getTemplateSelection(selected, template, mappings)
          .templateMappingConfirmed,
      )
    : true;
  const filled = Object.values(mappings).filter(
    (value) => value && value !== "BLANK",
  ).length;
  const missingNarrative = template ? missingNarrativeFields(mappings) : [];
  const rows =
    template?.slots.filter(
      (slot) =>
        (!onlyPending || (slot.kind === "TOKEN" && !mappings[slot.id])) &&
        slot.label.toLowerCase().includes(query.toLowerCase()),
    ) ?? [];
  return (
    <section className="space-y-4" aria-label="报告模板设置">
      {switchFeedback && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            switchFeedback.confirmed
              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2
              className={`size-4 shrink-0 ${
                switchFeedback.confirmed ? "text-emerald-600" : "text-amber-600"
              }`}
            />
            <span>
              {switchFeedback.source === "upload"
                ? `已上传并匹配「${switchFeedback.name}」（共匹配 ${switchFeedback.matchedCount} 个填写位置）`
                : switchFeedback.source === "default"
                  ? `已切换为「${switchFeedback.name}」`
                  : `已切换为「${switchFeedback.name}」（共匹配 ${switchFeedback.matchedCount} 个填写位置）`}
            </span>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              switchFeedback.confirmed
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {switchFeedback.confirmed ? "可直接生成" : "请确认待匹配字段"}
          </span>
        </div>
      )}
      <div className="grid gap-2">
        <label
          className="text-sm font-medium text-slate-700"
          htmlFor={templateSelectId}
        >
          报告模板
        </label>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <FileText
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 z-10 size-5 -translate-y-1/2 text-sky-600"
            />
            <select
              className="w-full min-w-0 rounded-md border bg-white px-3 py-2 pl-10! open:border-sky-600! open:outline-none! focus:border-sky-600! focus:outline-none!"
              id={templateSelectId}
              value={selected}
              disabled={disabled || busy || loading}
              onChange={(event) => choose(event.target.value)}
            >
              <option value="">系统默认 · 2024 版</option>
              {templates.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <Link
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-sky-200 bg-white px-3 text-sm font-medium text-sky-800 transition-colors hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
            download
            href="/api/teacher/quality-reports/system-template"
          >
            <Download aria-hidden="true" className="size-4" />
            下载系统模板
          </Link>
        </div>
        <FileDropzone
          accept=".docx"
          ariaLabel="上传新报告模板"
          buttonLabel={busy ? "识别模板中…" : "上传模板"}
          compact
          description="支持拖拽或点击上传 .docx 教学质量报告模板。"
          disabled={disabled || busy}
          onFilesSelected={(files) => {
            const file = files[0];
            if (file) void upload(file);
          }}
          title="将 .docx 报告模板拖拽到此处，或点击上传"
        />
        <TemplateFormatHint>
          如果报告因格式或填写位置无法识别，请下载系统模板参考格式，调整后重新上传。
        </TemplateFormatHint>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
        >
          {error}{" "}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => {
              setError("");
              void load().catch((reason: unknown) =>
                setError(
                  reason instanceof Error ? reason.message : "模板加载失败",
                ),
              );
            }}
          >
            刷新模板列表
          </button>
        </p>
      )}
      {template ? (
        <div
          className={`rounded-xl border p-4 ${ready ? "border-emerald-100 bg-emerald-50/60" : "border-amber-200 bg-amber-50/60"}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              {ready ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              )}
              <div>
                <p className="text-sm font-medium text-slate-800">
                  {ready
                    ? `已匹配 ${filled} 个填写位置，可直接生成`
                    : pending.length
                      ? `${pending.length} 个位置需要选择填写内容`
                      : "请至少选择一项报告内容"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {ready
                    ? "生成时会采用下方对应关系；签名、审批和日期保留空白。"
                    : "只需处理未识别的位置，已匹配内容无需重复配置。"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  模板里的图表会按本次数据重画：识别每个图位原来的图表形式（柱状、饼图、雷达、散点等），沿用同样的大小和位置替换，不会留下模板里的旧数据。
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-expanded={expanded}
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-sky-700 hover:bg-white"
              onClick={() => {
                setExpanded(!expanded);
                if (!expanded) setOnlyPending(!ready);
              }}
            >
              {expanded ? "收起设置" : "查看 / 调整"}
              <ChevronDown
                className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`}
              />
            </button>
          </div>
          {ready &&
            template &&
            missingNarrative.length > narrativeFieldKeys.length / 2 && (
              <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-800">
                该模板只匹配到 {filled} 个位置；以下正文没有落点：
                {missingNarrative
                  .map((key) => reportTemplateFields[key])
                  .join("、")}
                ，生成结果会保留模板里的示例文字。建议改用「系统默认 · 2024
                版」，或在模板中把正文位置写成 {"{{成绩分析}} "}
                这类占位符后重新上传。
              </p>
            )}
          {expanded && (
            <div className="mt-4 border-t border-slate-200/70 pt-4">
              {" "}
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={onlyPending}
                  onClick={() => setOnlyPending(true)}
                  className={`rounded-lg px-3 py-1.5 text-xs ${onlyPending ? "bg-sky-700 text-white" : "bg-white text-slate-600"}`}
                >
                  待处理 {pending.length}
                </button>
                <button
                  type="button"
                  aria-pressed={!onlyPending}
                  onClick={() => setOnlyPending(false)}
                  className={`rounded-lg px-3 py-1.5 text-xs ${!onlyPending ? "bg-sky-700 text-white" : "bg-white text-slate-600"}`}
                >
                  全部 {template.slots.length}
                </button>
                <label className="ml-auto flex items-center gap-2 rounded-lg border bg-white px-2">
                  <Search className="h-3.5 w-3.5 text-slate-400" />
                  <input
                    aria-label="搜索模板填写位置"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="查找填写位置"
                    className="w-32 bg-transparent py-1.5 text-xs outline-none"
                  />
                </label>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {rows.map((slot) => (
                  <label
                    key={slot.id}
                    className="min-w-0 rounded-lg border border-slate-200 bg-white p-3"
                  >
                    <span className="mb-2 block text-xs font-medium break-words text-slate-600">
                      {slot.label}
                      {slot.kind === "TOKEN" && !mappings[slot.id]
                        ? " · 待选择"
                        : ""}
                    </span>
                    <select
                      aria-label={`对应字段：${slot.label}`}
                      value={mappings[slot.id] ?? ""}
                      className="w-full min-w-0 rounded-lg border bg-white p-2 text-sm"
                      disabled={disabled || busy}
                      onChange={(event) => {
                        const next = {
                          ...mappings,
                          [slot.id]: event.target.value,
                        };
                        setMappings(next);
                        onChange(
                          getTemplateSelection(selected, template, next),
                        );
                      }}
                    >
                      <option value="">
                        {slot.kind === "TOKEN" ? "请选择内容" : "不填此位置"}
                      </option>
                      <option value="BLANK">保留空白</option>
                      {Object.entries(reportTemplateFields).map(
                        ([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                ))}
              </div>
              {!rows.length && (
                <p className="py-5 text-center text-sm text-slate-500">
                  {onlyPending && !pending.length
                    ? "全部必填位置已匹配，可以直接生成报告。"
                    : "没有匹配的填写位置。"}
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          默认模板已配置完成，无需设置填写位置。
        </p>
      )}
      <details className="text-xs text-slate-500">
        <summary className="w-fit cursor-pointer text-sky-700">
          上传模板的格式说明
        </summary>
        <p className="mt-2 leading-6">
          支持 10 MB 以内的 DOCX。系统会按语义自动识别填写位置：封面「学 院 / 专
          业 / 年 级 / 班 级」标签行、课程信息表、《课程目标》条目、
          成绩构成与总结等正文示例段落、成绩分布表、课程目标达成度表，
          以及「课程目标N达成情况分析」分段。也可以在 Word 里写
          {" {{课程名称}} "}
          这类占位符，命中同名内容时会自动对应；认不出的位置再由你选择。
        </p>
      </details>
      {onConfirmClose && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
          <span className="text-xs text-slate-500">
            {switchFeedback
              ? "模板已更新，点击右侧按钮收起弹窗并继续生成"
              : "选择或上传模板后，点击右侧按钮确认使用"}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirmClose}
            className="rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#075985] disabled:opacity-50"
          >
            {selected ? "确认使用该模板" : "确认使用系统模板"}
          </button>
        </div>
      )}
    </section>
  );
}
