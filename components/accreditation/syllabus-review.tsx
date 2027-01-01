"use client";
import { CorrectionMarker } from "./correction-list";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  ArrowRight,
  BookOpenText,
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  Maximize2,
  Search,
} from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import { ObjectiveLink } from "./objective-detail";
import type { CoursePreview, SyllabusPreview } from "./syllabus-preview";
import styles from "./syllabus-review.module.css";
import type { WizardIssue } from "@/services/accreditation/wizard-issues";
import { revealIssue } from "./issue-list";

const link =
  "inline-flex items-center justify-center gap-1 rounded-md px-1 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-40";
const button =
  "inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700 disabled:opacity-40";
const warning =
  "mt-3 grid gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-amber-900";
type Props = {
  location?: WizardIssue;
  data: SyllabusPreview;
  disabled: boolean;
  locked: boolean;
  openPicker: (index: number) => void;
  choose: (
    course: CoursePreview,
    point: string,
    target: string,
    goal: string,
  ) => void;
  canChooseSaved: boolean;
  previous?: () => void;
  actions: ReactNode;
  supplement: ReactNode;
};
function Excerpt({ row, close }: { row: CoursePreview; close: () => void }) {
  return (
    <AdminModal
      open
      onClose={close}
      size="2xl"
      title="教学大纲节选"
      description={row.name + " · " + row.targets.length + " 个课程目标"}
      footer={
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="min-w-0 break-all">
            {row.file || "已保存的教学大纲"}
          </span>
          <button
            type="button"
            onClick={close}
            className={button + " shrink-0"}
          >
            关闭
          </button>
        </div>
      }
    >
      <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 text-xs leading-5 text-slate-700">
        <div className="hidden grid-cols-[5rem_minmax(0,1fr)_9rem] gap-3 bg-slate-50 px-4 py-3 font-semibold sm:grid">
          <span>编号</span>
          <span>课程目标原文</span>
          <span>大纲标注的指标点</span>
        </div>
        {row.targets.map((t, i) => (
          <div
            key={i}
            className="grid grid-cols-[auto_1fr] items-start gap-3 p-4 break-words sm:grid-cols-[5rem_minmax(0,1fr)_9rem]"
          >
            <b className="break-all text-sky-700">{t.id}</b>
            <p className="col-span-2 row-start-2 whitespace-pre-wrap sm:col-auto sm:row-auto">
              {t.name && t.name !== t.id ? t.name : "大纲未提取到目标说明"}
              {t.originalId && (
                <span className="mt-1 block break-words text-sky-800">
                  原课程《{t.originalCourse}》 · 原编号 {t.originalId} → 当前{" "}
                  {t.id}
                  {t.originalFile && t.originalFile !== row.file && (
                    <span className="block break-all text-slate-500">
                      {t.originalFile}
                    </span>
                  )}
                </span>
              )}
            </p>
            <div className="flex min-w-0 flex-wrap gap-1">
              {t.points.length ? (
                t.points.map((id) => (
                  <b key={id} className="rounded bg-sky-50 px-1.5 text-sky-800">
                    {id} {row.mappings.find((m) => m.point.id === id)?.gr}
                  </b>
                ))
              ) : (
                <span className="text-amber-700">未标注</span>
              )}
              {t.evidence && t.evidence.trim() !== t.points.join("、") && (
                <span className="w-full break-words whitespace-pre-wrap text-slate-500">
                  {t.evidence}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </AdminModal>
  );
}

function PointText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const value = text.replace(/^\s*\d+[-－]\d+[．.、]?\s*/u, "");
  if (!value) return null;
  if (value.length <= 22)
    return <p className="mt-0.5 text-slate-500">{value}</p>;
  return (
    <button
      type="button"
      aria-expanded={expanded}
      className="mt-0.5 text-left text-slate-600 hover:text-sky-700"
      onClick={() => setExpanded(!expanded)}
    >
      {expanded ? value : value.slice(0, 18) + "…"}
      <span className="ml-1 whitespace-nowrap text-sky-700">
        {expanded ? "收起" : "展开"}
      </span>
    </button>
  );
}

function Detail({
  row,
  disabled,
  locked,
  openPicker,
  choose,
  canChooseSaved,
  previous,
  supplement,
  seen,
  toggle,
}: Omit<Props, "data" | "actions"> & {
  row: CoursePreview;
  seen: boolean;
  toggle: () => void;
}) {
  const [excerpt, setExcerpt] = useState(false);
  const { draft, index, targets, mappings, ready, name } = row;
  const canChoose =
    !locked && !row.invalid && !row.duplicate && (!!draft || canChooseSaved);
  const missing = mappings.filter((m) => !m.goal);
  const multi = targets.find(
    (t) => mappings.filter((m) => m.goal?.id === t.id).length > 1,
  );
  return (
    <section
      id="syllabus-detail"
      className={styles.detail}
      aria-label="大纲映射详情"
    >
      <div>
      <CorrectionMarker step={2} course={name}/>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 pr-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold break-words text-slate-900">
            {name}
          </h3>
          <span className="text-slate-500">{targets.length} 个课程目标</span>
          {mappings.length > 0 && (
            <span
              className={
                "rounded-full px-2 py-0.5 font-semibold " +
                (ready < mappings.length
                  ? "bg-amber-50 text-amber-800"
                  : "bg-emerald-50 text-emerald-700")
              }
            >
              {ready} / {mappings.length} 已明确
            </span>
          )}
        </div>
        {!!targets.length && (
          <button
            type="button"
            className={link}
            aria-haspopup="dialog"
            onClick={() => setExcerpt(true)}
          >
            <BookOpenText size={15} />
            查看大纲节选
            <Maximize2 size={12} />
          </button>
        )}
      </div>
      </div>
      <div
        className={styles.region}
        role="region"
        aria-label="核对课程支撑关系"
        tabIndex={0}
      >
        {draft && index !== undefined && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-sky-50/70 px-3 py-2 text-xs">
            <span className="min-w-0 flex-1 basis-44 break-words">
              <b>
                {draft.skipped
                  ? "已跳过"
                  : !draft.selected
                    ? "未匹配"
                    : draft.automatic === draft.selected
                      ? "自动匹配"
                      : "手动指定"}
              </b>{" "}
              · {draft.course}
              {draft.course !== name && " → " + name}
              {(!draft.selected || row.duplicate) && (
                <span className="block text-slate-500">{draft.file}</span>
              )}
            </span>
            {!locked && (
              <button
                type="button"
                className={button}
                disabled={disabled}
                onClick={() => openPicker(index)}
              >
                {draft.selected ? "更换" : "指定"}方案课程
              </button>
            )}
          </div>
        )}
        {row.invalid && (
          <p className={warning}>
            同一大纲出现重复的 OBJ 编号，请更正后补传，或跳过该大纲。
          </p>
        )}
        {row.duplicate && (
          <p className={warning}>
            多份大纲指向同一课程。请更换课程或跳过多余的大纲。
          </p>
        )}
        {row.retained && (
          <p className={warning}>
            本次课程目标有变化。保存后，旧成绩将移入未关联记录，不参与本批次计算。
          </p>
        )}
        {targets.some((t) => t.originalId) && (
          <div className="mb-2 grid gap-1 rounded-lg bg-sky-50 px-3 py-2 text-sky-900">
            <b>
              {draft
                ? "合并大纲 · 请在保存前核对目标编号"
                : "合并大纲 · 编号来源"}
            </b>
            {targets.map(
              (t, i) =>
                t.originalId && (
                  <span key={i}>
                    原课程《{t.originalCourse}》 · 原编号 {t.originalId} → 当前{" "}
                    {t.id}
                  </span>
                ),
            )}
          </div>
        )}
        {!!mappings.length && (
          <div className="rounded-lg border border-slate-200">
            <div className={styles.map + " " + styles.head}>
              <span>课程目标（OBJ）</span>
              <span />
              <span>方案指标点</span>
              <span className={styles.weight}>方案权重</span>
              <span className="text-center">核对状态</span>
            </div>
            {mappings.map(
              ({ point, support, goal, candidates, status, manual, gr }) => (
                <div
                  key={point.id}
                  id={"syllabus-point-" + point.id}
                  className={styles.map + (goal ? "" : " bg-amber-50/50")}
                >
                  <div>
                    <strong
                      className={goal ? "text-sky-700" : "text-amber-800"}
                    >
                      {goal ? (
                        draft ? (
                          goal.id
                        ) : (
                          <ObjectiveLink
                            course={name}
                            goal={support.goals[0].id}
                          >
                            {goal.id}
                          </ObjectiveLink>
                        )
                      ) : (
                        candidates.map((c) => c.target.id).join(" / ") ||
                        (!targets.length ? "缺少大纲" : "未标注")
                      )}
                    </strong>
                    <p className="mt-0.5 text-slate-600">
                      {goal
                        ? goal.name === goal.id
                          ? "未提取到目标说明"
                          : goal.name
                        : candidates.length > 1
                          ? "请选择一个课程目标"
                          : candidates[0]?.target.name || "未找到明确对应关系"}
                    </p>
                  </div>
                  <ArrowRight
                    size={14}
                    className="text-slate-400"
                    aria-hidden
                  />
                  <div>
                    <b className="text-slate-900">{point.id}</b>{" "}
                    <span>{gr || "毕业要求 " + point.id.split("-")[0]}</span>
                    <PointText text={point.description} />
                  </div>
                  <span className={styles.weight}>
                    {+(support.weight * 100).toFixed(4)}%
                  </span>
                  <span
                    className={
                      styles.status +
                      " " +
                      (!goal
                        ? "bg-amber-100 text-amber-900"
                        : manual || candidates.length > 1
                          ? "bg-sky-50 text-sky-800"
                          : "bg-emerald-50 text-emerald-700")
                    }
                  >
                    {status}
                  </span>
                </div>
              ),
            )}
          </div>
        )}
        {!mappings.length && (
          <p className="rounded-lg bg-slate-50 p-3">
            {draft && !draft.selected
              ? "请指定培养方案中的课程后核对映射，未指定的大纲不会导入。"
              : row.duplicate
                ? "请先核对大纲归属。"
                : "培养方案未列出该课程的指标点支撑关系。"}
          </p>
        )}
        {mappings
          .filter(
            (m) => m.candidates.length > 1 && !row.invalid && !row.duplicate,
          )
          .map((m) => (
            <div key={m.point.id} className={warning}>
              <b>
                指标点 {m.point.id} 对应 {m.candidates.length} 个 OBJ，
                {m.goal
                  ? "当前选用 " + m.goal.id
                  : canChoose
                    ? "请选择本次计算采用的一个目标。"
                    : "请核对目标映射。"}
              </b>
              {m.candidates.map(({ target, goalId }) => (
                <div
                  key={target.id}
                  className="flex flex-wrap items-start gap-2"
                >
                  {canChoose ? (
                    <button
                      type="button"
                      disabled={disabled || !goalId || target.id === m.goal?.id}
                      className={button}
                      onClick={() =>
                        goalId && choose(row, m.point.id, target.id, goalId)
                      }
                    >
                      {m.goal?.id === target.id ? "已选 " : "选用 "}
                      {target.id}
                    </button>
                  ) : (
                    <b>{target.id}</b>
                  )}
                  <span className="min-w-0 flex-1 basis-44">
                    {target.name}
                    {!goalId && "（未匹配当前课程目标）"}
                  </span>
                </div>
              ))}
            </div>
          ))}
        {!targets.length && (
          <div className={warning}>
            <b>尚未关联教学大纲</b>请核对课程名称，或补传该课程的大纲。
            {!locked && (
              <div className="flex flex-wrap items-center gap-3">
                {supplement}
                {previous && (
                  <button
                    className={link}
                    type="button"
                    onClick={previous}
                    disabled={disabled}
                  >
                    返回第一步核对
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {!!targets.length &&
          !row.invalid &&
          !row.duplicate &&
          (missing.some((m) => m.candidates.length < 2) ||
            !!row.unmarked.length) && (
            <div className={warning}>
              {missing.some((m) => !m.candidates.length) && (
                <b>
                  方案中的{" "}
                  {missing
                    .filter((m) => !m.candidates.length)
                    .map((m) => m.point.id)
                    .join("、")}{" "}
                  暂无对应目标。
                </b>
              )}
              {missing.some((m) => m.candidates.length === 1) && (
                <span>
                  大纲目标与现有课程目标不一致，请核对目标编号和描述。
                </span>
              )}
              {!!row.unmarked.length && (
                <span>
                  {row.unmarked.map((t) => t.id).join("、")} 未标明指标点。
                </span>
              )}
              {!locked && (
                <div>可补传修订版大纲，或在第四步核对映射。 {supplement}</div>
              )}
            </div>
          )}
        {!!row.extra.length && (
          <div
            className={
              seen
                ? "mt-3 flex flex-wrap items-center justify-between gap-2 text-slate-600"
                : warning
            }
          >
            <b>{row.extra.length} 条方案外映射</b>
            <p>
              {row.extra.map((e) => e.goal + " → " + e.id).join("、")}{" "}
              未列入本课程的培养方案支撑关系，不参与计算。
            </p>
            <button
              type="button"
              className={button + " justify-self-start"}
              onClick={toggle}
            >
              {seen ? "重新核对" : "已知悉，不计入"}
            </button>
          </div>
        )}
        {mappings.some((m) => m.manual) && (
          <p className={warning}>
            人工指定的目标来自现有核对记录，与大纲标注不同。请核实该选择及对应依据。
          </p>
        )}
      </div>
      <p className="mt-2.5 flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-slate-600">
        <Info size={15} className="mt-0.5 shrink-0 text-sky-600" />
        {multi
          ? multi.id +
            " 同时支撑 " +
            mappings
              .filter((m) => m.goal?.id === multi.id)
              .map((m) => m.point.id)
              .join(" 和 ") +
            "，各指标点分别计算。"
          : "同一 OBJ 可支撑多个指标点。每条支撑关系只采用一个 OBJ。"}
      </p>
      {excerpt && <Excerpt row={row} close={() => setExcerpt(false)} />}
    </section>
  );
}

export function SyllabusReview({
  data,
  actions,
  location,
  ...controls
}: Props) {
  const [query, setQuery] = useState("");
  const [attention, setAttention] = useState(false);
  const [focus, setFocus] = useState("");
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const list = useRef<HTMLDivElement>(null);
  const lastLocation = useRef<WizardIssue | undefined>(undefined);
  useEffect(() => {
    if (!location || lastLocation.current === location) return;
    lastLocation.current = location;
    const target = data.entries.find((row) =>
      location.rowId
        ? row.id === location.rowId
        : location.course
          ? row.name === location.course ||
            row.targets.some((t) => t.originalCourse === location.course)
          : row.mappings.some((m) => m.point.id === location.pointId),
    );
    if (!target) return revealIssue("wizard-upload-2");
    setQuery("");
    setAttention(false);
    setFocus(target.id);
    const point = target.mappings.find((m) => m.point.id === location.pointId);
    revealIssue(point ? "syllabus-point-" + point.point.id : "syllabus-detail");
  }, [data.entries, location]);
  const warningFor = (row: CoursePreview) =>
    row.warning === "方案外" && seen.has(row.id)
      ? row.unmarked.length
        ? "未标注"
        : row.mappings.some((m) => m.manual)
          ? "人工指定"
          : ""
      : row.warning;
  const issues = data.entries.filter((r) => warningFor(r));
  const key = query.trim().toLowerCase();
  const visible = (attention ? issues : data.entries).filter((r) =>
    [
      r.name,
      r.draft?.course,
      r.file,
      ...r.targets.map((t) => t.originalCourse),
    ].some((v) => v?.toLowerCase().includes(key)),
  );
  const active = visible.find((r) => r.id === focus) ?? visible[0];
  const index = visible.indexOf(active);
  function reset() {
    setAttention(false);
    setQuery("");
    setFocus("");
  }
  function nextWarning() {
    const at = data.entries.indexOf(active);
    const next = data.entries.slice(at + 1).find(warningFor) ?? issues[0];
    if (next) {
      setQuery("");
      setFocus(next.id);
    }
  }
  useEffect(() => {
    const container = list.current;
    const el = container?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!el || !container) return;
    const top =
      el.getBoundingClientRect().top - container.getBoundingClientRect().top;
    if (top < 0) container.scrollTop += top;
    else if (top + el.offsetHeight > container.clientHeight)
      container.scrollTop += top + el.offsetHeight - container.clientHeight;
  }, [active?.id, attention, query, index]);
  const pending = data.total - data.ready;
  return (
    <div className={styles.review}>
      <div className={styles.split}>
        <aside className={styles.side} aria-label="大纲课程">
          <label className="relative block">
            <Search
              size={14}
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              aria-label="搜索课程"
              placeholder="搜索课程名称"
              maxLength={300}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setFocus("");
              }}
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-2 pl-8 text-xs"
            />
          </label>
          <div className="my-2 flex rounded-lg bg-slate-100 p-0.5">
            {[false, true].map((mode) => (
              <button
                key={String(mode)}
                type="button"
                aria-pressed={attention === mode}
                onClick={() => {
                  setAttention(mode);
                  setFocus("");
                }}
                className={
                  "flex-1 rounded-md px-1 py-1.5 text-xs font-semibold whitespace-nowrap " +
                  (attention === mode
                    ? "bg-white text-sky-700 shadow-sm"
                    : "text-slate-600")
                }
              >
                {mode
                  ? "需关注 " + issues.length
                  : "全部 " + data.entries.length}
              </button>
            ))}
          </div>
          <div className={styles.list} ref={list}>
            {visible.map((r) => (
              <button
                key={r.id}
                type="button"
                className={styles.course}
                aria-pressed={r.id === active.id}
                onClick={() => setFocus(r.id)}
              >
                <span>{r.name}</span>
                <span
                  className={
                    "inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold " +
                    (warningFor(r)
                      ? "text-amber-700"
                      : r.draft?.skipped
                        ? "text-slate-500"
                        : "text-emerald-700")
                  }
                >
                  {warningFor(r) ||
                    (r.draft?.skipped ? (
                      "已跳过"
                    ) : (
                      <>
                        <Check size={12} />
                        {r.ready}/{r.mappings.length}
                      </>
                    ))}
                </span>
              </button>
            ))}
          </div>
          <div className={styles.page}>
            <button
              type="button"
              className={link}
              disabled={index <= 0}
              onClick={() => setFocus(visible[index - 1].id)}
            >
              <ChevronLeft size={13} />
              上一门
            </button>
            <span className="tabular-nums">
              {index + 1} / {visible.length}
            </span>
            <button
              type="button"
              className={link}
              disabled={index >= visible.length - 1}
              onClick={() => setFocus(visible[index + 1].id)}
            >
              下一门
              <ChevronRight size={13} />
            </button>
          </div>
          {!!active && (
            <div className={styles.mobile}>
              <select
                className="w-full min-w-0"
                aria-label="选择课程"
                value={active.id}
                onChange={(e) => setFocus(e.target.value)}
              >
                {visible.map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.name}
                    {warningFor(r) ? " · " + warningFor(r) : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </aside>
        {active ? (
          <Detail
            {...controls}
            key={active.id}
            row={active}
            seen={seen.has(active.id)}
            toggle={() =>
              setSeen((prev) => {
                const copy = new Set(prev);
                if (!copy.delete(active.id)) copy.add(active.id);
                return copy;
              })
            }
          />
        ) : (
          <div className="grid place-content-center gap-3 p-6 text-center text-slate-500">
            {query ? "没有符合条件的课程" : "当前没有需关注的课程"}
            <button type="button" className={link} onClick={reset}>
              查看全部课程
            </button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3">
        <span className="min-w-0 flex-1 basis-48 text-slate-600">
          {pending
            ? pending +
              " 条映射" +
              (controls.locked ? "待核对。" : "可留到第四步核对。")
            : "全部支撑关系已明确。"}
          {data.entries.some((r) => r.extra.length) && "方案外映射不计入计算。"}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {!!issues.length && (
            <button type="button" className={button} onClick={nextWarning}>
              下一项提醒
              <ArrowRight size={14} />
            </button>
          )}
          {actions}
        </div>
      </div>
    </div>
  );
}
