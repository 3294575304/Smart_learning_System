"use client";
import { ChevronDown } from "lucide-react";
import { FileDropzone } from "@/components/ui/file-dropzone";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import { useRef, useState } from "react";
import {
  bodyParagraphs,
  extractHistory,
  issueSentences,
  matchHistoryValues,
} from "@/services/quality-reports/history";

async function readWord(file: File) {
  if (
    !/\.docx$/i.test(file.name) ||
    file.size > 10 * 1024 * 1024 ||
    ![
      "",
      "application/octet-stream",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ].includes(file.type)
  )
    throw new Error();
  const { Unzip, UnzipInflate } = await import("fflate");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 80 || bytes[1] !== 75) throw new Error();
  let size = 0,
    done = false,
    count = 0,
    found = false;
  const blocks: Uint8Array[] = [];
  const zip = new Unzip((entry) => {
    if (++count > 1500) throw new Error();
    if (entry.name !== "word/document.xml") return;
    if (found) throw new Error();
    found = true;
    entry.ondata = (error, data, final) => {
      if (error || (size += data.length) > 5 * 1024 * 1024) throw new Error();
      blocks.push(data);
      done = final;
    };
    entry.start();
  });
  zip.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 4096)
    zip.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
  if (!done) throw new Error();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const xml =
    blocks.map((b) => decoder.decode(b, { stream: true })).join("") +
    decoder.decode();
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error();
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (
    doc.documentElement.localName !== "document" ||
    doc.querySelector("parsererror")
  )
    throw new Error();
  const paragraphs = Array.from(doc.getElementsByTagNameNS("*", "p"));
  const lines = paragraphs.map((p) =>
    p.children.length
      ? Array.from(
          p.getElementsByTagNameNS("*", "t"),
          (t) => t.textContent,
        ).join("")
      : p.textContent,
  );
  const included = bodyParagraphs(lines.map((line) => line ?? ""));
  const excluded = new Set(paragraphs.filter((_, i) => !included[i]));
  const result = extractHistory(lines.join("\n"));
  // 系统模板最终数值位于“权重”所在行末列，优先于正文中的示例及往年引用。
  for (const table of Array.from(doc.getElementsByTagNameNS("*", "tbl"))) {
    const first = table.getElementsByTagNameNS("*", "p")[0];
    if (first && excluded.has(first)) continue;
    const rows = Array.from(table.children).filter(
      (node) => node.localName === "tr",
    );
    if (!/达成度A\/B/u.test((rows[0]?.textContent ?? "").replace(/\s/g, "")))
      continue;
    for (const row of rows) {
      const cells = Array.from(row.children)
        .filter((n) => n.localName === "tc")
        .map((n) => n.textContent?.trim() ?? "");
      const last = cells.at(-1) ?? "";
      if (
        cells[1] === "权重" &&
        /^\d{1,3}$/.test(cells[0]) &&
        /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(last)
      )
        result.means[Number(cells[0])] = last;
    }
  }
  return result;
}
type Mode = "NONE" | "PLATFORM" | "UPLOAD";
const field =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm w-full";
export function ReportHistoryStep({
  options,
  courseId,
  selectionRef,
  outcomes,
}: {
  courseId?: string;
  selectionRef?: React.Ref<HTMLInputElement>;
  options: { id: string; label: string }[];
  outcomes: { sourceCode?: string; code: string; title: string }[];
}) {
  const [identified, setIdentified] = useState(false);
  const [observation, setObservation] = useState("");
  const [filename, setFilename] = useState("");
  const [mode, setMode] = useState<Mode>(courseId ? "NONE" : "UPLOAD"),
    [reportId, setReport] = useState(""),
    [term, setTerm] = useState(""),
    [problem, setProblem] = useState(""),
    [plan, setPlan] = useState(""),
    [surveyValues, setSurveyValues] = useState<Record<string, string>>({}),
    [means, setMeans] = useState<Record<number, string>>({}),
    [systemValues, setSystemValues] = useState<
      { code: string; average: number }[]
    >([]),
    [state, setState] = useState(""),
    sequence = useRef(0);
  const matched = new Map(
    matchHistoryValues(
      outcomes.map((o) => ({ code: o.sourceCode ?? o.code })),
      systemValues,
    ).map((v) => [v.code, String(v.average)]),
  );
  const scores = outcomes.map((o, i) =>
    mode === "PLATFORM"
      ? (matched.get(o.sourceCode ?? o.code) ?? "")
      : (means[i + 1] ?? ""),
  );
  const values = outcomes.flatMap((o, i) =>
    scores[i]?.trim()
      ? [
          {
            code: o.sourceCode ?? o.code,
            average: Number(scores[i]),
            ...(mode === "UPLOAD" && surveyValues[o.code]?.trim()
              ? { survey: Number(surveyValues[o.code]) }
              : {}),
          },
        ]
      : [],
  );
  const invalidSurvey = values.some(
    ({ survey }) =>
      survey !== undefined &&
      (!Number.isFinite(survey) || survey < 0 || survey > 1),
  );
  const ready =
    state === "ready" &&
    (mode === "PLATFORM"
      ? reportId && (problem.trim() || plan.trim() || values.length > 0)
      : term.trim() &&
        (problem.trim() || plan.trim() || values.length) &&
        values.every(
          (v) => Number.isFinite(v.average) && v.average >= 0 && v.average <= 1,
        ));
  function reset() {
    setIdentified(false);
    setObservation("");
    setFilename("");
    sequence.current++;
    setMeans({});
    setSurveyValues({});
    setSystemValues([]);
    setState("");
    setTerm("");
    setProblem("");

    setPlan("");

    setReport("");
  }
  async function identify(
    summary: string | undefined,
    action: string,
    fallback: string,
    id: number,
  ) {
    const context = [
      (summary || fallback).slice(0, 3000),
      action.slice(0, 2999),
    ]
      .join("\n")
      .trim();
    if (context) {
      setState("identifying");
      try {
        const response = await fetch(
          "/api/teacher/quality-reports/history-issues",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ context }),
            signal: AbortSignal.timeout(16000),
          },
        );
        if (response.ok) {
          const selection = (await response.json()).data?.selection;
          if (selection && Array.isArray(selection.indices)) {
            const sentences = issueSentences(context);
            const collect = (indices: number[]) =>
              indices
                .map((i) => sentences[i])
                .join("\n")
                .slice(0, 3000);
            if (sequence.current === id) setIdentified(true);
            return {
              problem: collect(selection.indices),
              plan: collect(selection.planIndices) || action,
            };
          }
        }
      } catch {
        // 网络中断或超时仍可展示规则提取结果。
      }
    }
    return { problem: fallback, plan: action };
  }
  async function readSystem(report: string) {
    reset();
    setReport(report);
    if (!report) return;
    const id = sequence.current;
    setState("loading");
    try {
      const base = courseId
        ? "/api/teacher/courses/" + courseId + "/quality-reports"
        : "/api/teacher/quality-reports/standalone";
      const response = await fetch(
        base + "?historyReportId=" + encodeURIComponent(report),
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error();
      const { data } = (await response.json()) as {
        data: {
          term: string;
          problem: string;
          context?: string;
          action: string;
          values: { code: string; average: number }[];
        };
      };
      if (sequence.current !== id) return;
      const selected = await identify(
        data.context,
        data.action,
        data.problem,
        id,
      );
      if (sequence.current !== id) return;
      setSystemValues(data.values);
      setTerm(data.term);
      setProblem(selected.problem);
      setPlan(selected.plan);

      setState("ready");
    } catch {
      if (sequence.current === id) setState("error");
    }
  }
  async function load(file?: File) {
    reset();
    if (!file) return;
    const id = sequence.current;
    setFilename(file.name);
    setState("loading");
    try {
      const result = await readWord(file);
      if (sequence.current !== id) return;
      setTerm(result.term || "上一轮");
      const selected = await identify(
        result.context,
        result.action,
        result.problem,
        id,
      );
      if (sequence.current !== id) return;
      setProblem(selected.problem);
      setPlan(selected.plan);

      setMeans(result.means);
      setState("ready");
    } catch {
      if (sequence.current === id) setState("error");
    }
  }
  const content = (
    <div className="space-y-3 text-sm">
      {courseId && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold text-slate-900">
            <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] text-sky-700">
              04
            </span>
            历史报告（选填）
          </h3>
          <div className="inline-flex flex-wrap gap-1 rounded-[4px] bg-slate-100 p-0.5">
            {(
              [
                ["NONE", "跳过对比"],
                ["PLATFORM", "系统报告"],
                ["UPLOAD", "上传历史报告"],
              ] as const
            ).map(([key, label]) => (
              <button
                type="button"
                key={key}
                aria-pressed={mode === key}
                className={`rounded-[3px] px-2.5 py-1 text-xs font-medium transition ${
                  mode === key
                    ? "bg-white text-[#0369a1] shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                onClick={() => {
                  if (mode !== key) {
                    reset();
                    setMode(key);
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {mode !== "NONE" && (
        <>
          <p className="text-xs leading-5 text-slate-500">
            {mode === "PLATFORM"
              ? "同一课程分类下，每个班级只显示最新正式版。请确认两轮课程目标和评价口径一致。"
              : "请选择上一轮评价口径一致的报告。"}
            两期均有达成度的课程目标将在“持续改进措施”下方展示对比图。
          </p>
          {mode === "PLATFORM" ? (
            options.length ? (
              <select
                aria-label="选择历史报告"
                className={field}
                value={reportId}
                onChange={(e) => {
                  void readSystem(e.target.value);
                }}
              >
                <option value="">请选择学期、课程和班级</option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <p>该分类下暂无已确认的班级报告，可上传 Word 或跳过。</p>
            )
          ) : (
            <FileDropzone
              compact
              accept=".docx"
              title="将历史报告拖到此处，或点击选择文件"
              description="支持 DOCX，最大 10 MB。原件在本机解析，课程总结和改进措施经脱敏后用于 AI 识别。"
              selectedSummary={filename}
              onFilesSelected={(files) => {
                if (files.length === 1) void load(files[0]);
                else {
                  reset();
                  setState("error");
                }
              }}
            />
          )}
          {!courseId && state && (
            <button
              type="button"
              className="text-xs font-medium text-sky-700 hover:underline"
              onClick={reset}
            >
              移除文件
            </button>
          )}
          {state === "identifying" && (
            <TaskProgressStrip
              className="sl-fade-slide"
              hint="正在提取上一轮教学质量报告中的问题清单与改进举措…"
              label="AI 正在识别上一轮教学问题和改进方案…"
              tone="ai"
            />
          )}
          {state === "loading" && (
            <TaskProgressStrip
              className="sl-fade-slide"
              label="正在读取历史报告…"
              tone="brand"
            />
          )}
          {state === "error" && (
            <p role="alert" className="text-red-700">
              {mode === "PLATFORM" ? (
                <>
                  报告不可用或读取失败。
                  <button
                    type="button"
                    className="underline"
                    onClick={() => void readSystem(reportId)}
                  >
                    重新读取
                  </button>
                </>
              ) : (
                "请重试并选择一份包含课程目标或持续改进内容的有效 DOCX。"
              )}
            </p>
          )}
          {state === "ready" &&
            (ready ? (
              <details className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
                <summary className="cursor-pointer text-sm font-medium text-slate-700">
                  上一轮报告详情
                  <span className="ml-2 text-xs font-normal text-slate-500">
                    已读取 · 点击查看或补充
                  </span>
                </summary>
                <div className="space-y-3 rounded-lg bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>{term}</strong>
                    <span role="status" className="text-xs text-slate-500">
                      已匹配 {values.length} / {outcomes.length} 个目标
                    </span>
                  </div>
                  {outcomes.map((o, i) => (
                    <div
                      key={o.code}
                      className="flex items-center justify-between gap-3"
                    >
                      <span>
                        {o.code} · {o.title}
                      </span>
                      <span className="shrink-0 font-medium tabular-nums">
                        {scores[i] ? Number(scores[i]).toFixed(4) : "未匹配"}
                      </span>
                      {mode === "UPLOAD" && scores[i] && (
                        <label className="flex items-center gap-2 text-xs">
                          问卷值（选填）
                          <input
                            type="number"
                            step="any"
                            min="0"
                            max="1"
                            aria-label={o.code + " 上一轮问卷值"}
                            className="w-24 rounded border px-2 py-1"
                            placeholder="0～1"
                            value={surveyValues[o.code] ?? ""}
                            onChange={(event) =>
                              setSurveyValues({
                                ...surveyValues,
                                [o.code]: event.target.value,
                              })
                            }
                          />
                        </label>
                      )}
                    </div>
                  ))}
                  {invalidSurvey && (
                    <p role="alert" className="text-red-700">
                      问卷值应在 0 到 1 之间，请修正或留空。
                    </p>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {identified
                    ? "AI 已筛选原文，方案缺失时保留原报告措施"
                    : "已使用规则提取原文"}
                </p>
                {[
                  ["上一轮教学问题", problem],
                  ["上一轮改进方案", plan],
                ].map(([title, text]) => (
                  <div key={title}>
                    <h4 className="mb-2 font-medium">{title}</h4>
                    <p className="max-h-72 overflow-auto rounded-lg border border-slate-200 px-4 py-3 leading-7 break-words whitespace-pre-wrap">
                      {text || "未识别到相关原文"}
                    </p>
                  </div>
                ))}
                <label className="block">
                  <span className="mb-2 block font-medium">
                    本轮实施结果与观察（选填）
                  </span>
                  <textarea
                    className={field + " resize-y leading-7"}
                    rows={4}
                    maxLength={1000}
                    value={observation}
                    onChange={(e) => setObservation(e.target.value)}
                    placeholder="可简述本轮实际做法、观察到的变化及仍有的困难，请勿填写学生个人信息。"
                  />
                </label>
              </details>
            ) : (
              <p role="alert">
                未识别到可用的课程目标或教学问题，请更换报告或跳过对比。
              </p>
            ))}
          <input
            type="hidden"
            ref={selectionRef}
            name="historySelection"
            value={
              ready && !invalidSurvey
                ? JSON.stringify(
                    mode === "PLATFORM"
                      ? {
                          mode,
                          reportId,
                          problem,
                          action: "",
                          plan,
                          result: observation,
                        }
                      : {
                          mode,
                          term,
                          values,
                          problem,
                          action: "",
                          plan,
                          result: observation,
                        },
                  )
                : !courseId && !state
                  ? ""
                  : "pending"
            }
          />
        </>
      )}
    </div>
  );
  if (courseId)
    return (
      <section className="border-t border-slate-200 pt-5">{content}</section>
    );
  return (
    <details className="group rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 open:bg-white">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-slate-700">
        <span className="flex items-center gap-2">
          <ChevronDown className="size-4 text-slate-400 transition group-open:rotate-180" />
          附加上一轮报告（选填）
        </span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
          {!state
            ? "无报告可直接跳过"
            : ready
              ? "已读取上一轮报告"
              : state === "error" || state === "ready"
                ? "请更换或移除文件"
                : "正在读取…"}
        </span>
      </summary>
      <div className="mt-4">{content}</div>
    </details>
  );
}
