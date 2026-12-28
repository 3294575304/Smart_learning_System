"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import type { Report } from "@/services/accreditation/calculation.mjs";
import {
  BookOpenCheck,
  GraduationCap,
  Network,
  ShieldCheck,
  Download,
  Upload,
  Plus,
  X,
  RefreshCw,
} from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import type { readAccreditation } from "@/services/accreditation/service";
import {
  courseSourceChanged,
  planSchema,
  type Plan,
} from "@/services/accreditation/schemas";

type Payload = Awaited<ReturnType<typeof readAccreditation>>;
const actionLabels: Record<string, string> = {
  manual: "手工报送",
  managers: "专业授权",
  archive: "归档",
  export: "导出",
  plan: "培养方案修订",
  binding: "正式结果绑定",
  cycle: "新建批次",
};
const button =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-40";
const primary =
  button + " !border-slate-900 !bg-slate-900 !text-white hover:!bg-slate-800";
const field =
  "min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100";
const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";
const value = (n: number | null | undefined) =>
  n == null ? "待完成" : n.toFixed(4);
function saveFile(name: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AccreditationWorkspace({
  preview,
  initialTab = "instances",
}: {
  preview?: (
    cycleId: string,
    input?: Record<string, unknown>,
  ) => Promise<Response>;
  initialTab?: string;
}) {
  const apiBase = "/api/accreditation";
  const [data, setData] = useState<Payload | null>(null);
  const [selected, setSelected] = useState("");
  const [cycleId, setCycleId] = useState("");
  const [tab, setTab] = useState(initialTab);
  function navigateTab(section: string) {
    setTab(section);
    if (!preview) {
      const prefix = window.location.pathname.startsWith("/admin/")
        ? "/admin"
        : "/teacher";
      window.history.replaceState(
        null,
        "",
        prefix + "/accreditation/" + section + window.location.search,
      );
    }
  }
  const [resultCourse, setResultCourse] = useState("");
  const [pointSearch, setPointSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Plan | null>(null);
  const [courseEdit, setCourseEdit] = useState("");
  const [reason, setReason] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [majorName, setMajorName] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [grantIds, setGrantIds] = useState<string[]>([]);
  const [collegeGrantIds, setCollegeGrantIds] = useState<string[]>([]);
  const latest = useRef(0);
  const [loading, setLoading] = useState(false);
  const load = useCallback(
    async (id: string, cycle: string) => {
      const requestId = ++latest.current;
      setLoading(true);
      try {
        const query = new URLSearchParams();
        if (id) query.set("workspaceId", id);
        if (cycle) query.set("cycleId", cycle);
        const response = preview
          ? await preview(cycle)
          : await fetch(apiBase + "?" + query, {
              cache: "no-store",
            });
        const result = await response.json();
        if (!response.ok || !result.success)
          throw Error(result.error || "读取失败");
        if (requestId !== latest.current) return;
        const next = result.data as Payload;
        setData(next);
        setError("");
        if (next.workspace) {
          setSelected(next.workspace.id);
          if (!preview) {
            const url = new URL(window.location.href);
            url.searchParams.set("workspaceId", next.workspace.id);
            url.searchParams.set("cycleId", next.workspace.cycleId);
            window.history.replaceState(null, "", url);
          }
          setCycleId(next.workspace.cycleId);
          setGrantIds(next.workspace.managerIds);
        }
        setCollegeId((prev) => prev || next.colleges[0]?.id || "");
      } catch (e) {
        if (requestId === latest.current)
          setError(e instanceof Error ? e.message : "无法连接系统");
      } finally {
        if (requestId === latest.current) setLoading(false);
      }
    },
    [preview],
  );
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    void load(query.get("workspaceId") ?? "", query.get("cycleId") ?? "");
  }, [load]);
  useEffect(() => {
    const college = data?.colleges.find((c) => c.id === collegeId);
    setCollegeGrantIds(college?.managerIds ?? []);
  }, [data?.colleges, collegeId]);
  const workspace = data?.workspace,
    state = workspace?.state;
  const cycle = state?.cycles.find((c) => c.id === workspace?.cycleId),
    report = workspace?.report;
  const manager = workspace?.manager ?? false;
  async function mutate(
    input: Record<string, unknown>,
    onExport?: (report: Report) => void,
  ) {
    if (busy || loading) return false;
    if (
      (input.action === "collegeManagers" || input.action === "managers") &&
      !window.confirm(
        "确认替换当前管理员授权名单？移除的账号将失去对应管理权限。",
      )
    )
      return false;
    if (
      input.action === "plan" &&
      state &&
      draft &&
      state.cycles.some((c) =>
        state.courses.some((old) => {
          if (!c.submitted[old.name] && !c.bindings[old.name]) return false;
          const next = draft.courses.find((x) => x.name === old.name);
          return courseSourceChanged(old, next);
        }),
      ) &&
      !window.confirm(
        "变更任课教师、关联课程或课程目标会清除受影响课程在所有未归档批次中的报送和绑定，确认保存？",
      )
    )
      return false;
    setBusy(true);
    setNotice("");
    try {
      const body = {
        workspaceId: workspace?.id,
        revision: workspace?.revision,
        ...input,
      };
      const response = preview
        ? await preview(cycleId, body)
        : await fetch(apiBase, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw Error(result.error || "保存失败");
      if (input.action === "export" && onExport) onExport(result.data.report);
      if (input.action === "college") {
        setCollegeName("");
        setCollegeId(result.data.id);
      }
      if (input.action === "workspace") setMajorName("");
      const id = input.action === "workspace" ? result.data.id : selected;
      await load(id, input.action === "workspace" ? "" : cycleId);
      setDraft(null);
      setNotice(
        input.action === "export" ? "文件已导出，操作已记录。" : "已保存。",
      );
      return true;
    } catch (e) {
      setNotice("操作失败：" + (e instanceof Error ? e.message : "请重试"));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function importPlan(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !state) return;
    setBusy(true);
    try {
      if (!file.size || file.size > 20 * 1024 * 1024)
        throw Error("请选择 20 MB 以内的非空文件");
      const isPdf = /\.pdf$/i.test(file.name);
      if (
        (!isPdf && !/\.json$/i.test(file.name)) ||
        (file.type &&
          !(
            isPdf
              ? ["application/pdf"]
              : ["application/json", "text/json", "text/plain"]
          ).includes(file.type))
      )
        throw Error("请选择 PDF 或 JSON 培养方案");
      if (isPdf && (await file.slice(0, 5).text()) !== "%PDF-")
        throw Error("PDF 文件内容无效");
      let incoming: unknown;
      if (isPdf) {
        const { extractPDF } =
          await import("@/services/accreditation/pdf-import.mjs");
        incoming = await extractPDF(
          await file.arrayBuffer(),
          file.name,
          (n, all) => setNotice(`正在提取培养方案 ${n}/${all} 页`),
        );
      } else incoming = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
      setDraft(
        planSchema.parse({
          threshold: state.threshold,
          source: file.name,
          ...(incoming as object),
          name: state.name,
          version: state.version,
          confirmed: false,
        }),
      );
      setCourseEdit("");
      setReason("导入培养方案：" + file.name);
      setNotice("已进入核对区，尚未写入。请确认权重、教师分配与课程目标映射。");
    } catch (e) {
      setNotice(
        "导入失败：" + (e instanceof Error ? e.message : "请核对文件格式"),
      );
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }
  function edit(course = "") {
    if (!state) return;
    setDraft(planSchema.parse(structuredClone(state)));
    setCourseEdit(course);
    setNotice("");
    setReason("");
  }
  function updateDraft(fn: (plan: Plan) => void) {
    setDraft((old) => {
      if (!old) return old;
      const next = structuredClone(old);
      fn(next);
      return next;
    });
  }
  async function exportReport() {
    if (!report || !state || !cycle) return;
    await mutate(
      {
        action: "export",
        cycleId: cycle.id,
        reason: "导出毕业要求评价报告",
        format: "report",
      },
      (report) => {
        const rows: (string | number | null)[][] = [
          ["专业", state.name, "批次", cycle.name],
          ["状态", report.ready ? "完整评价" : "未完成，不可作为正式结果"],
          ["毕业要求", "名称", "达成度", "最低观测点"],
        ];
        report.requirements.forEach((r) =>
          rows.push([r.id, r.name, r.value, r.minimum.join("、")]),
        );
        rows.push([], ["观测点", "达成度", "未完成原因"]);
        report.points.forEach((p) =>
          rows.push([p.id, p.value, p.issues.join("；")]),
        );
        saveFile(
          state.name + "-" + cycle.name + ".csv",
          rows
            .map((r) =>
              r
                .map((x) => {
                  const text = String(x ?? "");
                  const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
                  return '"' + safe.replaceAll('"', '""') + '"';
                })
                .join(","),
            )
            .join("\r\n"),
          "text/csv;charset=utf-8",
        );
      },
    );
  }
  if (!data)
    return (
      <div className={card}>
        <p className="text-sm text-slate-500">
          {error || "正在读取工程教育认证工作区…"}
        </p>
        {error && (
          <button className={button} onClick={() => void load("", "")}>
            重新加载
          </button>
        )}
      </div>
    );
  const college = data.colleges.find((c) => c.id === collegeId);

  const tabs = manager
    ? [
        ["instances", "专业实例"],
        ["overview", "毕业要求达成度"],
        ["points", "指标点管理"],
        ["plan", "培养方案"],
        ["courses", "课程结果汇总"],
        ["permissions", "专业与权限"],
        ["audit", "操作记录"],
      ]
    : [
        ["courses", "课程结果汇总"],
        ...(data.user.role === "ADMIN" || data.colleges.length
          ? [["permissions", "学院与专业"]]
          : []),
      ];
  const currentTab =
    !workspace && (data.user.role === "ADMIN" || data.colleges.length > 0)
      ? "permissions"
      : tabs.some((t) => t[0] === tab)
        ? tab
        : tabs[0][0];
  return (
    <div className="accreditation-workspace w-full min-w-0 space-y-5">
      <PageHeader
        eyebrow="教学质量 / 专业评价"
        title={
          currentTab === "instances"
            ? "专业实例"
            : currentTab === "points"
              ? "指标点管理"
              : currentTab === "courses"
                ? "课程结果汇总"
                : currentTab === "overview"
                  ? "专业达成度"
                  : "工程教育认证"
        }
        description="按专业和年级组织评价，汇总课程目标结果，追溯毕业要求达成情况。"
        actions={
          <>
            <button
              className={button}
              disabled={busy || loading}
              onClick={() => void load(selected, cycleId)}
            >
              <RefreshCw size={16} />
              {loading ? "正在读取…" : "刷新正式结果"}
            </button>
            {manager && (
              <button
                className={button}
                disabled={busy || loading}
                onClick={exportReport}
              >
                <Download size={16} />
                导出报告
              </button>
            )}
          </>
        }
      />
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"
        >
          {error}
          <button
            className="ml-4 underline"
            onClick={() => void load(selected, cycleId)}
          >
            重试
          </button>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="flex items-start justify-between rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-800"
        >
          {notice}
          <button aria-label="关闭提示" onClick={() => setNotice("")}>
            <X size={16} />
          </button>
        </div>
      )}
      <div className={card + " flex flex-wrap items-center gap-4 !p-4"}>
        <label className="flex items-center gap-3 text-sm text-slate-500">
          专业
          <select
            className={field}
            disabled={busy || loading}
            value={selected}
            onChange={(e) => {
              setResultCourse("");
              void load(e.target.value, "");
            }}
          >
            <option value="">选择专业</option>
            {data.workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.collegeName} / {w.name}
              </option>
            ))}
          </select>
        </label>
        {state && (
          <label className="flex items-center gap-3 text-sm text-slate-500">
            评价批次
            <select
              className={field}
              disabled={busy || loading}
              value={cycleId}
              onChange={(e) => {
                void load(selected, e.target.value);
              }}
            >
              {state.cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.locked ? " · 已归档" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="ml-auto rounded-md bg-sky-50 px-3 py-1 text-xs text-sky-700">
          {data.user.role === "ADMIN"
            ? "学校管理员"
            : workspace?.collegeManager ||
                (!workspace && data.colleges.length > 0)
              ? "学院管理员"
              : manager
                ? "专业管理员"
                : "任课教师"}{" "}
          · {data.user.name}
        </span>
      </div>
      <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
        {tabs.map(([id, name]) => (
          <button
            key={id}
            onClick={() => navigateTab(id)}
            className={
              "rounded-lg px-4 py-2 text-sm " +
              (currentTab === id
                ? "bg-white font-medium text-sky-700 shadow-sm"
                : "text-slate-500 hover:bg-white/60")
            }
          >
            {name}
          </button>
        ))}
      </div>
      {!workspace && (
        <div className={card + " py-8 text-center text-sm text-slate-500"}>
          尚无已分配的专业。
          {data.user.role === "ADMIN"
            ? "请先建立学院和专业。"
            : "学院管理员可授权专业管理员，并在培养方案中分配任课教师。"}
        </div>
      )}
      {manager && state && currentTab === "instances" && (
        <section className={card}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-900">专业实例列表</h2>
              <p className="mt-1 text-sm text-slate-500">
                每个实例对应一个年级或评价批次，课程结果分别归集。
              </p>
            </div>
            <button
              className={button}
              onClick={() => navigateTab("permissions")}
            >
              <Plus size={16} />
              新建评价实例
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  {[
                    "实例编号",
                    "专业实例",
                    "培养方案",
                    "支撑课程",
                    "已关联课程",
                    "指标点",
                    "状态",
                    "操作",
                  ].map((x) => (
                    <th
                      className="px-4 py-3 font-medium whitespace-nowrap"
                      key={x}
                    >
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.cycles.map((c) => (
                  <tr key={c.id} className="border-t border-slate-100">
                    <td className="px-4 py-4 font-mono text-xs text-slate-500">
                      {c.id.length > 12 ? c.id.slice(0, 8) : c.id}
                    </td>
                    <td className="px-4 py-4 font-medium">
                      {c.name} · {state.name}
                    </td>
                    <td className="px-4 py-4 text-slate-500">
                      {state.version}
                    </td>
                    <td className="px-4 py-4">{state.courses.length}</td>
                    <td className="px-4 py-4">
                      {Object.keys(c.bindings ?? {}).length}
                    </td>
                    <td className="px-4 py-4">{state.points.length}</td>
                    <td className="px-4 py-4">
                      <span className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">
                        {c.locked ? "已归档" : "评价中"}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex gap-4">
                        <button
                          className="font-medium whitespace-nowrap text-sky-700"
                          onClick={() => {
                            navigateTab("courses");
                            void load(selected, c.id);
                          }}
                        >
                          管理课程
                        </button>
                        <button
                          className="font-medium whitespace-nowrap text-sky-700"
                          onClick={() => {
                            navigateTab("overview");
                            void load(selected, c.id);
                          }}
                        >
                          查看达成度
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {manager && state && currentTab === "points" && (
        <section className={card}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-900">毕业要求指标点</h2>
              <p className="mt-1 text-sm text-slate-500">
                核对指标点、课程支撑关系和权重，毕业要求取所属指标点最低值。
              </p>
            </div>
            <input
              className={field}
              placeholder="搜索编号、描述或课程"
              aria-label="搜索指标点"
              value={pointSearch}
              onChange={(e) => setPointSearch(e.target.value)}
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  {[
                    "指标点",
                    "毕业要求",
                    "指标点描述",
                    "支撑课程",
                    "权重合计",
                    "操作",
                  ].map((x) => (
                    <th
                      className="px-4 py-3 font-medium whitespace-nowrap"
                      key={x}
                    >
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.points
                  .filter((p) =>
                    (
                      p.id +
                      p.description +
                      p.supports.map((s) => s.course).join("")
                    ).includes(pointSearch),
                  )
                  .map((p) => {
                    const sum = p.supports.reduce((n, s) => n + s.weight, 0);
                    return (
                      <tr key={p.id} className="border-t border-slate-100">
                        <td className="px-4 py-4 font-medium">{p.id}</td>
                        <td className="px-4 py-4">
                          {state.requirements[Number(p.id.split("-")[0]) - 1]}
                        </td>
                        <td className="min-w-64 px-4 py-4 text-slate-500">
                          {p.description}
                        </td>
                        <td className="px-4 py-4">{p.supports.length}</td>
                        <td
                          className={
                            "px-4 py-4 tabular-nums " +
                            (Math.abs(sum - 1) > 1e-6
                              ? "text-amber-700"
                              : "text-slate-600")
                          }
                        >
                          {sum.toFixed(2)}
                          {Math.abs(sum - 1) > 1e-6 ? " · 待核对" : ""}
                        </td>
                        <td className="px-4 py-4">
                          <button
                            className="font-medium whitespace-nowrap text-sky-700"
                            onClick={() => edit()}
                            disabled={state.cycles.some((c) => c.locked)}
                          >
                            支撑关系与权重
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {manager && state && report && currentTab === "overview" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="毕业要求"
              value={state.requirements.length}
              icon={GraduationCap}
              hint="取所属观测点最低值"
            />
            <StatCard
              label="评价观测点"
              value={state.points.length}
              icon={Network}
              hint="培养方案附表1支撑关系"
            />
            <StatCard
              label="课程目标结果"
              value={
                Object.values(cycle?.submitted ?? {}).filter(Boolean).length +
                " / " +
                state.courses.length
              }
              icon={BookOpenCheck}
              hint="直连正式结果或教师有据填报"
            />
            <StatCard
              label="评价状态"
              value={report.ready ? "数据齐备" : "待完善"}
              icon={ShieldCheck}
              hint={state.confirmed ? "方案已确认" : "方案待确认"}
            />
          </div>
          <div className={card}>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-slate-800">毕业要求达成度</h2>
                <p className="mt-1 text-sm text-slate-500">
                  多班按有效参评人数汇总；缺失、过期或重复学生阻断正式评价。
                </p>
              </div>
              <button
                className={primary}
                disabled={busy || !report.ready || cycle?.locked}
                onClick={() => {
                  if (
                    window.confirm(
                      "归档将冻结本批次结果、来源和共享培养方案。后续修订需新建专业版本，确认归档？",
                    )
                  )
                    void mutate({
                      action: "archive",
                      cycleId,
                      reason: "核对正式成绩来源和毕业要求结果后归档",
                    });
                }}
              >
                {cycle?.locked ? "已归档" : "归档评价快照"}
              </button>
            </div>
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    {["毕业要求", "达成度", "最低观测点", "状态"].map((h) => (
                      <th className="p-3 font-medium" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.requirements.map((r) => (
                    <tr className="border-t border-slate-100" key={r.id}>
                      <td className="p-3">
                        {r.id}. {r.name}
                      </td>
                      <td className="p-3 font-semibold text-sky-800 tabular-nums">
                        {value(r.value)}
                      </td>
                      <td className="p-3">{r.minimum.join("、") || "—"}</td>
                      <td className="p-3">
                        {r.value === null
                          ? "待完成"
                          : r.value >= state.threshold
                            ? "达到阈值"
                            : "低于阈值"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {workspace.sourceProblems.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-800">
              {workspace.sourceProblems.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          )}
          {report.points.map((p) => (
            <details className={card + " !py-3"} key={p.id}>
              <summary className="cursor-pointer text-sm font-medium text-slate-700">
                观测点 {p.id} · {value(p.value)}
              </summary>
              <p className="mt-3 text-sm text-slate-500">{p.description}</p>
              {p.details.map((s, i) => (
                <p className="mt-2 text-sm text-slate-600" key={i}>
                  {s.course} × {s.weight}：{value(s.value)}{" "}
                  {s.errors.join("；")}
                </p>
              ))}
            </details>
          ))}
        </>
      )}
      {manager && state && currentTab === "plan" && (
        <>
          <div
            className={
              card + " flex flex-wrap items-center justify-between gap-4"
            }
          >
            <div>
              <h2 className="font-semibold">
                {state.name} · {state.version}
              </h2>
              <p className="mt-2 text-sm text-slate-500">{state.source}</p>
              {state.cycles.some((c) => c.locked) && (
                <p className="mt-2 text-sm text-amber-800">
                  已有批次归档。修订培养方案请新建专业版本。
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <label className={button}>
                <Upload size={16} />
                导入培养方案
                <input
                  type="file"
                  accept=".pdf,.json"
                  hidden
                  onChange={importPlan}
                  disabled={busy || state.cycles.some((c) => c.locked)}
                />
              </label>
              <button
                className={button}
                disabled={busy || loading}
                onClick={() =>
                  void mutate(
                    {
                      action: "export",
                      format: "plan",
                      cycleId,
                      reason: "导出培养方案",
                    },
                    () =>
                      saveFile(
                        state.name + "-培养方案.json",
                        JSON.stringify(planSchema.parse(state), null, 2),
                      ),
                  )
                }
              >
                导出方案
              </button>
              <button
                className={primary}
                disabled={state.cycles.some((c) => c.locked)}
                onClick={() => edit()}
              >
                编辑权重与确认
              </button>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {state.courses.map((c) => (
              <section className={card} key={c.name}>
                <h3 className="font-medium text-slate-800">{c.name}</h3>
                <p className="mt-2 text-sm text-slate-500">
                  教师：
                  {data.teachers.find((t) => t.id === c.teacherId)?.name ||
                    "待分配"}{" "}
                  · {c.goals.length} 个课程目标
                </p>
                <button
                  className={button + " mt-4"}
                  disabled={state.cycles.some((cycle) => cycle.locked)}
                  onClick={() => edit(c.name)}
                >
                  课程目标与观测点映射
                </button>
              </section>
            ))}
          </div>
        </>
      )}
      {manager && state && cycle && currentTab === "courses" && (
        <>
          <div className={card}>
            <h2 className="font-semibold text-slate-900">课程达成结果汇总</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              专业管理员配置课程、教学班与目标对应关系后，自动读取当前正式成绩版本。任课教师只在自己的课程内补录，汇总结果在此统一管理。
            </p>
          </div>
          <section className={card + " overflow-x-auto"}>
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  {[
                    "支撑课程",
                    "任课教师",
                    "关联教学课程",
                    "课程目标",
                    "数据来源",
                    "状态",
                    "操作",
                  ].map((x) => (
                    <th
                      className="px-4 py-3 font-medium whitespace-nowrap"
                      key={x}
                    >
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.courses.map((c) => (
                  <tr key={c.name} className="border-t border-slate-100">
                    <td className="px-4 py-4 font-medium">{c.name}</td>
                    <td className="px-4 py-4 text-slate-600">
                      {data.teachers.find((t) => t.id === c.teacherId)?.name ||
                        "待分配"}
                    </td>
                    <td className="px-4 py-4 text-slate-500">
                      {data.sourceCourses.find(
                        (sc) => sc.id === c.sourceCourseId,
                      )?.name || "待关联"}
                    </td>
                    <td className="px-4 py-4">{c.goals.length}</td>
                    <td className="px-4 py-4">
                      {cycle.bindings?.[c.name]
                        ? "自动汇总"
                        : cycle.submitted[c.name]
                          ? "课程填报"
                          : "待配置"}
                    </td>
                    <td className="px-4 py-4">
                      <span className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">
                        {cycle.submitted[c.name] ? "已归集" : "待完善"}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex gap-4">
                        <button
                          className="font-medium whitespace-nowrap text-sky-700"
                          disabled={state.cycles.some((c) => c.locked)}
                          onClick={() => edit(c.name)}
                        >
                          配置课程
                        </button>
                        <button
                          className="font-medium whitespace-nowrap text-sky-700"
                          onClick={() =>
                            setResultCourse(
                              resultCourse === c.name ? "" : c.name,
                            )
                          }
                        >
                          结果与来源
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {state.courses
            .filter((c) => c.name === resultCourse)
            .map((c) => (
              <CourseResult
                key={selected + cycle.id + c.name + workspace?.revision}
                course={c}
                cycle={cycle}
                books={data.gradebooks.filter(
                  (b) =>
                    b.course.teacherId === c.teacherId &&
                    (!c.sourceCourseId || b.course.id === c.sourceCourseId),
                )}
                busy={busy}
                onSave={mutate}
              />
            ))}
          {workspace?.sourceProblems.map((p) => (
            <p className="text-sm text-amber-700" key={p}>
              {p}
            </p>
          ))}
        </>
      )}
      {currentTab === "permissions" && (
        <div className="space-y-5">
          {data.user.role === "ADMIN" && (
            <section className={card}>
              <h2 className="mb-4 font-semibold">建立学院</h2>
              <p className="mb-3 text-sm text-slate-500">
                复用本校教师账号授予学院管理权限，不新建第二套账号。
              </p>
              <input
                className={field}
                placeholder="学院名称"
                value={collegeName}
                onChange={(e) => setCollegeName(e.target.value)}
              />
              <button
                className={primary + " ml-3"}
                disabled={busy || !collegeName.trim()}
                onClick={() =>
                  void mutate({
                    action: "college",
                    name: collegeName,
                    managerIds: [],
                  })
                }
              >
                建立学院
              </button>
            </section>
          )}
          {data.colleges.length > 0 && (
            <section className={card}>
              <h2 className="mb-4 font-semibold">学院与专业</h2>
              <select
                className={field + " mb-4 w-full"}
                value={collegeId}
                onChange={(e) => {
                  setCollegeId(e.target.value);
                  setCollegeGrantIds(
                    data.colleges.find((c) => c.id === e.target.value)
                      ?.managerIds || [],
                  );
                }}
              >
                {data.colleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap gap-3">
                <input
                  className={field}
                  placeholder="专业名称（版本修订可另建条目）"
                  value={majorName}
                  onChange={(e) => setMajorName(e.target.value)}
                />
                <button
                  className={primary}
                  disabled={busy || !majorName.trim()}
                  onClick={() =>
                    void mutate({
                      action: "workspace",
                      collegeId,
                      name: majorName,
                    })
                  }
                >
                  <Plus size={16} />
                  建立专业
                </button>
              </div>
              {data.user.role === "ADMIN" && college && (
                <div className="mt-5">
                  <h3 className="mb-3 text-sm font-medium">学院管理员</h3>
                  <TeacherChecks
                    teachers={data.teachers}
                    ids={collegeGrantIds}
                    onChange={setCollegeGrantIds}
                  />
                  <button
                    className={button + " mt-3"}
                    disabled={busy}
                    onClick={() =>
                      void mutate({
                        action: "collegeManagers",
                        collegeId,
                        managerIds: collegeGrantIds,
                        reason: "学校管理员配置学院管理范围",
                      })
                    }
                  >
                    保存学院授权
                  </button>
                </div>
              )}
            </section>
          )}
          {workspace?.collegeManager && (
            <section className={card}>
              <h2 className="mb-3 font-semibold">当前专业管理员</h2>
              <TeacherChecks
                teachers={data.teachers}

                ids={grantIds}
                onChange={setGrantIds}
              />
              <button
                className={primary + " mt-4"}
                disabled={busy}
                onClick={() =>
                  void mutate({
                    action: "managers",
                    userIds: grantIds,
                    reason: "学院管理员配置本专业管理权限",
                  })
                }
              >
                保存专业授权
              </button>
            </section>
          )}
          {manager && (
            <section className={card}>
              <h2 className="mb-3 font-semibold">新建评价批次</h2>
              <NewCycle busy={busy} onSave={mutate} />
            </section>
          )}
        </div>
      )}
      {manager && currentTab === "audit" && (
        <section className={card}>
          <h2 className="mb-4 font-semibold">认证变更记录</h2>
          {workspace?.events.length ? (
            workspace.events.map((e) => (
              <div
                key={e.id}
                className="border-t border-slate-100 py-3 text-sm"
              >
                <b className="text-slate-700">
                  {actionLabels[e.action] ?? e.action}
                </b>
                <span className="ml-3 text-xs text-slate-500">
                  {data.teachers.find((t) => t.id === e.actorId)?.name ??
                    (e.actorId === data.user.id ? data.user.name : e.actorId)}
                </span>
                <span className="ml-3 text-xs text-slate-400">
                  {new Date(e.createdAt).toLocaleString("zh-CN")}
                </span>
                <p className="mt-1 text-slate-500">{e.reason}</p>
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-500">暂无变更记录</p>
          )}
        </section>
      )}
      {draft && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b p-5">
              <h2 className="font-semibold">
                {courseEdit || "培养方案权重与确认"}
              </h2>
              <button
                disabled={busy}
                aria-label="关闭配置"
                onClick={() => setDraft(null)}
              >
                <X size={20} />
              </button>
            </div>
            {notice && (
              <p
                role="status"
                className="mx-5 mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
              >
                {notice}
              </p>
            )}
            <div className="space-y-5 overflow-auto p-5">
              {!courseEdit ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm">
                      方案版本
                      <input
                        className={field + " mt-2 w-full"}
                        value={draft.version}
                        onChange={(e) =>
                          updateDraft((p) => {
                            p.version = e.target.value;
                          })
                        }
                      />
                    </label>
                    <label className="text-sm">
                      达标阈值
                      <input
                        className={field + " mt-2 w-full"}
                        type="number"
                        min="0"
                        max="1"
                        step="0.01"
                        value={draft.threshold}
                        onChange={(e) =>
                          updateDraft((p) => {
                            p.threshold = Number(e.target.value);
                          })
                        }
                      />
                    </label>
                  </div>
                  {draft.points.map((p, pi) => (
                    <div
                      className="rounded-lg border border-slate-200 p-4"
                      key={p.id}
                    >
                      <h3 className="mb-2 font-medium">
                        观测点 {p.id} · 权重合计{" "}
                        {p.supports
                          .reduce((s, c) => s + c.weight, 0)
                          .toFixed(2)}
                      </h3>
                      <p className="mb-2 text-sm text-slate-600">
                        {p.description}
                        {p.page ? " · 原文第 " + p.page + " 页" : ""}
                      </p>
                      {Math.abs(
                        p.supports.reduce((sum, s) => sum + s.weight, 0) - 1,
                      ) > 1e-6 && (
                        <p className="text-sm text-amber-800">
                          课程权重合计应为 1，请核对培养方案并填写修改依据。
                        </p>
                      )}
                      {p.supports.map((s, si) => (
                        <label
                          className="mt-2 flex items-center justify-between gap-4 text-sm"
                          key={s.course}
                        >
                          <span>
                            {s.course}
                            {s.originalWeight !== undefined &&
                              s.originalWeight !== s.weight && (
                                <span className="ml-2 text-xs text-amber-800">
                                  原始权重 {s.originalWeight}
                                </span>
                              )}
                          </span>
                          <input
                            className={field + " w-24"}
                            type="number"
                            min="0"
                            max="1"
                            step="0.01"
                            value={s.weight}
                            onChange={(e) =>
                              updateDraft((next) => {
                                next.points[pi].supports[si].weight = Number(
                                  e.target.value,
                                );
                                next.confirmed = false;
                              })
                            }
                          />
                        </label>
                      ))}
                    </div>
                  ))}
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={draft.confirmed}
                      onChange={(e) =>
                        updateDraft((p) => {
                          p.confirmed = e.target.checked;
                        })
                      }
                    />
                    确认培养方案及全部课程目标映射
                  </label>
                </>
              ) : (
                <CourseConfig
                  plan={draft}
                  name={courseEdit}
                  teachers={data.teachers}
                  workspaceId={preview ? "" : selected}
                  sourceCourses={data.sourceCourses}
                  update={updateDraft}
                />
              )}
              <label className="block text-sm text-slate-600">
                修改依据
                <textarea
                  className={field + " mt-2 min-h-20 w-full"}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="课程教学大纲版本、权重调整依据或教师分配说明"
                />
              </label>
            </div>
            <div className="flex justify-end gap-3 border-t p-4">
              <button
                disabled={busy}
                className={button}
                onClick={() => setDraft(null)}
              >
                取消
              </button>
              <button
                className={primary}
                disabled={busy || !reason.trim()}
                onClick={() =>
                  void mutate({
                    action: "plan",
                    plan: {
                      ...draft,
                      confirmed: courseEdit ? false : draft.confirmed,
                    },
                    reason,
                  })
                }
              >
                核对后保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TeacherChecks({
  teachers,
  ids,
  onChange,
}: {
  teachers: { id: string; name: string }[];
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      {teachers.map((t) => (
        <label
          className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
          key={t.id}
        >
          <input
            type="checkbox"
            checked={ids.includes(t.id)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...ids, t.id]
                  : ids.filter((id) => id !== t.id),
              )
            }
          />
          {t.name}
        </label>
      ))}
    </div>
  );
}
function NewCycle({
  busy,
  onSave,
}: {
  busy: boolean;
  onSave: (input: Record<string, unknown>) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  return (
    <div className="flex flex-wrap gap-3">
      <input
        className={field}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="例如：2026级 / 2030届"
      />
      <button
        className={primary}
        disabled={busy || !name.trim()}
        onClick={() =>
          void onSave({ action: "cycle", name, reason: "新建独立评价批次" })
        }
      >
        新建批次
      </button>
    </div>
  );
}
function CourseConfig({
  plan,
  name,
  teachers,
  sourceCourses,
  workspaceId,
  update,
}: {
  plan: Plan;
  name: string;
  teachers: { id: string; name: string }[];
  sourceCourses: Payload["sourceCourses"];
  workspaceId: string;
  update: (fn: (plan: Plan) => void) => void;
}) {
  const index = plan.courses.findIndex((course) => course.name === name);
  const c = plan.courses[index];
  const [options, setOptions] = useState(sourceCourses);
  const [lookup, setLookup] = useState("");
  const [retry, setRetry] = useState(0);
  const teacherId = c?.teacherId;
  useEffect(() => {
    setLookup("");
    if (
      !workspaceId ||
      !teacherId ||
      sourceCourses.some((course) => course.teacherId === teacherId)
    ) {
      setOptions(sourceCourses);
      return;
    }
    const controller = new AbortController();
    setLookup("正在读取教师课程…");
    const params = new URLSearchParams({ workspaceId, teacherId });
    void fetch("/api/accreditation?" + params, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success)
          throw new Error(result.error || "课程列表读取失败");
        if (controller.signal.aborted) return;
        setOptions(result.data);
        setLookup(result.data.length ? "" : "该教师尚无课程，可先保存分配。");
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setLookup(e instanceof Error ? e.message : "读取失败");
      });
    return () => controller.abort();
  }, [sourceCourses, workspaceId, teacherId, retry]);
  if (!c) return <p role="alert">未找到该课程，请重新选择。</p>;
  return (
    <>
      <label className="block text-sm text-slate-600">
        原系统任课教师
        <select
          className={field + " mt-2 w-full"}
          value={c.teacherId}
          onChange={(e) =>
            update((p) => {
              const target = p.courses[index];
              target.teacherId = e.target.value;
              target.sourceCourseId = "";
            })
          }
        >
          <option value="">待分配</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm text-slate-600">
        关联智学课堂课程
        <select
          className={field + " mt-2 w-full"}
          value={c.sourceCourseId ?? ""}
          onChange={(e) =>
            update((p) => {
              p.courses[index].sourceCourseId = e.target.value;
              p.confirmed = false;
            })
          }
        >
          <option value="">待关联（关联后教师可在课程内填报）</option>
          {options
            .filter((sc) => sc.teacherId === c.teacherId)
            .map((sc) => (
              <option value={sc.id} key={sc.id}>
                {sc.name} · {sc.term}
              </option>
            ))}
        </select>
      </label>
      {lookup && (
        <p role="status" className="text-sm text-slate-600">
          {lookup}{" "}
          <button className="underline" onClick={() => setRetry((v) => v + 1)}>
            重新读取
          </button>
        </p>
      )}
      <div className="flex items-center justify-between">
        <h3 className="font-medium">课程目标</h3>
        <button
          className={button}
          onClick={() =>
            update((p) => {
              const target = p.courses[index];
              let i = 1;
              while (target.goals.some((g) => g.id === "CO" + i)) i++;
              target.goals.push({ id: "CO" + i, name: "课程目标" + i });
            })
          }
        >
          添加目标
        </button>
      </div>
      {c.goals.map((g, i) => (
        <div className="flex gap-3" key={i}>
          <input
            className={field + " w-24"}
            aria-label="目标编号"
            value={g.id}
            onChange={(e) =>
              update((p) => {
                const target = p.courses[index];
                const old = target.goals[i].id;
                target.goals[i].id = e.target.value;
                p.points.forEach((pt) =>
                  pt.supports
                    .filter((s) => s.course === name)
                    .forEach((s) =>
                      s.goals.forEach((m) => {
                        if (m.id === old) m.id = e.target.value;
                      }),
                    ),
                );
              })
            }
          />
          <input
            className={field + " flex-1"}
            aria-label="目标名称"
            value={g.name}
            onChange={(e) =>
              update((p) => {
                p.courses[index].goals[i].name = e.target.value;
              })
            }
          />
          <button
            className={button}
            onClick={() =>
              window.confirm("删除此目标及其观测点映射？保存后生效。") &&
              update((p) => {
                p.courses[index].goals.splice(i, 1);
                p.points.forEach((pt) =>
                  pt.supports
                    .filter((s) => s.course === name)
                    .forEach((s) => {
                      s.goals = s.goals.filter((m) => m.id !== g.id);
                    }),
                );
              })
            }
          >
            删除
          </button>
        </div>
      ))}
      <h3 className="font-medium">目标到观测点映射（每行合计1）</h3>
      {plan.points
        .filter((p) => p.supports.some((s) => s.course === name))
        .map((pt) => {
          const support = pt.supports.find((s) => s.course === name);
          if (!support) return null;
          return (
            <div
              key={pt.id}
              className="flex flex-wrap items-center gap-4 rounded-lg border bg-slate-50 p-3"
            >
              <b className="text-sm text-sky-700">{pt.id}</b>
              {c.goals.map((g) => (
                <label className="flex items-center gap-2 text-sm" key={g.id}>
                  {g.id}
                  <input
                    className={field + " w-20"}
                    type="number"
                    min="0"
                    max="1"
                    step="0.01"
                    value={
                      support.goals.find((m) => m.id === g.id)?.weight ?? ""
                    }
                    onChange={(e) =>
                      update((p) => {
                        const s = p.points
                          .find((p) => p.id === pt.id)
                          ?.supports.find((s) => s.course === name);
                        if (!s) return;
                        s.goals = s.goals.filter((m) => m.id !== g.id);
                        if (e.target.value !== "" && Number(e.target.value) > 0)
                          s.goals.push({
                            id: g.id,
                            weight: Number(e.target.value),
                          });
                      })
                    }
                  />
                </label>
              ))}
            </div>
          );
        })}
    </>
  );
}
type Cycle = NonNullable<Payload["workspace"]>["state"]["cycles"][number];
function CourseResult({
  course,
  cycle,
  books,
  busy,
  onSave,
}: {
  course: Plan["courses"][number];
  cycle: Cycle;
  books: Payload["gradebooks"];
  busy: boolean;
  onSave: (input: Record<string, unknown>) => Promise<boolean>;
}) {
  const binding = cycle.bindings?.[course.name];
  const [ids, setIds] = useState(binding?.gradebookIds ?? []),
    [mapping, setMapping] = useState<Record<string, string>>(
      binding?.goalMap ?? {},
    );
  const [manual, setManual] = useState(false),
    [scores, setScores] = useState<Record<string, number | null>>(
      cycle.scores[course.name] ?? {},
    ),
    [why, setWhy] = useState("");
  return (
    <section className={card}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold">{course.name}</h2>
        <button
          disabled={cycle.locked}
          className={button}
          onClick={() => setManual(!manual)}
        >
          {manual ? "使用原系统正式结果" : "有据手工填报"}
        </button>
      </div>
      {!course.goals.length ? (
        <p className="text-sm text-amber-700">请专业管理员先配置课程目标。</p>
      ) : manual ? (
        <div className="space-y-3">
          {course.goals.map((g) => (
            <label
              className="flex items-center justify-between gap-3 text-sm"
              key={g.id}
            >
              {g.id} · {g.name}
              <input
                className={field + " w-32"}
                type="number"
                min="0"
                max="1"
                step="0.001"
                value={scores[g.id] ?? ""}
                onChange={(e) =>
                  setScores({
                    ...scores,
                    [g.id]:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            </label>
          ))}
        </div>
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-500">
            仅显示所分配教师的课程和班级。选择本评价实例需要汇总的教学班。
          </p>
          <div className="max-h-56 space-y-2 overflow-auto rounded-lg border p-3">
            {books.length ? (
              books.map((b) => (
                <label
                  key={b.id}
                  className="flex items-start gap-2 text-sm text-slate-600"
                >
                  <input
                    type="checkbox"
                    disabled={cycle.locked}
                    checked={ids.includes(b.id)}
                    onChange={(e) =>
                      setIds(
                        e.target.checked
                          ? [...ids, b.id]
                          : ids.filter((id) => id !== b.id),
                      )
                    }
                  />
                  {b.course.name} · {b.course.term} · {b.classroom.name}
                  {!b.currentPublicationId && "（未发布正式成绩）"}
                  <span className="text-xs text-slate-500">
                    {b.scheme.outcomes
                      .map((o) => o.code + " " + o.title)
                      .join("、")}
                  </span>
                </label>
              ))
            ) : (
              <p className="text-sm text-slate-400">
                尚无形成性评价台账，请先在原课程中建立和发布。
              </p>
            )}
          </div>
          <div className="mt-4 space-y-3">
            {course.goals.map((g) => (
              <label
                className="flex items-center justify-between gap-3 text-sm"
                key={g.id}
              >
                {g.id} · {g.name}
                <input
                  className={field + " w-40"}
                  disabled={cycle.locked}
                  placeholder="原目标编号，如CO1"
                  value={mapping[g.id] ?? ""}
                  onChange={(e) =>
                    setMapping({ ...mapping, [g.id]: e.target.value })
                  }
                />
              </label>
            ))}
          </div>
        </>
      )}
      <div className="mt-4 rounded-lg bg-sky-50 p-3 text-sm text-sky-800">
        当前结果：
        {course.goals
          .map((g) => g.id + " " + value(cycle.scores[course.name]?.[g.id]))
          .join("；") || "待配置"}
        {binding && " · 已直连原系统"}
      </div>
      <textarea
        className={field + " mt-4 w-full"}
        disabled={cycle.locked}
        placeholder="绑定说明或填报依据"
        value={why}
        onChange={(e) => setWhy(e.target.value)}
      />
      <button
        className={primary + " mt-3"}
        disabled={
          busy ||
          cycle.locked ||
          !course.goals.length ||
          !why.trim() ||
          (manual
            ? !course.goals.every((g) => typeof scores[g.id] === "number")
            : !ids.length || !course.goals.every((g) => mapping[g.id]?.trim()))
        }
        onClick={() => {
          if (
            ((manual && binding) ||
              (!manual && !binding && cycle.submitted[course.name])) &&
            !window.confirm("更换来源将替换当前报送结果或自动绑定，确认继续？")
          )
            return;
          void onSave(
            manual
              ? {
                  action: "manual",
                  cycleId: cycle.id,
                  targetCourse: course.name,
                  scores,
                  reason: why,
                }
              : {
                  action: "binding",
                  cycleId: cycle.id,
                  targetCourse: course.name,
                  gradebookIds: ids,
                  goalMap: mapping,
                  reason: why,
                },
          );
        }}
      >
        {cycle.locked
          ? "批次已归档"
          : manual
            ? "提交目标达成度"
            : "保存绑定并读取正式结果"}
      </button>
    </section>
  );
}
