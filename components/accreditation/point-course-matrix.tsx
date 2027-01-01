"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  selectedGoal,
  type MatrixCourse,
  type SupportRow,
} from "@/services/accreditation/alpha-matrix";
import { GoalSelect } from "./goal-select";
import { ObjectiveLink } from "./objective-detail";

type Point = SupportRow["point"];
type Props = {
  courses: MatrixCourse[];
  points: Point[];
  focused?: Point;
  frozen: boolean;
  disabled: boolean;
  filterKey: string;
  onFocusPoint: (id: string) => void;
  onCourse: (item: MatrixCourse, point?: string) => void;
  onGoal: (row: SupportRow, id: string) => void;
};

export const supportPercent = (value: number) =>
  Number((value * 100).toFixed(6)) + "%";

export function PointCourseMatrix({
  courses,
  points,
  focused,
  frozen,
  disabled,
  filterKey,
  onFocusPoint,
  onCourse,
  onGoal,
}: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const drag = useRef<{ id: number; x: number; left: number } | null>(null);
  const moved = useRef(false);

  function stepCourse(e: KeyboardEvent<HTMLElement>) {
    const element = frame.current;
    if (!element || e.target !== e.currentTarget) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const column = element.querySelector("thead th:nth-child(2)");
    if (!column) return;
    e.preventDefault();
    element.scrollLeft +=
      column.getBoundingClientRect().width * (e.key === "ArrowLeft" ? -1 : 1);
  }

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setOverflow(element.scrollWidth > element.clientWidth + 1);
    });
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, []);

  // 切换筛选从首列开始，保存或撤销 OBJ 时仍停留在正在编辑的课程。
  useEffect(() => {
    if (frame.current) frame.current.scrollLeft = 0;
  }, [filterKey]);

  const columns = courses.map((item) => ({
    item,
    byPoint: new Map(item.rows.map((row) => [row.point.id, row])),
  }));
  return (
    <div className="space-y-3">
      <div
        ref={frame}
        role="region"
        aria-label="课程矩阵"
        tabIndex={overflow ? 0 : undefined}
        onKeyDown={stepCourse}
        className={
          "@container relative max-h-[60vh] scroll-pt-20 scroll-pl-[136px] overflow-auto overscroll-x-contain rounded-xl border border-slate-200 focus-visible:ring-2 focus-visible:ring-sky-300 " +
          (overflow
            ? "cursor-grab select-none data-dragging:cursor-grabbing"
            : "")
        }
        onPointerDown={(e) => {
          moved.current = false;
          // 触屏和滚动条交给浏览器，保留下拉框原生选择操作。
          if (
            !overflow ||
            e.pointerType !== "mouse" ||
            e.button !== 0 ||
            !(e.target instanceof Element) ||
            e.target === e.currentTarget ||
            e.target.closest("select, option")
          )
            return;
          drag.current = {
            id: e.pointerId,
            x: e.clientX,
            left: e.currentTarget.scrollLeft,
          };
          e.target.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const start = drag.current;
          if (start?.id !== e.pointerId) return;
          const delta = e.clientX - start.x;
          if (!moved.current && Math.abs(delta) < 5) return;
          moved.current = true;
          e.currentTarget.dataset.dragging = "";
          e.currentTarget.scrollLeft = start.left - delta;
        }}
        onLostPointerCapture={(e) => {
          if (drag.current?.id !== e.pointerId) return;
          drag.current = null;
          delete e.currentTarget.dataset.dragging;
        }}
        onClickCapture={(e) => {
          // 拖拽起点可以在课程名或权重上，松手不能误开详情。
          if (moved.current && e.detail > 0) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        <table
          aria-label="指标点 × 课程"
          className="w-full table-fixed border-separate border-spacing-0 text-center text-xs tabular-nums [--axis:88px] [--course:112px] @[480px]:[--axis:136px] @[480px]:[--course:120px]"
          style={{
            minWidth: `calc(var(--axis) + ${columns.length} * var(--course))`,
          }}
        >
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky top-0 left-0 z-20 w-[var(--axis)] bg-slate-100 p-1"
              >
                <button
                  type="button"
                  aria-pressed={!focused}
                  onClick={() => onFocusPoint("")}
                  className="w-full rounded-lg py-2 font-semibold text-sky-700 hover:bg-sky-100 aria-pressed:text-slate-700"
                >
                  全部指标点
                </button>
              </th>
              {columns.map(({ item }) => (
                <th
                  key={item.course.name}
                  scope="col"
                  className="sticky top-0 z-10 border-l border-slate-200 bg-slate-100 px-1.5 py-2 text-slate-700"
                >
                  <button
                    type="button"
                    title={item.course.name}
                    onClick={() => onCourse(item, focused?.id)}
                    className="block w-full py-1 leading-5 hover:text-sky-700 hover:underline"
                  >
                    <span className="line-clamp-2 text-balance break-all whitespace-normal">
                      {item.course.name}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((point) => {
              const active = point.id === focused?.id;
              return (
                <tr
                  key={point.id}
                  className={active ? "bg-sky-50" : "hover:bg-sky-50/50"}
                >
                  <th
                    scope="row"
                    className="sticky left-0 z-[1] border-t border-slate-200 bg-slate-50 p-0"
                  >
                    <button
                      type="button"
                      aria-label={"指标点 " + point.id}
                      aria-pressed={active}
                      title={point.description}
                      onClick={() => onFocusPoint(active ? "" : point.id)}
                      className="flex min-h-[76px] w-full flex-col items-center justify-center gap-1 border-l-[3px] border-transparent px-2 py-2 hover:bg-sky-100/60 focus-visible:-outline-offset-2 aria-pressed:border-sky-600 aria-pressed:bg-sky-100"
                    >
                      <span className="text-sm font-bold text-sky-800">
                        {point.id}
                      </span>
                      <span className="line-clamp-2 text-xs font-medium break-all whitespace-normal text-slate-600">
                        {point.description}
                      </span>
                    </button>
                  </th>
                  {columns.map(({ item, byPoint }) => {
                    const row = byPoint.get(point.id);
                    const value = row ? selectedGoal(row) : "";
                    const weight = row && supportPercent(row.support.weight);
                    return (
                      <td
                        key={item.course.name}
                        className="border-t border-l border-slate-200 px-1 py-2"
                      >
                        {!row ? (
                          <span
                            className="text-slate-300"
                            aria-label="无支撑关系"
                          >
                            —
                          </span>
                        ) : (
                          <div className="mx-auto flex max-w-32 flex-col gap-1">
                            {item.course.goals.length ? (
                              <GoalSelect
                                compact
                                row={row}
                                value={value}
                                disabled={disabled}
                                onSelect={(id) => onGoal(row, id)}
                              />
                            ) : (
                              <button
                                type="button"
                                className="h-8 text-xs font-semibold text-amber-700 hover:underline"
                                onClick={() => onCourse(item, point.id)}
                              >
                                缺少目标
                              </button>
                            )}
                            <div
                              className="text-xs break-all text-slate-600"
                              title={"课程支撑权重 " + weight}
                            >
                              {value ? (
                                <ObjectiveLink
                                  course={item.course.name}
                                  goal={value}
                                >
                                  <span className="sr-only">
                                    查看计算过程，课程支撑权重
                                  </span>
                                  {weight}
                                </ObjectiveLink>
                              ) : (
                                weight
                              )}
                            </div>
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs leading-5 text-slate-500">
        {overflow && (
          <span className="font-semibold text-sky-700">
            左右拖动查看课程。{" "}
          </span>
        )}
        点击指标点筛选课程，点击权重查看计算过程。横线表示无支撑关系。
        {frozen ? "当前方案只读。" : "修改 OBJ 后自动保存，原始成绩不变。"}
      </p>
    </div>
  );
}
