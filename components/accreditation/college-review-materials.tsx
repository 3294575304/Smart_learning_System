"use client";
import { useMemo, useState } from "react";
import type { Cycle, State } from "@/services/accreditation/schemas";
import { AdminModal } from "@/components/ui/admin-modal";
import {
  asReturn,
  locationLabel,
  stepLabels,
  type ReviewItem,
  type ReviewFocus,
} from "@/services/accreditation/review-guidance";
import { inspectMappings } from "@/services/accreditation/goal-matching";
import { ObjectiveLink } from "./objective-detail";
import type { Issue } from "./college-return-issues";

const button =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50";
const actionFor = (i: ReviewItem) =>
  i.step === 1
    ? "查看培养方案"
    : i.step === 2
      ? "查看大纲"
      : i.step === 3
        ? /来源|同步/.test(i.reason)
          ? "查看成绩来源"
          : "查看课程"
        : i.step === 4
          ? "查看指标点"
          : "查看未达标项";

export function ReviewFindings({
  items,
  identity,
  busy,
  onReturn,
  onLocate,
  initialOpen,
  focused,
  readOnly,
  final,
  extraReason,
  onHistory,
  blocked,
}: {
  items: ReviewItem[];
  identity: string;
  busy: boolean;
  initialOpen: boolean;
  focused: boolean;
  readOnly: boolean;
  final: boolean;
  blocked: boolean;
  extraReason?: string;
  onHistory: () => void;
  onReturn?: (items: Issue[]) => void;
  onLocate: (item: ReviewItem) => void;
}) {
  const [open, setOpen] = useState(initialOpen);
  const [selected, setSelected] = useState<string[]>([]);
  const [filter, setFilter] = useState(0);
  const first = items[0];
  if (!first) return null;
  const returned = first.kind === "return";
  const multi = items.length > 1;
  const chosen = items
    .filter((i) => selected.includes(JSON.stringify(i)))
    .flatMap((i) => asReturn(i) ?? []);
  const visible = items.filter((i) => !filter || filter === i.step);
  const attention = items.some(
    (i) => i.kind !== "material" && !(final && i.kind === "improve"),
  );
  const title = returned ? "本轮补正清单" : "材料与数据核对清单";
  const locate = (i: ReviewItem) => {
    setOpen(false);
    if (i.kind === "return" && i.step === 5) onHistory();
    else onLocate(i);
  };
  const color = returned
    ? "border-rose-200 bg-rose-50 text-rose-900"
    : attention
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : "border-sky-100 bg-sky-50 text-sky-900";
  const showList = multi || returned;
  return (
    <>
      <div
        data-review-guidance
        className={
          focused
            ? "flex flex-wrap items-center justify-between gap-2 text-sky-800"
            : "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 " +
              color
        }
      >
        <div
          role="status"
          className="min-w-0 flex-1 basis-52 leading-5 wrap-anywhere"
        >
          {focused ? (
            <b>已定位到相关材料</b>
          ) : (
            <>
              <b>
                {returned
                  ? "本轮退回 " + items.length + " 项" + (first.status?" · 已处理 "+items.filter(i=>i.status!=="待处理").length+" / "+items.length:"")
                  : multi
                    ? "有 " + items.length + " 项材料与数据需核查"
                    : [first.step !== 5 && locationLabel(first), first.reason]
                        .filter(Boolean)
                        .join(" · ")}
              </b>
              {blocked && !returned && (
                <span className="ml-2">
                  {readOnly
                    ? "暂不能发布，由学院和专业核对。"
                    : "请先处理影响发布的问题。"}
                </span>
              )}
              {!attention && first.kind === "material" && (
                <span className="ml-2">仅作材料提醒，不单独阻止发布。</span>
              )}
            </>
          )}
        </div>
        {showList ? (
          <button
            className={button}
            disabled={busy}
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          >
            {focused ? "返回" : "查看"}
            {returned ? "补正清单" : "核对清单"}
          </button>
        ) : (
          <button
            className={button}
            disabled={busy}
            onClick={() =>
              focused
                ? onLocate({ step: 5, kind: "check", reason: "" })
                : locate(first)
            }
          >
            {focused ? "返回报告概览" : actionFor(first)}
          </button>
        )}
      </div>
      {open && (
        <AdminModal
          open
          placement="center"
          size="xl"
          busy={busy}
          title={title + " · " + items.length + " 项"}
          description={identity}
          onClose={() => setOpen(false)}
          footer={
            <>
              <button
                className={button}
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                关闭
              </button>
              {onReturn && items.some(asReturn) && (
                <button
                  className={button + " text-rose-700"}
                  disabled={busy || !chosen.length}
                  onClick={() => {
                    setOpen(false);
                    onReturn(chosen);
                  }}
                >
                  退回报告并附所选问题（{chosen.length}/20）
                </button>
              )}
            </>
          }
        >
          {extraReason && (
            <p className="mb-3 rounded-lg bg-rose-50 p-3 text-xs break-words text-rose-900">
              {extraReason}
            </p>
          )}
          {multi && (
            <select
              aria-label="按步骤筛选问题"
              className={button + " text-xs"}
              value={filter}
              onChange={(e) => setFilter(Number(e.target.value))}
            >
              <option value={0}>全部步骤</option>
              {stepLabels.map(
                (s, j) =>
                  items.some((i) => i.step === j + 1) && (
                    <option key={s} value={j + 1}>
                      {s}
                    </option>
                  ),
              )}
            </select>
          )}
          <ol className="divide-y divide-slate-100 text-xs text-slate-700">
            {visible.map((i, n) => {
              const key = JSON.stringify(i);
              const checked = selected.includes(key);
              return (
                <li
                  key={key + n}
                  className="flex flex-wrap items-center gap-3 py-3"
                >
                  {onReturn && asReturn(i) && (
                    <input
                      type="checkbox"
                      aria-label={"选中" + locationLabel(i)}
                      checked={checked}
                      disabled={busy || (!checked && selected.length >= 20)}
                      onChange={() =>
                        setSelected(
                          checked
                            ? selected.filter((k) => k !== key)
                            : [...selected, key],
                        )
                      }
                    />
                  )}
                  <div className="min-w-0 flex-1 basis-52 wrap-anywhere">
                    <b>
                      第 {i.step} 步 · {locationLabel(i)}
                    </b>
                      {i.status && <span className="ml-2 text-sky-800">{i.status}</span>}
                    <p className="mt-1 leading-5">
                      {i.reason}
                      {i.kind === "material" ? "（仅作材料提醒）" : ""}
                    </p>
                    {i.explanation&&<p className="mt-1 text-emerald-800">专业说明　{i.explanation}</p>}
                  </div>
                  <button
                    disabled={busy}
                    className={button}
                    onClick={() => locate(i)}
                  >
                    {i.step === 5 && returned ? "审核记录" : actionFor(i)} →
                  </button>
                </li>
              );
            })}
          </ol>
        </AdminModal>
      )}
    </>
  );
}

export function CollegeReviewMaterials({
  state,
  cycle,
  step,
  items,
  focus,
  onReturn,
  busy,
}: {
  state: State;
  cycle: Cycle;
  step: number;
  items: ReviewItem[];
  focus?: ReviewFocus;
  onReturn?: (items: Issue[]) => void;
  busy: boolean;
}) {
  const [q, setQuery] = useState("");
  const [only, setOnly] = useState(false);
  const mappings = useMemo(() => inspectMappings(state), [state]);
  const contains = (text: string) =>
    text.toLowerCase().includes(q.toLowerCase().trim());
  const issues = items.filter((i) => i.step === (step === 1 ? 4 : step));
  const courses = state.courses.filter(
    (c) =>
      (!only || issues.some((i) => i.course === c.name)) &&
      contains(
        [
          c.name,
          c.syllabusName,
          ...c.goals.map((g) => g.id),
          ...mappings.filter((r) => r.course === c).map((r) => r.point.id),
        ].join(" "),
      ),
  );
  const points = state.points.filter(
    (p) =>
      (!only || issues.some((i) => i.pointId === p.id)) &&
      contains(
        [p.id, p.description, ...p.supports.map((a) => a.course)].join(" "),
      ),
  );
  const plan = step === 1;
  const syllabus = step === 2;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900">
          {stepLabels[step - 1]} ·{" "}
          {plan ? points.length + " 个指标点" : courses.length + " 门课程"}
        </h3>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => setOnly(e.target.checked)}
            />
            仅看待核对
          </label>
          <input
            type="search"
            aria-label="检索审核材料"
            placeholder="课程或指标点"
            className="max-w-full min-w-0 rounded-lg border px-3 py-2"
            value={q}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      {plan && (
        <p className="break-words text-slate-500">
          来源文档 · {state.source || "未记录"}　达标阈值 {state.threshold}
        </p>
      )}
      <div className="max-h-[35rem] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
        {plan
          ? points.map((p) => {
              const sum = p.supports.reduce((s, r) => s + r.weight, 0);
              return (
                <article
                  key={p.id}
                  tabIndex={-1}
                  data-review-target={focus?.pointId === p.id || undefined}
                  className="space-y-2 p-3 data-[review-target]:bg-sky-50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>
                      指标点 {p.id} ·{" "}
                      {state.requirements[Number(p.id.split("-")[0]) - 1]}
                    </strong>
                    <span
                      className={
                        Math.abs(sum - 1) > 1e-6
                          ? "text-rose-700"
                          : "text-emerald-700"
                      }
                    >
                      权重和 {Number(sum.toFixed(6))}
                      {Math.abs(sum - 1) > 1e-6 && " · 异常"}
                    </span>
                  </div>
                  <p>
                    {p.description}
                    {p.page ? " · 原文 P" + p.page : ""}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {p.supports.map((a) => (
                      <span
                        key={a.course}
                        className={
                          "rounded-md px-2 py-1 " +
                          (a.level === "待核对"
                            ? "bg-amber-50 text-amber-800"
                            : "bg-slate-50")
                        }
                      >
                        {a.course} · {+(100 * a.weight).toFixed(4)}% {a.level}
                      </span>
                    ))}
                  </div>
                </article>
              );
            })
          : courses.map((c) => {
              const rows = mappings.filter((r) => r.course === c);
              const submitted = !!cycle.submitted[c.name];
              return (
                <article
                  key={c.name}
                  tabIndex={-1}
                  data-review-target={focus?.course === c.name || undefined}
                  className="space-y-2 p-3 data-[review-target]:border-l-4 data-[review-target]:border-sky-600 data-[review-target]:bg-sky-50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-slate-900">{c.name}</strong>
                    <span className="min-w-0 flex-1 break-words text-slate-500">
                      {syllabus
                        ? c.syllabusName || "未记录大纲文件名"
                        : !submitted
                          ? "待补齐"
                          : cycle.bindings?.[c.name]
                            ? "平台正式成绩"
                            : "课程报告 / 手工录入"}
                    </span>
                    {onReturn && !!rows.length && (
                      <button
                        disabled={busy}
                        className="text-rose-700"
                        onClick={() =>
                          onReturn([
                            {
                              step: syllabus ? 2 : 3,
                              course: c.name,
                              reason: "",
                            },
                          ])
                        }
                      >
                        退回报告并标注此课
                      </button>
                    )}
                  </div>
                  {issues
                    .filter(
                      (i) =>
                        i.course === c.name &&
                        (items.length > 1 ||
                          focus?.course === c.name ||
                          i.kind === "return"),
                    )
                    .map((i, n) => (
                      <p key={n} className="text-amber-700">
                        {i.reason}
                      </p>
                    ))}
                  {syllabus &&
                    c.syllabusTargets?.map((t) => (
                      <details key={t.id}>
                        <summary className="cursor-pointer text-sky-800">
                          {t.id} → {t.points.join("、") || "未关联指标点"} ·{" "}
                          {t.name}
                        </summary>
                        <p className="my-1 rounded-lg bg-slate-50 p-2 break-words">
                          {t.evidence || "无大纲原文摘录"}
                        </p>
                      </details>
                    ))}
                  {!syllabus && submitted && (
                    <div className="flex flex-wrap gap-3">
                      {c.goals.map((g) => (
                        <ObjectiveLink key={g.id} course={c.name} goal={g.id}>
                          {g.id} ·{" "}
                          {cycle.scores[c.name]?.[g.id]?.toFixed(4) ?? "待出分"}
                        </ObjectiveLink>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <span>实际支撑</span>
                    {rows.length
                      ? rows.map((r) => (
                          <span
                            key={r.point.id}
                            className={
                              focus?.pointId === r.point.id &&
                              focus.course === c.name
                                ? "rounded-md bg-sky-100 px-2 py-1 font-semibold text-sky-900"
                                : "rounded-md bg-slate-50 px-2 py-1"
                            }
                          >
                            {r.point.id} →{" "}
                            {r.valid ? (
                              <ObjectiveLink
                                course={c.name}
                                goal={r.support.goals[0].id}
                              />
                            ) : (
                              <span className="text-amber-700">映射待核对</span>
                            )}
                          </span>
                        ))
                      : "暂无支撑关系"}
                  </div>
                </article>
              );
            })}
        {!(plan ? points : courses).length && (
          <p className="p-4">暂无匹配材料。</p>
        )}
      </div>
    </section>
  );
}
