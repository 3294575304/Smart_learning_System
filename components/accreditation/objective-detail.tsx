"use client";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AdminModal } from "@/components/ui/admin-modal";
import {
  evaluate,
  type Report,
} from "@/services/accreditation/calculation.mjs";
import type { State, Plan, Cycle } from "@/services/accreditation/schemas";
import type { ObjectiveEvidence } from "@/services/accreditation/objective-evidence";
import {
  classBreakdown,
  traceObjective,
} from "@/services/accreditation/objective-trace";

type Selection = {
  course: string;
  goal: string;
  cycleId?: string;
  draft?: { name?: string; score: number | null; file?: string };
  preview?: { points: Plan["points"]; scores: Cycle["scores"]; report: Report };
};
const Context = createContext<((selection: Selection) => void) | null>(null);
const fmt = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "待出分" : n.toFixed(4);
const exact = (n: number) => String(+n.toFixed(12));
const pct = (n: number) => Number((n * 100).toFixed(4)) + "%";
const box = "rounded-xl border border-slate-200 p-4";
const title = "mb-2 text-sm font-bold text-slate-900";
const action =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50";

export function ObjectiveLink({
  children,
  className = "",
  ...item
}: Selection & { children?: ReactNode; className?: string }) {
  const open = useContext(Context);
  if (!open || !item.course || !item.goal)
    return <span className={className}>{children ?? item.goal}</span>;
  return (
    <button
      type="button"
      className={
        "cursor-pointer text-left font-semibold text-sky-800 underline decoration-sky-300 decoration-dotted underline-offset-4 hover:text-indigo-700 focus-visible:ring-2 focus-visible:ring-sky-500 " +
        className
      }
      title={
        "查看 " + item.course + " · " + item.goal + " 的数据来源及计算过程"
      }
      aria-label={item.course + " " + item.goal + " 计算详情"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        open(item);
      }}
    >
      {children ?? item.goal}
    </button>
  );
}

export function ObjectiveProvider({
  state,
  cycle,
  report,
  workspaceId,
  revision,
  children,
}: {
  state?: State;
  cycle?: Cycle;
  report?: Report;
  workspaceId?: string;
  revision?: number;
  children: ReactNode;
}) {
  const [selected, select] = useState<Selection | null>(null);
  const active = selected?.cycleId
    ? state?.cycles.find((c) => c.id === selected.cycleId)
    : cycle;
  return (
    <Context.Provider value={state && cycle && report ? select : null}>
      {children}
      {state && active && report && selected && (
        <ObjectiveDrawer
          key={JSON.stringify([active.id, selected.course, selected.goal])}
          item={selected}
          state={state}
          cycle={active}
          workspaceId={workspaceId}
          revision={revision}
          report={
            active.archivedReport ??
            (active.id === cycle?.id ? report : evaluate(state, active.id))
          }
          close={() => select(null)}
          change={select}
        />
      )}
    </Context.Provider>
  );
}

function ObjectiveDrawer({
  state,
  cycle,
  report: base,
  item,
  workspaceId,
  revision,
  close,
  change,
}: {
  state: State;
  cycle: Cycle;
  report: Report;
  item: Selection;
  workspaceId?: string;
  revision?: number;
  close: () => void;
  change: (s: Selection) => void;
}) {
  const { course, goal, draft, preview } = item;
  const plan = cycle.snapshot?.plan ?? cycle.plan ?? state;
  const current = plan.courses.find((c) => c.name === course);
  const target = current?.goals.find((g) => g.id === goal);
  const syllabus = current?.syllabusTargets?.find((t) => t.id === goal);
  const report = preview?.report ?? base;
  const scores = preview?.scores ?? cycle.scores;
  const score = draft ? draft.score : (scores[course]?.[goal] ?? null);
  const archived = !!(cycle.snapshot || cycle.locked || cycle.archivedReport);
  const binding = cycle.bindings?.[course];
  const breakdown = classBreakdown(cycle, course, goal);
  const submitted = cycle.submitted[course];
  const links = traceObjective(
    preview ? { ...plan, points: preview.points } : plan,
    report,
    scores,
    course,
    goal,
  );
  const [evidence, setEvidence] = useState<ObjectiveEvidence>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    heading.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  const fetchable = !!(
    workspaceId &&
    target &&
    submitted &&
    !draft &&
    !preview &&
    revision != null
  );
  useEffect(() => {
    if (!fetchable || !workspaceId) return;
    const controller = new AbortController();
    const query = new URLSearchParams({
      workspaceId,
      cycleId: cycle.id,
      course,
      goal,
      revision: String(revision),
    });
    setError("");
    setEvidence(undefined);
    void fetch("/api/accreditation/objective?" + query, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success)
          throw Error(result.error || "无法读取明细");
        const data: ObjectiveEvidence = result.data;
        if (data.score !== score || data.submitted !== submitted)
          throw Error("成绩已更新，请关闭详情并刷新页面。");
        if (!controller.signal.aborted) setEvidence(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "获取明细失败");
      });
    return () => controller.abort();
  }, [
    course,
    goal,
    cycle.id,
    workspaceId,
    revision,
    fetchable,
    score,
    submitted,
    retry,
  ]);
  const source = draft
    ? "待保存数据"
    : preview
      ? "导入试算"
      : (evidence?.label ??
        (binding ? "平台正式成绩" : submitted ? "已报送课程成绩" : "待报送"));
  return (
    <AdminModal
      open
      stacked
      placement="right"
      size="xl"
      title={goal + " · 课程目标计算详情"}
      description={course + " · " + cycle.name + " · " + plan.version}
      badge={
        <span className="rounded-full bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-800">
          {archived ? "发布快照" : draft || preview ? "未保存" : "当前批次"} ·
          只读
        </span>
      }
      onClose={close}
      footer={
        <button type="button" className={action} onClick={close}>
          返回原页面
        </button>
      }
    >
      <div
        ref={heading}
        tabIndex={-1}
        className="space-y-4 text-xs leading-6 break-words text-slate-700 outline-none"
      >
        {!draft && !preview && current && current.goals.length > 1 && (
          <nav className="flex flex-wrap gap-1.5" aria-label="切换课程目标">
            {current.goals.map((g) => (
              <button
                type="button"
                aria-pressed={g.id === goal}
                key={g.id}
                className={
                  g.id === goal
                    ? "rounded-lg bg-sky-700 px-3 py-1 font-semibold text-white"
                    : action
                }
                onClick={() => change({ ...item, goal: g.id })}
              >
                {g.id}
              </button>
            ))}
          </nav>
        )}
        <div className="flex items-center justify-between gap-4 rounded-xl bg-sky-50 p-4 text-sky-950">
          <div>
            <strong className="text-sm">
              {draft?.name || target?.name || syllabus?.name || goal}
            </strong>
            <p>
              支撑 {links.length} 个指标点 · 涉及{" "}
              {
                new Set(
                  links.flatMap((l) =>
                    l.requirement ? [l.requirement.id] : [],
                  ),
                ).size
              }{" "}
              项毕业要求
            </p>
          </div>
          <div className="shrink-0 text-right">
            目标达成度
            <div className="text-xl font-bold text-sky-800 tabular-nums">
              {fmt(score)}
            </div>
          </div>
        </div>
        <section className={box}>
          <h4 className={title}>数据来源与目标达成度</h4>
          <p className="font-semibold text-sky-800">
            {source}
            {!draft &&
            !preview &&
            submitted &&
            Number.isFinite(Date.parse(submitted))
              ? " · " + new Date(submitted).toLocaleString("zh-CN")
              : ""}
          </p>
          {fetchable && !evidence && !error && (
            <p role="status">正在核对来源记录…</p>
          )}
          {error && (
            <p role="alert" className="text-amber-800">
              {error}{" "}
              <button className={action} onClick={() => setRetry((n) => n + 1)}>
                重试
              </button>
            </p>
          )}
          {draft || preview ? (
            <p className="text-amber-800">
              {draft?.file}{" "}
              {draft && !preview
                ? "此分值尚未保存。下方仅展示已保存的支撑关系，不计入现有结果。"
                : "仅供本次导入试算，未写入正式成绩。"}
            </p>
          ) : binding ? (
            <PlatformSource
              breakdown={breakdown}
              evidence={evidence}
              score={score}
            />
          ) : score == null ? (
            <p>尚无该目标的有效达成值。缺失值不按零分计算。</p>
          ) : (
            <>
              <p>
                报送值 {exact(score)}（{pct(score)}）直接作为 {goal}{" "}
                达成度，课程均值不参与此项计算。
              </p>
              <p className="text-slate-500">
                本批次保存了目标汇总分，未绑定学生考核明细，无法还原单个学生的原始分数。
              </p>
            </>
          )}
          {syllabus && (
            <details className="mt-2">
              <summary className="cursor-pointer font-semibold text-sky-800">
                查看教学大纲依据
              </summary>
              {syllabus.name} · {syllabus.points.join("、") || "未标注指标点"}
              <p>{syllabus.evidence}</p>
            </details>
          )}
        </section>
        <div className="flex flex-wrap justify-between gap-1">
          <h4 className={title}>指标点贡献与毕业要求</h4>
          <span>
            达标阈值 {plan.threshold} · 达成度显示四位小数，按原值计算
          </span>
        </div>
        {!links.length && (
          <p className={box}>
            当前没有指标点选用 {goal}，该目标不计入毕业要求达成度。
            {syllabus?.points.length
              ? "大纲标注的候选指标点为 " + syllabus.points.join("、") + "。"
              : ""}
          </p>
        )}
        {links.map(
          ({
            point,
            detail,
            support,
            mapped,
            result,
            rows,
            contribution,
            requirement: req,
            members,
          }) => (
            <article key={point.id} className={box + " space-y-2"}>
              <div className="flex items-start justify-between gap-3">
                <strong className="text-sm text-slate-900">
                  指标点 {point.id}
                </strong>
                {!(draft && !preview) && (
                  <strong className="text-sm text-sky-800 tabular-nums">
                    {fmt(result?.value)}
                  </strong>
                )}
              </div>
              <p>{point.description}</p>
              {draft && !preview ? (
                <p>
                  已保存的课程权重为 {pct(support.weight)}，对应 GR{req?.id}{" "}
                  {req?.name}。
                </p>
              ) : (
                <>
                  <div className="rounded-lg bg-sky-50 px-3 py-2 font-semibold text-sky-900">
                    {contribution != null && score != null && detail ? (
                      <>
                        {goal} 贡献值　{exact(score)}{" "}
                        {mapped.weight !== 1
                          ? "× " + pct(mapped.weight) + "（目标占比）"
                          : ""}{" "}
                        × {pct(detail.weight)}（课程权重） ≈ {fmt(contribution)}
                      </>
                    ) : (
                      detail?.errors.join("、") ||
                      "缺少有效成绩或支撑数据，暂无法计算。"
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs leading-6 tabular-nums">
                      <thead className="text-slate-500">
                        <tr>
                          {[
                            "支撑课程 / 目标",
                            "目标值",
                            "课程权重",
                            "贡献值",
                          ].map((label) => (
                            <th
                              key={label}
                              className="px-1 py-1 whitespace-nowrap"
                            >
                              {label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr
                            key={r.course}
                            className={
                              r.course === course
                                ? "border-t border-sky-100 font-semibold text-sky-800"
                                : "border-t border-slate-100"
                            }
                          >
                            <td className="py-1 pr-2">
                              {r.course}
                              <div className="flex flex-wrap gap-x-2">
                                {r.goals.map((id) =>
                                  r.course === course && goal === id ? (
                                    <span key={id}>{id} · 当前</span>
                                  ) : (
                                    <ObjectiveLink
                                      key={id}
                                      course={r.course}
                                      goal={id}
                                      cycleId={cycle.id}
                                      preview={preview}
                                    />
                                  ),
                                )}
                              </div>
                            </td>
                            <td>{fmt(r.value)}</td>
                            <td>{pct(r.weight)}</td>
                            <td>{fmt(r.contribution)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p>
                    {result?.value != null
                      ? "指标点合计　" +
                        rows
                          .map((r) =>
                            r.contribution == null
                              ? "—"
                              : Number(r.contribution.toFixed(6)),
                          )
                          .join(" + ") +
                        " ≈ " +
                        fmt(result.value)
                      : result?.issues.join("、") || "指标点待出分"}
                  </p>
                  {req && (
                    <div className="border-t border-slate-200 pt-2">
                      <div className="flex flex-wrap justify-between gap-1">
                        <strong>
                          GR{req.id} · {req.name}
                        </strong>
                        <b
                          className={
                            req.value == null
                              ? "text-slate-500"
                              : req.value >= plan.threshold
                                ? "text-emerald-700"
                                : "text-orange-700"
                          }
                        >
                          {fmt(req.value)}{" "}
                          {req.value == null
                            ? ""
                            : req.value >= plan.threshold
                              ? "达标"
                              : "低于阈值"}
                        </b>
                      </div>
                      <p>
                        取所属指标点最低值　
                        {members
                          .map((m) => m.id + "（" + fmt(m.value) + "）")
                          .join("、")}
                      </p>
                      <p>
                        {req.value == null
                          ? "全部指标点出分后计算。"
                          : "最低指标点 " +
                            req.minimum.join("、") +
                            "，决定该项毕业要求的达成度。"}
                      </p>
                    </div>
                  )}
                </>
              )}
            </article>
          ),
        )}
      </div>
    </AdminModal>
  );
}

function PlatformSource({
  breakdown: b,
  evidence,
  score,
}: {
  breakdown: ReturnType<typeof classBreakdown>;
  evidence?: ObjectiveEvidence;
  score: number | null;
}) {
  return (
    <div className="space-y-2">
      <p>
        源目标 {b.code} ·
        学生目标得分按有效考核项加权，班级达成度为参评学生平均分 ÷
        100。多班汇总按各班有效参评人数加权。
      </p>
      {b.rows.map((r, i) => (
        <p key={i}>
          {r.name} · {r.term}　{fmt(r.value)} × {r.participants} 人
        </p>
      ))}
      <p className="rounded-lg bg-slate-50 p-2 font-semibold">
        {b.value != null && b.value === score
          ? "汇总达成度 = (" +
            b.rows
              .map((r) => exact(r.value) + " × " + r.participants)
              .join(" + ") +
            ") ÷ " +
            b.count +
            " = " +
            fmt(score)
          : "无法核对完整班级明细，保留本批次原值。"}
      </p>
      {evidence?.kind === "platform" &&
        evidence.classes.map((c, i) => (
          <details key={i} className="rounded-lg border border-slate-200 p-2">
            <summary className="cursor-pointer font-semibold text-sky-800">
              {c.name} · 第 {c.version} 版 · 查看考核项与匿名学生计算
            </summary>
            <p>
              参评 {c.participants} 人，排除 {c.excluded} 人。均分 {fmt(c.mean)}{" "}
              ÷ 100 ≈ {fmt(c.value)}。规则 {c.rule}
            </p>
            <p>
              有效权重 = 考核项权重 ×
              目标分配比例。免修项不计，必要成绩缺失时该生不参与该目标汇总。
            </p>
            {c.students.map((s, j) => {
              const used = s.parts.filter(
                (p) =>
                  p.status === "COMPLETE" && p.score != null && p.effective > 0,
              );
              return (
                <details key={j} className="border-t border-slate-100 py-1">
                  <summary className="cursor-pointer">
                    匿名记录 {j + 1} ·{" "}
                    {s.status === "INCLUDED"
                      ? fmt(s.score) + " 分"
                      : s.status === "EXCLUDED_EXEMPT"
                        ? "免修，未计入"
                        : "缺成绩，未计入"}
                  </summary>
                  {s.parts.map((p, k) => (
                    <p key={k}>
                      {p.name} ·{" "}
                      {p.status === "EXEMPT"
                        ? "免修"
                        : p.score == null
                          ? "缺成绩"
                          : p.score + " 分"}{" "}
                      · {p.weight}% × {p.rate}% = {exact(p.effective)}%
                    </p>
                  ))}
                  {s.status === "INCLUDED" && used.length > 0 ? (
                    <p>
                      （
                      {used
                        .map((p) => p.score + " × " + exact(p.effective))
                        .join(" + ")}
                      ）÷（{used.map((p) => exact(p.effective)).join(" + ")}）≈{" "}
                      {fmt(s.score)} 分
                    </p>
                  ) : !s.parts.length ? (
                    <p>原版本未保留考核项明细。</p>
                  ) : null}
                </details>
              );
            })}
          </details>
        ))}
    </div>
  );
}
