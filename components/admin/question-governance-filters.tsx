"use client";

import { QuestionStatus, QuestionType } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";

import { SystemSelect } from "@/components/ui/system-select";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import type { AdminQuestionListQuery } from "@/services/admin/questions/schemas";
import type { AdminQuestionCreatorOption } from "@/services/admin/questions/types";
import type { QuestionImportCourseOption } from "@/services/question-import/types";

export function QuestionGovernanceFilters({
  query,
  creators,
  courses,
}: {
  query: AdminQuestionListQuery;
  creators: AdminQuestionCreatorOption[];
  courses: QuestionImportCourseOption[];
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);

  const submitWith = (field: string, nextValue: string) => {
    const form = formRef.current;
    const params = new URLSearchParams();
    if (form) {
      const fd = new FormData(form);
      for (const [key, val] of fd.entries()) {
        if (typeof val === "string" && val.length > 0) params.set(key, val);
      }
    }
    if (nextValue) {
      params.set(field, nextValue);
    } else {
      params.delete(field);
    }
    params.delete("page");
    const qs = params.toString();
    router.push(qs ? `/admin/questions?${qs}` : "/admin/questions");
  };

  return (
    <form
      ref={formRef}
      className="space-y-4 rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs"
      method="get"
    >
      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-slate-600">关键词</span>
        <input
          className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-xs transition outline-none placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15"
          defaultValue={query.keyword}
          maxLength={120}
          name="keyword"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="搜索标题、题干或标签"
        />
      </label>

      <fieldset className="space-y-3 border-t border-slate-100 pt-3">
        <legend className="px-1 text-xs font-semibold text-slate-500">
          题目内容与来源
        </legend>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div className="space-y-1">
            <span className="block text-xs font-medium text-slate-600">
              题型
            </span>
            <SystemSelect
              ariaLabel="筛选题型"
              className="w-full"
              name="type"
              onChange={(next) => submitWith("type", next)}
              options={[
                { value: "", label: "全部题型" },
                ...Object.values(QuestionType).map((type) => ({
                  value: type,
                  label: QUESTION_TYPE_LABELS[type],
                })),
              ]}
              value={query.type ?? ""}
            />
          </div>
          <div className="space-y-1">
            <span className="block text-xs font-medium text-slate-600">
              课程分类
            </span>
            <SystemSelect
              ariaLabel="筛选课程分类"
              className="w-full"
              name="categoryId"
              onChange={(next) => submitWith("categoryId", next)}
              options={[
                { value: "", label: "全部课程分类" },
                ...courses.map((point) => ({
                  value: point.id,
                  label: point.name,
                })),
              ]}
              value={query.categoryId ?? ""}
            />
          </div>
          <div className="space-y-1">
            <span className="block text-xs font-medium text-slate-600">
              创建者
            </span>
            <SystemSelect
              ariaLabel="筛选创建者"
              className="w-full"
              name="creatorId"
              onChange={(next) => submitWith("creatorId", next)}
              options={[
                { value: "", label: "全部创建者" },
                ...creators.map((creator) => ({
                  value: creator.id,
                  label: `${creator.displayName}（${creator.role === "ADMIN" ? "管理员" : "教师"}）`,
                })),
              ]}
              value={query.creatorId ?? ""}
            />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-3 border-t border-slate-100 pt-3">
        <legend className="px-1 text-xs font-semibold text-slate-500">
          治理状态
        </legend>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div className="space-y-1">
            <span className="block text-xs font-medium text-slate-600">
              状态
            </span>
            <SystemSelect
              ariaLabel="筛选题目状态"
              className="w-full"
              name="status"
              onChange={(next) => submitWith("status", next)}
              options={[
                { value: "", label: "全部状态" },
                { value: QuestionStatus.ACTIVE, label: "正常" },
                { value: QuestionStatus.INACTIVE, label: "已停用" },
                { value: QuestionStatus.ARCHIVED, label: "已归档" },
                { value: QuestionStatus.DRAFT, label: "草稿" },
              ]}
              value={query.status ?? ""}
            />
          </div>
          <div className="flex items-end justify-end sm:col-span-1 xl:col-span-2">
            <Link
              className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              href="/admin/questions"
            >
              重置
            </Link>
          </div>
        </div>
      </fieldset>
      <input name="pageSize" type="hidden" value={query.pageSize} />
    </form>
  );
}
