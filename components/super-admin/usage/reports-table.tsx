"use client";

import { useState } from "react";
import { AdminModal } from "@/components/ui/admin-modal";
import type {
  UsageReports,
  UsageReportMode,
  UsageReportRecord,
} from "@/services/super-admin/usage-reports-types";
import { sources, type Choice } from "./reports-filters";

const statusNames = {
  QUEUED: "排队中",
  PROCESSING: "生成中",
  SUCCEEDED: "已成稿",
  FAILED: "生成失败",
};
const auditNames = {
  READY: "就绪",
  NEEDS_REVIEW: "待核对",
  INCOMPLETE: "不完整",
};
const outcomeNames = {
  RETURNED: "已返回",
  FAILED: "失败",
  REJECTED: "发送前拦截",
};
const formatTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const time = (value: string | null) =>
  value ? formatTime.format(new Date(value)) : "—";
function aiText(row: UsageReportRecord) {
  return row.aiStatus === "FALLBACK"
    ? "规则回退"
    : row.aiStatus === "SUCCEEDED"
      ? "AI 生成"
      : "—";
}
function review(row: UsageReportRecord) {
  return row.status === "SUCCEEDED"
    ? [
        row.approved ? "已确认" : "待确认",
        row.downloaded ? "已取件" : "未取件",
      ].join(" · ")
    : "—";
}
function cost(value: number | null) {
  if (value === null) return "—";
  if (value > 0 && value < 0.0001) return "< ¥0.0001";
  return "¥" + value.toFixed(4);
}

function ReportDetails({
  row,
  onClose,
}: {
  row: UsageReportRecord;
  onClose: () => void;
}) {
  const facts = [
    ["学校", row.schoolName],
    [
      "课程",
      [row.courseName || "未关联课程", row.courseNo]
        .filter(Boolean)
        .join(" · "),
    ],
    ["教学班", row.classroom],
    ["授课教师", row.teacherName],
    ["发起人", [row.senderName, row.teacherNo].filter(Boolean).join(" · ")],
    ["数据来源", sources[row.source]],
    ["生成结果", statusNames[row.status]],
    ["正文来源", aiText(row)],
    ["报告初检", row.audit ? auditNames[row.audit] : null],
    ["确认与取件", review(row)],
    ["申请时间", time(row.createdAt)],
    ["开始时间", time(row.startedAt)],
    ["结束时间", time(row.completedAt)],
    ["确认时间", row.approved ? time(row.reviewedAt) : null],
    ["模板版本", row.templateVersion],
    ["提示词版本", row.promptVersion],
    ["报告模型", row.model],
    ["报告编号", row.id],
  ];
  return (
    <AdminModal
      open
      title={"教学质量报告生成详情 · V" + row.version}
      size="xl"
      description="时间均为北京时间"
      onClose={onClose}
      footer={
        <button
          type="button"
          autoFocus
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-50"
          onClick={onClose}
        >
          返回生成记录
        </button>
      }
    >
      <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="mt-0.5 [overflow-wrap:anywhere] text-slate-900">
              {value || "—"}
            </dd>
          </div>
        ))}
      </dl>
      <h4 className="mt-5 mb-2 border-t border-slate-200 pt-4 text-sm font-semibold">
        正文生成 · 模型调用记录
      </h4>
      {row.attempts.length ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap tabular-nums">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  {[
                    "记录时间",
                    "模型",
                    "结果",
                    "耗时",
                    "Token",
                    "估算费用",
                  ].map((h) => (
                    <th key={h} className="p-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {row.attempts.map((a, i) => (
                  <tr className="border-b border-slate-100" key={i}>
                    <td className="p-2">{time(a.createdAt)}</td>
                    <td className="p-2">{a.model || "—"}</td>
                    <td className="p-2">{outcomeNames[a.outcome]}</td>
                    <td className="p-2">{a.latencyMs} ms</td>
                    <td className="p-2">
                      {a.totalTokens?.toLocaleString("zh-CN") ?? "—"}
                    </td>
                    <td className="p-2">{cost(a.estimatedCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            仅展示可关联日志。发送前拦截不计入请求次数，缺少用量时费用显示为「—」。
          </p>
        </>
      ) : (
        <p className="text-xs text-slate-500">
          暂无关联日志，无法确认该版本的调用次数和费用。
        </p>
      )}
    </AdminModal>
  );
}

type SelectGroup = (mode: "course" | "sender", item: Choice) => void;
function Records({
  rows,
  select,
}: {
  rows: UsageReportRecord[];
  select: SelectGroup;
}) {
  const [current, setCurrent] = useState<UsageReportRecord>();
  return (
    <>
      <div className="usage-table-wrap">
        <table
          className="usage-table ur-table"
          aria-label="教学质量报告生成记录"
        >
          <thead>
            <tr>
              {[
                "课程与教学班",
                "发起人",
                "申请时间与版本",
                "生成结果",
                "确认与取件",
                "正文请求",
                "操作",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const count = row.attempts.filter(
                (a) => a.outcome !== "REJECTED",
              ).length;
              return (
                <tr key={row.id}>
                  <td>
                    {row.courseId ? (
                      <button
                        type="button"
                        className="usage-link"
                        onClick={() =>
                          select("course", {
                            id: row.courseId ?? "standalone",
                            name: row.courseName || "未关联课程",
                            code: row.courseNo,
                            schoolName: row.schoolName,
                          })
                        }
                      >
                        {row.courseName || "未关联课程"}
                      </button>
                    ) : (
                      <strong>未关联课程</strong>
                    )}
                    <small>
                      {[row.schoolName, row.classroom]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </td>
                  <td>
                    <button
                      className="usage-link"
                      type="button"
                      onClick={() =>
                        select("sender", {
                          id: row.senderId,
                          name: row.senderName,
                          code: row.teacherNo,
                          schoolName: row.schoolName,
                        })
                      }
                    >
                      {row.senderName}
                    </button>
                    {row.teacherNo && <small>{row.teacherNo}</small>}
                  </td>
                  <td>
                    <time dateTime={row.createdAt}>{time(row.createdAt)}</time>
                    <small>
                      V{row.version} · {sources[row.source]}
                    </small>
                  </td>
                  <td>
                    <span className="ur-status" data-result={row.status}>
                      {statusNames[row.status]}
                    </span>
                    {row.aiStatus && <small>{aiText(row)}</small>}
                  </td>
                  <td>{review(row)}</td>
                  <td>
                    {row.attempts.length ? count + " 次" : "—"}
                    {row.attempts.length > count && (
                      <small>拦截 {row.attempts.length - count} 次</small>
                    )}
                  </td>
                  <td>
                    <button
                      className="usage-link"
                      type="button"
                      aria-label={
                        "查看 " +
                        row.senderName +
                        " 的 V" +
                        row.version +
                        " 生成详情"
                      }
                      onClick={() => setCurrent(row)}
                    >
                      详情
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {current && (
        <ReportDetails row={current} onClose={() => setCurrent(undefined)} />
      )}
    </>
  );
}

export function ReportTable({
  data,
  mode,
  select,
}: {
  data: UsageReports;
  mode: UsageReportMode;
  select: SelectGroup;
}) {
  if (mode === "records")
    return <Records rows={data.records} select={select} />;
  const course = mode === "course";
  return (
    <div className="usage-table-wrap">
      <table
        className="usage-table ur-table"
        aria-label={course ? "按课程汇总" : "按发起人汇总"}
      >
        <thead>
          <tr>
            {[
              course ? "课程" : "发起人",
              course ? "发起人数" : "关联课程数",
              "申请",
              "成稿",
              "失败",
              "待完成",
              "规则回退",
              "确认 / 取件",
              "操作",
            ].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.groups.map((item) => (
            <tr key={item.id}>
              <td>
                <strong>{item.name}</strong>
                <small>
                  {[item.schoolName, item.code].filter(Boolean).join(" · ")}
                </small>
              </td>
              <td>{course ? item.senders : item.courses}</td>
              <td>{item.total}</td>
              <td>{item.succeeded}</td>
              <td>{item.failed}</td>
              <td>{item.pending}</td>
              <td>{item.fallback}</td>
              <td>
                {item.approved} / {item.downloaded}
              </td>
              <td>
                <button
                  className="usage-link"
                  type="button"
                  onClick={() => select(mode, item)}
                >
                  查看记录
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
