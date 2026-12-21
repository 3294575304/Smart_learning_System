import { retainReviewOrigin } from "@/services/wrong-questions/filter-url";
import { withStudentAnalysisReturn } from "@/services/student-experience/analysis-navigation";
import { PageIndex } from "@/components/dashboard/page-index";

import type { WrongQuestionListQuery } from "@/services/wrong-questions/schemas";

function pageHref(query: WrongQuestionListQuery, page: number): string {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(query.pageSize),
  });
  if (query.source) params.set("source", query.source);
  if (query.group) params.set("group", query.group);
  if (query.keyword) params.set("keyword", query.keyword);
  if (query.classroomId) params.set("classroomId", query.classroomId);
  if (query.courseId) params.set("courseId", query.courseId);
  if (query.knowledgePointId)
    params.set("knowledgePointId", query.knowledgePointId);
  if (query.chapterId) params.set("chapterId", query.chapterId);
  if (query.type) params.set("type", query.type);
  if (query.isMastered !== undefined)
    params.set("isMastered", String(query.isMastered));
  if (query.isMastered === undefined) params.set("isMastered", "all");
  if (query.recentDays) params.set("recentDays", String(query.recentDays));
  return `/student/wrong-questions?${params.toString()}`;
}

interface Props {
  origin?: string;
  query: WrongQuestionListQuery;
  total: number;
  analysisReturn?: string;
  totalPages: number;
}

export function WrongQuestionPagination({
  origin,
  query,
  total,
  totalPages,
  analysisReturn,
}: Props) {
  if (totalPages <= 1) return null;

  return (
    <PageIndex
      ariaLabel="错题分页"
      hrefForPage={(page) =>
        withStudentAnalysisReturn(
          retainReviewOrigin(pageHref(query, page), origin),
          analysisReturn,
        )
      }
      page={query.page}
      summary={`共 ${total} 道，第 ${query.page} / ${totalPages} 页`}
      totalPages={totalPages}
    />
  );
}
