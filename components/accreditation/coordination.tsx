"use client";
import { EvaluationBadge } from "./evaluation-status";
import { previewMinimum } from "@/services/accreditation/helpers";
import { useState } from "react";
import type { readAccreditation } from "@/services/accreditation/service";
import type { Cycle } from "@/services/accreditation/schemas";
import type { Report } from "@/services/accreditation/calculation.mjs";
type Data = Awaited<ReturnType<typeof readAccreditation>>;
const panel =
  "rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm";
const field =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 min-w-0 max-w-full text-sm";
const btn =
  "rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-40";
const row = "flex flex-wrap items-center gap-2 border-t border-slate-100 py-3";
type Props = {
  data: Data;
  tab: string;
  busy: boolean;
  readOnly?: boolean;
  onlySection?: "collaboration" | "exceptions" | "inbox";
  save: (x: Record<string, unknown>) => Promise<boolean>;
};
export function Coordination({
  data,
  tab,
  busy,
  readOnly = false,
  onlySection,
  save,
}: Props) {
  const w = data.workspace,
    c = w?.state.cycles.find((x) => x.id === w.cycleId);
  const [filter, setFilter] = useState("");
  const [pending, setPending] = useState(false);
  const partners = data.partners.filter(
    (p) => p.id !== data.workspaces.find((x) => x.id === w?.id)?.collegeId,
  );
  const items = c?.exceptions ?? [],
    left = items.filter((i) => !c?.checks?.[i.key]?.confirmed).length;
  const visible = items.filter(
    (i) =>
      (!pending || !c?.checks?.[i.key]?.confirmed) &&
      [i.person, i.course, i.classroom, ...i.issues]
        .join(" ")
        .includes(filter.trim()),
  );
  const choices = w?.state.courses.filter(
    (x) =>
      x.goals.length &&
      !x.teacherId &&
      !x.sourceCourseId &&
      !c?.submitted[x.name] &&
      !c?.bindings[x.name] &&
      !c?.collaborations?.some(
        (t) =>
          t.course === x.name &&
          ["待本院确认", "待审批", "已通过"].includes(t.status),
      ),
  );
  const editable =
    !readOnly &&
    c &&
    !c.locked &&
    c.phase !== "院级审核" &&
    c.phase !== "已发布";
  function submit(action: Record<string, unknown>) {
    return async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const form = e.currentTarget,
        values = Object.fromEntries(new FormData(form));
      const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
        "value",
      );
      if (
        await save({
          cycleId: c?.id,
          ...action,
          ...values,
          sourceCourseId: values.sourceCourseId || undefined,
          ...(decision ? { decision } : {}),
          ...(action.action === "verifyStudent"
            ? { confirmed: values.confirmed === "yes" }
            : {}),
        })
      )
        form.reset();
    };
  }
  const reason = (
    <input
      required
      maxLength={2000}
      name="reason"
      aria-label="处理依据"
      placeholder="填写处理依据"
      className={field + " flex-1"}
    />
  );
  return (
    <>
      {data.inbox.length > 0 &&
        (!onlySection || onlySection === "inbox") &&
        ["home", "permissions", "overview"].includes(tab) && (
          <section className={panel}>
            <h2 className="mb-3 font-semibold text-sky-800">
              跨院协作待审批 · {data.inbox.length}
            </h2>
            {data.inbox.map(
              ({
                workspaceId,
                revision,
                cycleId,
                requestId,
                label,
                course,
                collegeId,
                reason: note,
                self,
              }) => (
                <form
                  key={requestId}
                  className={row}
                  onSubmit={submit({
                    action: "resolveCooperation",
                    workspaceId,
                    revision,
                    cycleId,
                    requestId,
                  })}
                >
                  <div className="w-full break-words">
                    <b>{course}</b> · {label} · {note}
                  </div>
                  {self ? (
                    "请由其他管理员审批"
                  ) : (
                    <>
                      <select
                        name="sourceCourseId"
                        aria-label="协作课程和教师"
                        className={field}
                      >
                        <option value="">选择本院课程及任课教师</option>
                        {data.offerings
                          .find((o) => o.collegeId === collegeId)
                          ?.courses.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.label}
                            </option>
                          ))}
                      </select>
                      {reason}
                      <button className={btn} disabled={busy} value="approve">
                        批准协作
                      </button>
                      <button className={field} disabled={busy} value="return">
                        退回
                      </button>
                    </>
                  )}
                </form>
              ),
            )}
          </section>
        )}
      {w && c && ["courses", "overview"].includes(tab) && (
        <>
          {(!onlySection || onlySection === "collaboration") && (
          <details
            className={panel}
            open={
              onlySection === "collaboration" ||
              !!c.collaborations?.some((t) =>
                ["待本院确认", "待审批"].includes(t.status),
              )
            }
          >
            <summary className="cursor-pointer font-semibold">
              跨院课程协作 · {c.collaborations?.length ?? 0} 条申请
            </summary>
            <p className="my-3 text-xs text-slate-500">
              仅限本批次。协作学院指定任课教师，由教师报送课程目标结果。撤销已通过的授权将同时清除该次协作报送。
            </p>
            {editable &&
              (partners.length && choices?.length ? (
                <form
                  className={row}
                  onSubmit={submit({ action: "cooperate" })}
                >
                  <select
                    aria-label="申请课程"
                    className={field}
                    required
                    name="targetCourse"
                  >
                    <option value="">选择未分配课程</option>
                    {choices.map((x) => (
                      <option key={x.name}>{x.name}</option>
                    ))}
                  </select>
                  <select
                    className={field}
                    required
                    name="collegeId"
                    aria-label="协作学院"
                  >
                    <option value="">选择协作学院</option>
                    {partners.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                  {reason}
                  <button className={btn} disabled={busy}>
                    发起申请
                  </button>
                </form>
              ) : (
                <p>需有其他学院，以及已配置目标、未分配教师且未报送的课程。</p>
              ))}
            {c.collaborations?.map((t) => (
              <form
                key={t.id}
                className={row}
                onSubmit={submit({
                  action: "resolveCooperation",
                  requestId: t.id,
                })}
              >
                <div className="w-full break-words">
                  <b>
                    {t.course} ·{" "}
                    {partners.find((x) => x.id === t.collegeId)?.name} ·{" "}
                    <EvaluationBadge status={t.status} />
                  </b>{" "}
                  {t.sourceName}
                  {t.classroomNames?.length
                    ? `（限定教学班：${t.classroomNames.join("、")}）`
                    : ""}{" "}
                  ｜ {t.reason} {t.decision && " · " + t.decision}
                </div>
                {editable &&
                  ["待本院确认", "待审批", "已通过"].includes(t.status) && (
                    <>
                      {reason}
                      {t.status === "待本院确认" && w.collegeManager && (
                        <button
                          disabled={busy}
                          value="confirmHome"
                          className={btn}
                        >
                          本院确认并提交协作学院
                        </button>
                      )}
                      <button disabled={busy} value="cancel" className={field}>
                        撤销协作{c.submitted[t.course] ? "并清除报送" : ""}
                      </button>
                    </>
                  )}
              </form>
            ))}
          </details>
          )}
          {(!onlySection || onlySection === "exceptions") && (
          <details
            className={panel}
            open={onlySection === "exceptions" || left > 0}
          >
            <summary className="cursor-pointer font-semibold">
              特殊学籍逐人核对 · {left} 待处理 / {items.length} 条
            </summary>
            <p className="my-3 text-xs text-slate-500">
              核对正式结果与班级名册。免修、缺成绩或名单不符需逐人说明，需更正时请先更新源成绩。手工报送无学生明细。
            </p>
            {w.studentNamesMasked && (
              <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                当前为校级默认脱敏视图（姓名与学号已自动脱敏保护）；如需专项核查实名明细，请通过带查阅依据的专项授权接口访问，系统将自动记入安全审计日志。
              </div>
            )}
            {items.length > 0 && (
              <>
                <input
                  className={field}
                  placeholder="姓名、学号、课程或班级"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <label className="ml-3">
                  <input
                    type="checkbox"
                    checked={pending}
                    onChange={(e) => setPending(e.target.checked)}
                  />{" "}
                  仅待处理
                </label>
              </>
            )}
            {visible.map((x) => {
              const check = c.checks?.[x.key];
              return (
                <form
                  key={x.key}
                  className={row}
                  onSubmit={submit({ action: "verifyStudent", key: x.key })}
                >
                  <div className="w-full">
                    <b>
                      {x.person} · {x.course} · {x.classroom}
                    </b>{" "}
                    ｜ {x.issues.join("、")}
                    <p className="text-xs text-sky-800">
                      {check
                        ? (check.confirmed ? "已核实" : "需更正") +
                          " · " +
                          check.reason +
                          " · " +
                          new Date(check.at).toLocaleString("zh-CN")
                        : "待核对"}
                    </p>
                  </div>
                  {editable && (
                    <>
                      <select
                        name="confirmed"
                        aria-label="核对结论"
                        required
                        className={field}
                      >
                        <option value="">选择结论</option>
                        <option value="yes">已核实，沿用正式结果</option>
                        <option value="no">需更正，暂停复核</option>
                      </select>
                      {reason}
                      <button className={btn} disabled={busy}>
                        保存核对
                      </button>
                    </>
                  )}
                </form>
              );
            })}
          </details>
          )}
        </>
      )}
      {w && c && tab === "audit" && !onlySection && (
        <Compare cycles={w.state.cycles} current={c} report={w.report} />
      )}
    </>
  );
}

function Compare({
  cycles,
  current,
  report,
}: {
  cycles: Cycle[];
  current: Cycle;
  report: Report;
}) {
  const history = cycles.filter((x) => x.archivedReport);
  const versions = cycles.filter(
    (x) => x.id === current.id || x.archivedReport,
  );
  const [base, setBase] = useState(
    history.find((x) => x.id !== current.id)?.id ?? "",
  );
  const [target, setTarget] = useState(current.id);
  const [only, setOnly] = useState(true);
  const [query, setQuery] = useState("");
  const a = history.find((x) => x.id === base),
    b = versions.find((x) => x.id === target);
  const values = (x: Cycle | undefined) => {
    const out = new Map<string, number | string | null>();
    if (!x) return out;
    const r = x.archivedReport ?? report;
    out.set("最低达成度", previewMinimum(r));
    for (const q of r.requirements) {
      out.set("毕业要求 " + q.id, q.value);
      out.set("要求名称 " + q.id, q.name);
    }
    for (const p of r.points) {
      out.set("指标点 " + p.id, p.value);
      out.set("指标内容 " + p.id, p.description);
      for (const d of p.details) {
        out.set(p.id + " · " + d.course + " · 支撑权重", d.weight);
        out.set(p.id + " · " + d.course + " · 课程达成度", d.value);
      }
    }
    for (const [course, scores] of Object.entries(x.scores))
      for (const [goal, score] of Object.entries(scores))
        out.set(course + " · " + goal, score);
    if (a?.snapshot && b?.snapshot && x.snapshot) {
      out.set("公式", x.snapshot.formula);
      out.set("方案", x.snapshot.plan.version);
      out.set("阈值", x.snapshot.plan.threshold);
      for (const p of x.snapshot.plan.points)
        for (const d of p.supports)
          out.set([p.id,d.course,"对应 OBJ"].join(" · "),d.goals.map(g=>g.id).join("、")||"待核对");
    }
    return out;
  };
  const first = values(a),
    second = values(b);
  const rows = [...new Set([...first.keys(), ...second.keys()])].filter(
    (k) =>
      k.includes(query.trim()) && (!only || first.get(k) !== second.get(k)),
  );
  const fmt = (x: unknown) =>
    typeof x === "number" ? Number(x.toFixed(6)) : String(x ?? "—");
  return (
    <section className={panel}>
      <h2 className="mb-3 font-semibold">历史评价版本对比</h2>
      {versions.length < 2 ? (
        <p>至少需要一份已发布的历史报告和另一个评价批次。</p>
      ) : (
        <>
          <div className={row}>
            <select
              aria-label="基准版本"
              className={field}
              value={base}
              onChange={(e) => setBase(e.target.value)}
            >
              {history.map((x) => (
                <option key={x.id} value={x.id}>
                  基准 · {x.name}
                </option>
              ))}
            </select>
            <select
              aria-label="对照版本"
              className={field}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              {versions.map((x) => (
                <option key={x.id} value={x.id}>
                  对照 · {x.name}
                  {!x.archivedReport ? "（实时试算）" : ""}
                </option>
              ))}
            </select>
            <input
              className={field}
              placeholder="搜索指标、课程或 OBJ"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <label>
              <input
                type="checkbox"
                checked={only}
                onChange={(e) => setOnly(e.target.checked)}
              />{" "}
              只看变化
            </label>
          </div>
          {a === b ? (
            <p>请选择不同版本。</p>
          ) : (
            <>
              <p className="mb-2 text-xs text-slate-500">
                按编号及课程名称匹配 · {rows.length} 项。
                {(!a?.snapshot || !b?.snapshot) &&
                  "部分版本无方案快照，未比较公式与 OBJ 对应关系。"}{" "}
                缺失值不参与差值计算。
              </p>
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100">
                    <tr>
                      {["项目", a?.name, b?.name, "变化"].map((v, i) => (
                        <th className="p-3" key={i}>
                          {v}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((k) => {
                      const x = first.get(k),
                        y = second.get(k),
                        d =
                          typeof x === "number" && typeof y === "number"
                            ? y - x
                            : null;
                      return (
                        <tr key={k} className="border-b border-slate-100">
                          <td className="p-3">{k}</td>
                          <td className="p-3">{fmt(x)}</td>
                          <td className="p-3">{fmt(y)}</td>
                          <td
                            className={
                              "p-3 whitespace-nowrap " +
                              (d && d < 0 ? "text-rose-700" : "text-sky-800")
                            }
                          >
                            {x === undefined
                              ? "新增"
                              : y === undefined
                                ? "移除"
                                : d !== null
                                  ? (d > 0 ? "+" : "") + fmt(d)
                                  : x === y
                                    ? "—"
                                    : x === null || y === null
                                      ? "数据不齐"
                                      : "已调整"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
