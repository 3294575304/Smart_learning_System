"use client";

import { useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { EditorDialog } from "@/components/assignments/editor-dialog";
import type { GradeColumns } from "@/services/quality-reports/grade-template";

type Props = { disabled?: boolean } & (
  { createBody: () => FormData } | { courseId: string; gradebookId: string }
);
type Detection = {
  sheet: number;
  header: number;
  sheets: string[];
  columns: { label: string; filled: number }[];
  mapping: GradeColumns;
  method: string;
  confidence: number | null;
};
type Preview = {
  fingerprint: string;
  filled: number;
  rows: {
    row: number;
    studentNo: string;
    name: string;
    existing: string;
    reason: string;
    score: number | null;
  }[];
};
const steps = ["上传模板", "确认列", "核对成绩", "导出"];
const primary =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50";
const secondary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-sky-400 disabled:opacity-50";
const field =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm";
export function GradeTemplateButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={secondary}
        disabled={props.disabled}
        onClick={() => setOpen(true)}
        title={
          props.disabled
            ? "请先保存成绩或更新试算"
            : "按学号和姓名匹配，保留已有成绩"
        }
      >
        <FileSpreadsheet className="size-4 text-sky-700" />
        上传模板并填充最终成绩
      </button>
      {open && <GradeTemplateDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}

function GradeTemplateDialog(props: Props & { close: () => void }) {
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File>();
  const [det, setDet] = useState<Detection>();
  const [mapping, setMapping] = useState<GradeColumns>({
    studentNo: -1,
    name: -1,
    score: -1,
  });
  const [header, setHeader] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [onlySkipped, setOnlySkipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const valid =
    Object.values(mapping).every((v) => v >= 0) &&
    new Set(Object.values(mapping)).size === 3;
  const changed = !!det && Number(header) !== det.header;
  async function run(
    action: "identify" | "preview" | "download",
    sheet?: number,
    row?: number,
  ) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setDone(false);
    try {
      const body =
        action !== "identify" && "createBody" in props
          ? props.createBody()
          : new FormData();
      body.set("template", file);
      body.set(
        "settings",
        JSON.stringify({
          action,
          ...(action === "identify"
            ? { sheet, header: row }
            : {
                sheet: det?.sheet,
                header: det?.header,
                mapping,
                fingerprint: preview?.fingerprint,
                ...("courseId" in props
                  ? { gradebookId: props.gradebookId, courseId: props.courseId }
                  : {}),
              }),
        }),
      );
      const response = await fetch(
        "/api/teacher/quality-reports/grade-template",
        { method: "POST", body },
      );
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        if (response.status === 409) setStep(1);
        setError(
          failure?.error ??
            (response.status === 403
              ? "没有权限访问此成绩。"
              : "操作失败，请重新尝试。"),
        );
        return;
      }
      if (action === "identify") {
        const data: Detection = (await response.json()).data;
        setDet(data);
        setHeader(String(data.header));
        setMapping(data.mapping);
        setPreview(undefined);
        setStep(1);
      } else if (action === "preview") {
        const data: Preview = (await response.json()).data;
        setPreview(data);
        setOnlySkipped(false);
        setStep(2);
      } else {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(await response.blob());
        link.download = file.name.replace(/\.xlsx?$/i, "") + "-已填总评.xlsx";
        link.click();
        const url = link.href;
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        setDone(true);
      }
    } catch {
      setError("无法完成请求，请检查网络并重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <EditorDialog
      open
      title="上传模板并填充最终成绩"
      busy={busy}
      showCloseButton
      panelClassName="max-w-3xl"
      onClose={props.close}
    >
      <ol className="my-5 grid grid-cols-4 gap-1 text-center text-xs">
        {steps.map((s, i) => (
          <li
            key={s}
            aria-current={i === step ? "step" : undefined}
            className={
              "rounded-lg py-2 font-semibold " +
              (step === i
                ? "bg-sky-700 text-white"
                : step > i
                  ? "bg-emerald-50 text-emerald-800"
                  : "bg-slate-100 text-slate-500")
            }
          >
            {i + 1} · {s}
          </li>
        ))}
      </ol>
      <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
        {step === 0 && (
          <>
            <label className="block cursor-pointer rounded-xl border border-dashed border-sky-300 bg-sky-50/50 p-6 text-center">
              <FileSpreadsheet className="mx-auto mb-3 size-8 text-sky-700" />
              <strong>{file?.name ?? "选择教务成绩录入模板"}</strong>
              <input
                className="mx-auto mt-3 block max-w-full text-xs file:mr-3 file:rounded-md file:bg-sky-100 file:px-3 file:py-2 file:text-sky-800"
                type="file"
                accept=".xls,.xlsx"
                onChange={(e) => {
                  setFile(e.target.files?.[0]);
                  setError("");
                  setDet(undefined);
                }}
              />
            </label>
            <p>
              支持 XLS、XLSX，最大 5 MB。只需学号、姓名和一个待填成绩列。AI
              仅接收列特征，识别后可手动调整。
            </p>
            <p className="text-xs text-slate-600">
              按模板顺序填写四舍五入后的整数总评，已有内容不覆盖。仅导出所选工作表的数据副本，原文件与系统成绩保持不变。
            </p>
          </>
        )}
        {step === 1 && det && (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex-1">
                工作表
                <select
                  className={field}
                  value={det.sheet}
                  onChange={(e) => void run("identify", Number(e.target.value))}
                >
                  {det.sheets.map((s, i) => (
                    <option key={i} value={i}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="w-28">
                表头行
                <input
                  className={field}
                  type="number"
                  min="1"
                  value={header}
                  onChange={(e) => setHeader(e.target.value)}
                />
              </label>
              <button
                type="button"
                className={secondary}
                disabled={Number(header) < 1}
                onClick={() => void run("identify", det.sheet, Number(header))}
              >
                重新识别
              </button>
            </div>
            <p className="rounded-lg bg-sky-50 p-3 text-sky-900">
              {changed
                ? "表头行已修改，请重新识别。"
                : det.method + " · 请核对三个对应列，尤其是待填成绩列。"}
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              {(["studentNo", "name", "score"] as const).map((k, i) => (
                <label key={k}>
                  {["学号", "姓名", "待填成绩"][i]}
                  <select
                    className={field}
                    value={mapping[k]}
                    onChange={(e) =>
                      setMapping({ ...mapping, [k]: Number(e.target.value) })
                    }
                  >
                    <option value={-1}>请选择列</option>
                    {det.columns.map((c, j) => (
                      <option key={j} value={j}>
                        {c.label}（已有 {c.filled} 项）
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {!valid && (
              <p className="text-amber-800">请为每一项选择不同的列。</p>
            )}
          </>
        )}
        {step >= 2 && preview && det && (
          <>
            <div className="rounded-xl bg-slate-50 p-4">
              <strong>
                {det.sheets[det.sheet]} · {det.columns[mapping.score]?.label}
              </strong>
              <p className="mt-1">
                可填 {preview.filled} 人，跳过{" "}
                {preview.rows.length - preview.filled} 行。
                {"courseId" in props
                  ? "已发布班级使用正式成绩快照，草稿使用已保存成绩。"
                  : "使用本次试算成绩。"}
              </p>
            </div>
            {step === 2 ? (
              <>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={onlySkipped}
                    onChange={(e) => setOnlySkipped(e.target.checked)}
                  />
                  只看跳过的行
                </label>
                <div className="max-h-80 overflow-auto rounded-lg border">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100">
                      <tr>
                        {[
                          "原行",
                          "学号",
                          "姓名",
                          "原内容",
                          "拟填总评",
                          "处理",
                        ].map((t) => (
                          <th className="p-2" key={t}>
                            {t}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows
                        .filter((r) => !onlySkipped || r.reason)
                        .map((r) => (
                          <tr key={r.row} className="border-t">
                            <td className="p-2">{r.row}</td>
                            <td className="p-2 font-mono">{r.studentNo}</td>
                            <td className="p-2">{r.name}</td>
                            <td className="max-w-32 truncate p-2">
                              {r.existing || "—"}
                            </td>
                            <td className="p-2 font-bold text-sky-800">
                              {r.score ?? "—"}
                            </td>
                            <td className="p-2">{r.reason || "可填写"}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  {onlySkipped && preview.filled === preview.rows.length && (
                    <p className="p-4">没有跳过的行。</p>
                  )}
                </div>
                {!preview.filled && (
                  <p className="text-amber-800">
                    未找到可填行，请返回核对学号、姓名和成绩列。
                  </p>
                )}
              </>
            ) : (
              <p>
                导出 XLSX
                数据副本，保留所选表的行序和其他列的值，公式按已有结果导出，不保留原格式、宏和其他工作表。
              </p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="text-emerald-700">
            成绩表已开始下载。关闭后可继续生成教学质量报告。
          </p>
        )}
        <div className="flex justify-between border-t pt-4">
          <button
            type="button"
            className={secondary}
            onClick={() => {
              if (step === 0) return props.close();
              setError("");
              setDone(false);
              setStep(step - 1);
            }}
          >
            {step ? "上一步" : "取消"}
          </button>
          <button
            type="button"
            className={primary}
            disabled={
              props.disabled ||
              !file ||
              (step === 1 && (!valid || changed)) ||
              (step >= 2 && !preview?.filled)
            }
            onClick={() => {
              if (step === 2) {
                setStep(3);
                return;
              }
              if (done) return props.close();
              void run(
                step === 0 ? "identify" : step === 1 ? "preview" : "download",
              );
            }}
          >
            {busy ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {step < 2 ? "正在识别与核对…" : "正在导出…"}
              </>
            ) : done ? (
              "完成"
            ) : (
              ["识别模板", "预览填充结果", "确认并继续", "下载已填成绩表"][step]
            )}
          </button>
        </div>
      </fieldset>
    </EditorDialog>
  );
}
