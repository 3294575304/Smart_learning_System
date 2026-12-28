"use client";
import { useState } from "react";
import { adminPrompt } from "@/components/ui/admin-dialog";
import {
  University,
  BookOpen,
  ClipboardCheck,
  ChartColumn,
} from "lucide-react";
import type { readAccreditation } from "@/services/accreditation/service";
type Data = Awaited<ReturnType<typeof readAccreditation>>;
type Props = {
  data: Data;
  tab: string;
  save: (input: Record<string, unknown>) => Promise<boolean>;
  open: (tab: string, id?: string, cycle?: string) => void;
  busy: boolean;
};
const card =
  "rounded-xl border border-slate-200 bg-white p-5 text-sm shadow-sm";
const btn =
  "rounded-lg border border-slate-200 px-3 py-2 text-sm text-sky-700 hover:bg-sky-50 disabled:opacity-40";
const primary = btn + " !bg-sky-700 !text-white";
const line =
  "flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3 last:border-none";
type Row = { course: string; scores: Record<string, number> };
function template(rows: Row[]) {
  const csv = rows.flatMap((r) =>
    Object.keys(r.scores).map((id) =>
      [r.course, id, ""]
        .map(
          (s) => '"' + s.replace(/^[=+@-]/, "'$&").replaceAll('"', '""') + '"',
        )
        .join(","),
    ),
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff课程,OBJ,达成度\r\n" + csv.join("\r\n")], {
      type: "text/csv",
    }),
  );
  a.download = "课程目标报送.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function Workflow({ data, tab, save, open, busy }: Props) {
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const w = data.workspace;
  if (!w) return null;
  const s = w.state,
    c = s.cycles.find((x) => x.id === w.cycleId)!;
  const user = data.user.id;
  const status = w.statuses;
  const canEdit = !c.locked && c.phase !== "已发布" && c.phase !== "院级审核";
  const phase = c.locked ? "已归档" : (c.phase ?? "采集中");
  const admin = data.user.role === "ADMIN";
  const college = data.workspaces.find((x) => x.id === w.id)?.collegeId;
  const section = admin ? "全校" : w.collegeManager ? "本院" : "本专业";
  const summary = data.summaries.filter(
    (r) =>
      r.name === c.name &&
      (admin ||
        (w.collegeManager
          ? data.workspaces.some(
              (x) => x.id === r.id && x.collegeId === college,
            )
          : r.id === w.id)),
  );
  const names = (id: string) =>
    data.teachers.find((t) => t.id === id)?.name ?? "未分配";
  const submit = async (
    input: Record<string, unknown>,
    promptText = "请填写操作依据或审核意见",
  ) => {
    const reason = await adminPrompt({
      title: promptText,
      label: "操作依据 / 审核意见",
      inputType: "textarea",
      placeholder: "请填写具体原因或依据（将写入审计记录）…",
      confirmLabel: "确认提交",
    });
    if (!reason) return;
    if (await save({ cycleId: c.id, ...input, reason })) {
      setPending([]);
      setSelected([]);
    }
  };
  const courses = s.courses.filter(
    (t) =>
      (!filter || status[t.name] === filter) &&
      (t.name + names(t.teacherId)).includes(search),
  );
  const canReview = (n: string) =>
    canEdit &&
    status[n] !== "待报送" &&
    c.authors?.[n] !== user &&
    s.courses.find((t) => t.name === n)?.teacherId !== user;
  const task = async (course: string) => {
    const due = await adminPrompt({
      title: `分派改进任务 · ${course}`,
      label: "改进截止日期",
      inputType: "date",
      confirmLabel: "下一步",
    });
    if (due)
      void submit(
        { action: "task", targetCourse: course, due },
        "填写待改进指标、原因和措施",
      );
  };
  const review = (approve: boolean, list: string[]) =>
    void submit(
      { action: "review", approve, courses: list },
      (approve ? "通过" : "退回") + list.length + " 门课程，请填写意见",
    );
  if (tab === "home") {
    const total = summary.reduce((a, b) => a + b.total, 0),
      received = summary.reduce((a, b) => a + b.received, 0);
    const tiles = [
      {
        label: section + "在评专业",
        value: summary.length,
        icon: University,
        to: "instances",
      },
      {
        label: "已绑定或报送",
        value: received + " / " + total,
        icon: BookOpen,
        to: "courses",
      },
      {
        label: "本专业待复核",
        value: Object.values(status).filter((x) => x === "待复核").length,
        icon: ClipboardCheck,
        to: "courses",
      },
      {
        label: "本专业可试算指标点",
        value:
          w.report.points.filter((p) => p.value != null).length +
          " / " +
          s.points.length,
        icon: ChartColumn,
        to: "overview",
      },
    ];
    const reviewed = Object.values(status).filter((x) => x === "通过").length;
    const percent = Math.round((100 * reviewed) / s.courses.length);
    const collegeTodos =
      !admin && w.collegeManager
        ? summary.flatMap((r) => {
            const wsName =
              data.workspaces.find((t) => t.id === r.id)?.name ?? "未命名专业";
            const items: Array<{
              key: string;
              kind: string;
              badgeClass: string;
              title: string;
              actionLabel: string;
              onClick: () => void;
            }> = [];
            if (r.plan === "待审核") {
              items.push({
                key: `${r.id}-plan`,
                kind: "方案待审",
                badgeClass:
                  "border-amber-200 bg-amber-50 text-amber-800",
                title: `${wsName}（${r.version}）培养方案待院级审核`,
                actionLabel: "去审核方案",
                onClick: () => open("plan", r.id, r.cycleId),
              });
            }
            if (r.phase === "院级审核") {
              items.push({
                key: `${r.id}-report`,
                kind: "报告待审",
                badgeClass:
                  "border-indigo-200 bg-indigo-50 text-indigo-800",
                title: `${wsName}（${c.name}）达成度评价报告待审核发布`,
                actionLabel: "去审核发布",
                onClick: () => open("overview", r.id, r.cycleId),
              });
            }
            if (r.managers.length === 0) {
              items.push({
                key: `${r.id}-grant`,
                kind: "授权空缺",
                badgeClass:
                  "border-rose-200 bg-rose-50 text-rose-700",
                title: `${wsName} 尚未指定专业管理员`,
                actionLabel: "去授权",
                onClick: () => open("permissions", r.id, r.cycleId),
              });
            }
            return items;
          })
        : [];
    return (
      <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {tiles.map((t) => (
            <button
              key={t.label}
              className={
                card + " flex justify-between text-left hover:border-sky-300"
              }
              onClick={() => open(t.to)}
            >
              <div>
                <span className="text-slate-500">{t.label}</span>
                <div className="mt-2 text-2xl font-semibold">{t.value}</div>
              </div>
              <t.icon className="size-10 rounded-xl bg-sky-50 p-2 text-sky-700" />
            </button>
          ))}
        </div>
        {!admin && w.collegeManager && (
          <section className={card}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  本院待审核与治理待办
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  汇总本院待审培养方案、待审达成度报告与管理员空缺专业，点击直达处理。
                </p>
              </div>
              <span
                className={
                  "rounded-full border px-2.5 py-0.5 text-xs font-semibold " +
                  (collegeTodos.length > 0
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700")
                }
              >
                {collegeTodos.length > 0
                  ? `${collegeTodos.length} 项待处理`
                  : "本院待办已清零"}
              </span>
            </div>
            {collegeTodos.length === 0 ? (
              <p className="rounded-lg border border-emerald-100 bg-emerald-50/50 px-3.5 py-2.5 text-xs text-emerald-800">
                当前本院所有专业均已配置管理员，无待审培养方案或待审达成度报告。
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {collegeTodos.map((item) => (
                  <div key={item.key} className={line}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={
                          "rounded-full border px-2 py-0.5 text-xs font-semibold " +
                          item.badgeClass
                        }
                      >
                        {item.kind}
                      </span>
                      <span className="font-medium text-slate-800">
                        {item.title}
                      </span>
                    </div>
                    <button className={btn} onClick={item.onClick}>
                      {item.actionLabel}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
        <div className="grid gap-4 xl:grid-cols-[1.45fr_1fr]">
          <section className={card}>
            <h2 className="mb-2 text-base font-semibold">
              {section}课程归集进度 · {c.name}
            </h2>
            {summary.map((r) => (
              <button
                className="block w-full py-3 text-left"
                key={r.id}
                onClick={() => open("courses", r.id, r.cycleId)}
              >
                <div className="flex justify-between">
                  <span>
                    {data.workspaces.find((t) => t.id === r.id)?.name}
                  </span>
                  <span className="text-sky-700">
                    {r.received} / {r.total} ›
                  </span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-sky-600"
                    style={{ width: (100 * r.received) / r.total + "%" }}
                  />
                </div>
              </button>
            ))}
            <p className="mt-3 text-xs text-slate-500">
              仅汇总同名批次。已绑定台账计入归集进度，正式成绩有效性以课程复核为准。
            </p>
          </section>
          <section className={card}>
            <h2 className="text-base font-semibold">{s.name} · 复核状态</h2>
            <div className="mt-4 flex flex-wrap items-center justify-around gap-5">
              <div
                className="grid size-32 place-items-center rounded-full"
                style={{
                  background:
                    "conic-gradient(#0284c7 " + percent + "%,#e2e8f0 0)",
                }}
              >
                <div className="grid size-24 place-content-center rounded-full bg-white text-center">
                  <strong className="text-xl">{percent}%</strong>通过率
                </div>
              </div>
              <div>
                {["通过", "待复核", "退回", "待报送"].map((k) => (
                  <div key={k} className="flex justify-between gap-6 py-2">
                    {k}
                    <b>
                      {Object.values(status).filter((x) => x === k).length} 门
                    </b>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
        <section className={card}>
          <h2 className="font-semibold">评价进度与审核</h2>
          {summary.map((r) => (
            <div className={line} key={r.id}>
              <span>
                {data.workspaces.find((t) => t.id === r.id)?.collegeName} /{" "}
                {data.workspaces.find((t) => t.id === r.id)?.name} · {r.version}
              </span>
              <span>{r.managers.map(names).join("、") || "管理员空缺"}</span>
              <button
                className={btn}
                onClick={() => open("plan", r.id, r.cycleId)}
              >
                方案 · {r.plan}
              </button>
              <button
                className={btn}
                onClick={() => open("overview", r.id, r.cycleId)}
              >
                报告 · {r.phase}
              </button>
            </div>
          ))}
        </section>
      </>
    );
  }
  if (tab === "instances")
    return (
      <section className={card}>
        <strong>教学班与参评人数 · {c.name}</strong>
        {!c.cohort?.length && (
          <p className="mt-2 text-slate-500">
            绑定正式成绩并完成达成度计算后，按班级列出各目标的有效参评人数。
          </p>
        )}
        {c.cohort?.map((t) => (
          <div className={line} key={t.course + t.className + t.term}>
            <b>
              {t.course} · {t.className}
            </b>
            <span>
              {t.term} · 在班 {t.count} 人
            </span>
            <span>
              {t.goals
                .map(
                  (g) => g.code + " · " + g.participants + " 人 · " + g.value,
                )
                .join(" / ")}
            </span>
          </div>
        ))}
        <button className={btn + " mt-3"} onClick={() => open("courses")}>
          配置教学班
        </button>
      </section>
    );
  if (tab === "plan")
    return (
      <section className={card}>
        <div className={line}>
          <strong>培养方案 · {s.approval?.status ?? "草稿"}</strong>
          {s.approval?.reason}
          {w.collegeManager &&
            s.approval?.status === "待审核" &&
            s.approval.by !== user && (
              <div className="flex gap-2">
                {[false, true].map((a) => (
                  <button
                    key={String(a)}
                    className={a ? primary : btn}
                    disabled={busy}
                    onClick={() =>
                      void submit({ action: "decision", approve: a })
                    }
                  >
                    {a ? "审核通过" : "退回修订"}
                  </button>
                ))}
              </div>
            )}
        </div>
        保存已确认的方案后进入院级审核。修订将重新触发课程复核。
      </section>
    );
  if (tab === "overview")
    return (
      <section className={card}>
        <div className={line}>
          <strong>
            {phase} · 方案{s.approval?.status ?? "未提交"}
          </strong>
          {canEdit && (
            <button
              className={primary}
              disabled={
                busy || !w.report.ready || s.approval?.status !== "已通过"
              }
              onClick={() =>
                void submit({ action: "workflow", step: "submit" })
              }
            >
              提交院级审核
            </button>
          )}
          {w.collegeManager &&
            c.phase === "院级审核" &&
            c.submittedBy !== user && (
              <div className="flex gap-2">
                {["return", "publish"].map((step) => (
                  <button
                    className={step === "publish" ? primary : btn}
                    key={step}
                    disabled={busy}
                    onClick={() => void submit({ action: "workflow", step })}
                  >
                    {step === "publish" ? "通过并发布" : "退回补正"}
                  </button>
                ))}
              </div>
            )}
        </div>
        <p className="mt-2 text-slate-500">
          阈值 {s.threshold} ·{" "}
          {Object.values(status).filter((x) => x !== "通过").length}{" "}
          门课程尚未通过。发布前须完成所有支撑课程复核。
        </p>
      </section>
    );
  if (tab === "improvement") {
    const lowPoints = w.report.points.filter(
      (p) => p.value !== null && p.value < s.threshold,
    );
    const today = new Date().toISOString().slice(0, 10);
    return (
      <div className="space-y-4">
        <section className={card}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong className="text-base text-slate-900">
                {w.collegeManager && !admin
                  ? `本院持续改进督办 · ${c.name}`
                  : `持续改进闭环管理 · ${c.name}`}
              </strong>
              <p className="mt-0.5 text-xs text-slate-500">
                自动关联低于阈值（{s.threshold.toFixed(2)}）的观测点与支撑课程，跟踪分派、整改反馈与验收闭环。
              </p>
            </div>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              待闭环 {(c.tasks ?? []).filter((t) => !t.done).length} 项
            </span>
          </div>
          {lowPoints.length > 0 ? (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 text-xs">
              <p className="font-bold text-rose-800">
                当前低于阈值的观测点（{lowPoints.length} 项）：
              </p>
              <div className="mt-2 space-y-2">
                {lowPoints.map((pt) => (
                  <div
                    key={pt.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-100 bg-white px-3 py-2"
                  >
                    <span>
                      <strong>观测点 {pt.id}</strong>（达成度{" "}
                      <strong className="text-rose-700">
                        {pt.value?.toFixed(4)}
                      </strong>
                      ）· 支撑课程：
                      {pt.details.map((d) => d.course).join("、")}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {pt.details.map((d) => (
                        <button
                          key={d.course}
                          className={btn}
                          disabled={busy}
                          onClick={() => task(d.course)}
                        >
                          分派改进 · {d.course}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="mb-4 rounded-lg border border-emerald-100 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-800">
              当前暂无低于达标阈值（{s.threshold.toFixed(2)}）的已计算观测点。
            </p>
          )}
          {!c.tasks?.length ? (
            <p className="text-slate-500">
              暂无已分派的持续改进任务。可从上方预警观测点或课程复核列表分派改进任务。
            </p>
          ) : (
            c.tasks.map((t) => (
              <div className={line} key={t.id}>
                <div>
                  <strong className="text-slate-900">{t.course}</strong>
                  <span className="ml-2 text-slate-600">{t.description}</span>
                  <span className="ml-2 text-xs text-slate-400">
                    截止 {t.due}
                  </span>
                  {t.feedback && (
                    <p className="mt-1 text-xs text-sky-800">
                      教师反馈：{t.feedback}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {t.done ? (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                      ✓ 已验收闭环
                    </span>
                  ) : t.feedback ? (
                    <button
                      className={primary}
                      disabled={busy}
                      onClick={() =>
                        void submit({
                          action: "accept",
                          targetCourse: t.course,
                          taskId: t.id,
                        })
                      }
                    >
                      验收闭环
                    </button>
                  ) : t.due < today ? (
                    <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                      逾期待反馈
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                      待教师反馈
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    );
  }
  if (tab === "permissions")
    return (
      <section className={card}>
        <strong>{s.name} · 教师分工</strong>
        {[...new Set(s.courses.map((t) => t.teacherId).filter(Boolean))].map(
          (id) => (
            <p className={line} key={id}>
              {names(id)} ·{" "}
              {s.courses
                .filter((t) => t.teacherId === id)
                .map((t) => t.name)
                .join("、")}
            </p>
          ),
        )}
        <button className={btn + " mt-3"} onClick={() => open("plan")}>
          配置课程与教师
        </button>
      </section>
    );
  if (tab !== "courses") return null;
  async function readFile(file: File) {
    setPending([]);
    setError("");
    try {
      if (file.size > 1500000) throw Error("文件超过 1.5 MB");
      const lines = (await file.text()).trim().split(/\r?\n/);
      if (
        lines.shift()?.replaceAll('"', "") !== "课程,OBJ,达成度" ||
        !lines.length
      )
        throw Error("请按模板填写 UTF-8 CSV");
      const map = new Map<string, Row>();
      for (const [index, line] of lines.entries()) {
        const fields = line
          .match(/(?:"(?:[^"]|"")*"|[^,"]+)(?=,|$)/g)
          ?.map((x) => x.replace(/^"|"$/g, "").replaceAll('""', '"').trim());
        if (
          !fields ||
          fields.length !== 3 ||
          line.match(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/g)?.length !== 2
        )
          throw Error("格式错误，第 " + (index + 2) + " 行");
        const [course, id, v] = fields;
        const t = s.courses.find((t) => t.name === course);
        if (
          !t?.goals.some((g) => g.id === id) ||
          !v ||
          !Number.isFinite(+v) ||
          +v < 0 ||
          +v > 1 ||
          c.bindings?.[course]
        )
          throw Error(
            "请检查课程、目标、正式绑定和取值，第 " + (index + 2) + " 行",
          );
        const r = map.get(course) ?? {
          course,
          scores: {} as Record<string, number>,
        };
        if (Object.hasOwn(r.scores, id))
          throw Error("重复目标 " + course + " " + id);
        r.scores[id] = +v;
        map.set(course, r);
      }
      setPending([...map.values()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取失败");
    }
  }
  return (
    <section className={card}>
      <div className={line}>
        <strong>报送复核 · {phase}</strong>
        {canEdit && (
          <>
            <button
              className={btn}
              onClick={() =>
                template(
                  s.courses
                    .filter((t) => !c.bindings?.[t.name])
                    .map((t) => ({
                      course: t.name,
                      scores: Object.fromEntries(t.goals.map((g) => [g.id, 0])),
                    })),
                )
              }
            >
              下载 CSV 模板
            </button>
            <label className={btn}>
              导入课程目标{" "}
              <input
                className="max-w-48"
                type="file"
                accept=".csv"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void readFile(file);
                  e.target.value = "";
                }}
              />
            </label>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {pending.length > 0 && (
        <div className="my-3 rounded-lg bg-sky-50 p-4">
          {pending.map((r) => (
            <p key={r.course}>
              {r.course} ·{" "}
              {Object.entries(r.scores)
                .map(
                  ([id, v]) =>
                    id + " " + (c.scores[r.course]?.[id] ?? "—") + " → " + v,
                )
                .join("，")}
            </p>
          ))}
          <button
            className={primary}
            disabled={busy}
            onClick={() =>
              void submit(
                { action: "importScores", rows: pending },
                "填写来源、参评范围及替换依据",
              )
            }
          >
            确认替换并重新复核
          </button>
          <button className={btn} onClick={() => setPending([])}>
            取消
          </button>
        </div>
      )}
      <div className={line}>
        <input
          className={btn}
          placeholder="搜索课程或教师"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setSelected([]);
          }}
        />
        <select
          className={btn}
          aria-label="报送状态"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setSelected([]);
          }}
        >
          <option value="">全部状态</option>
          {["待报送", "待复核", "通过", "退回"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {canEdit && (
          <>
            <button
              className={btn}
              onClick={() =>
                setSelected(
                  courses
                    .filter(
                      (t) => canReview(t.name) && status[t.name] === "待复核",
                    )
                    .map((t) => t.name),
                )
              }
            >
              选择待复核项
            </button>
            <button
              className={primary}
              disabled={busy || !selected.length}
              onClick={() => review(true, selected)}
            >
              批量通过 ({selected.length})
            </button>
          </>
        )}
      </div>
      <div className="max-h-96 overflow-auto">
        {courses.map((t) => (
          <div key={t.name} className={line}>
            <label>
              <input
                type="checkbox"
                disabled={!canReview(t.name)}
                checked={selected.includes(t.name)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, t.name]
                      : selected.filter((n) => n !== t.name),
                  )
                }
              />{" "}
              {t.name} · {names(t.teacherId)}
            </label>
            <span className="text-slate-500">
              {Object.entries(c.scores[t.name] ?? {})
                .map(([id, v]) => id + " " + v)
                .join(" / ")}
            </span>
            <span className="text-sky-700">{status[t.name]}</span>
            <div className="flex gap-1">
              {canReview(t.name) && (
                <>
                  <button
                    disabled={busy}
                    className={btn}
                    onClick={() => review(false, [t.name])}
                  >
                    退回
                  </button>
                  <button
                    disabled={busy}
                    className={btn}
                    onClick={() => review(true, [t.name])}
                  >
                    通过
                  </button>
                </>
              )}
              {canEdit &&
                t.sourceCourseId &&
                ["退回", "待报送"].includes(status[t.name]) && (
                  <button
                    className={btn}
                    disabled={busy}
                    onClick={() =>
                      void submit(
                        { action: "remind", targetCourse: t.name },
                        "填写发送给任课教师的催报内容",
                      )
                    }
                  >
                    催报
                  </button>
                )}
              {t.sourceCourseId && (
                <button
                  className={btn}
                  disabled={busy}
                  onClick={() => task(t.name)}
                >
                  分派改进
                </button>
              )}
            </div>
          </div>
        ))}
        {!courses.length && "暂无匹配课程"}
      </div>
    </section>
  );
}
