import React from "react";
import { TeachingCategoryCards } from "@/components/dashboard/teaching-category-cards";
import Link from "next/link";
import {
  ASSIGNMENT_FILTER_LABELS,
  assignmentStatusOptions,
} from "@/services/assignments/presentation";
import { ASSIGNMENT_CATEGORY_LABELS } from "@/services/assignments/category";
import {
  assignmentListHref,
  needsGrading,
  type AssignmentFilterItem,
} from "@/services/assignments/list-filter";
import type { AssignmentListQuery } from "@/services/assignments/schemas";

const illustrations = [
  <g key="12" transform="rotate(12 80 65)">
    <rect
      x="43"
      y="17"
      width="81"
      height="104"
      rx="10"
      fill="currentColor"
      opacity=".22"
    />
    <rect
      x="34"
      y="11"
      width="81"
      height="104"
      rx="10"
      fill="white"
      stroke="currentColor"
      strokeOpacity=".55"
      strokeWidth="2"
    />
    <rect x="54" y="5" width="41" height="14" rx="5" fill="currentColor" />
    <path
      d="M49 40l4 4 7-9M49 62l4 4 7-9M49 84l4 4 7-9"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
    />
    <path
      d="M70 40h28M70 62h28M70 84h19"
      stroke="currentColor"
      opacity=".4"
      strokeWidth="5"
      strokeLinecap="round"
    />
  </g>,
  <g key="9" transform="rotate(9 80 65)">
    <path
      d="M66 15v35l-33 53q-8 15 11 15h71q19 0 11-15L93 50V15"
      fill="currentColor"
      opacity=".19"
      transform="translate(8 6)"
    />
    <path
      d="M66 15v35l-33 53q-8 15 11 15h71q19 0 11-15L93 50V15Z"
      fill="white"
      stroke="currentColor"
      strokeOpacity=".65"
      strokeWidth="2"
    />
    <path
      d="M55 75q12-7 28 0t21 0l17 29q5 9-8 9H46q-12 0-7-9Z"
      fill="currentColor"
      opacity=".72"
    />
    <path
      d="M61 15h37"
      stroke="currentColor"
      strokeWidth="7"
      strokeLinecap="round"
    />
    <circle cx="75" cy="90" r="5" fill="white" />
    <circle cx="92" cy="99" r="3" fill="white" />
    <circle cx="85" cy="62" r="4" fill="currentColor" opacity=".55" />
  </g>,
  <g key="-9" transform="rotate(-9 80 65)">
    <rect
      x="38"
      y="18"
      width="79"
      height="101"
      rx="10"
      fill="currentColor"
      opacity=".2"
    />
    <rect
      x="31"
      y="11"
      width="79"
      height="101"
      rx="10"
      fill="white"
      stroke="currentColor"
      strokeWidth="2"
      strokeOpacity=".5"
    />
    <path
      d="M47 37h46M47 53h36M47 69h24M47 90h36"
      stroke="currentColor"
      strokeWidth="4"
      opacity=".32"
      strokeLinecap="round"
    />
    <g transform="rotate(40 106 57)">
      <rect x="97" y="13" width="18" height="79" rx="5" fill="currentColor" />
      <path d="M97 91l9 17 9-17Z" fill="currentColor" />
      <path d="M97 26h18" stroke="white" strokeWidth="4" />
    </g>
  </g>,
];
const categories = [
  "COURSE_ASSIGNMENT",
  "COURSE_EXPERIMENT",
  "PRACTICE",
] as const;

export function AssignmentOverview({
  items,
  query,
}: {
  items: Pick<
    AssignmentFilterItem,
    "status" | "displayStatus" | "category" | "hasPendingSubmission"
  >[];
  query: AssignmentListQuery;
}) {
  const pending = items.filter(needsGrading);
  const active = items.filter((item) => item.displayStatus === "IN_PROGRESS");
  const cards = categories.map((key, i) => ({
    illustration: illustrations[i],
    label: ASSIGNMENT_CATEGORY_LABELS[key],
    href: assignmentListHref({ ...query, category: key }),
    count: items.filter((item) => item.category === key).length,
    active: active.filter((item) => item.category === key).length,
    secondary: pending.filter((item) => item.category === key).length,
  }));

  const statuses = assignmentStatusOptions(["CLOSED", "ARCHIVED", "REVOKED"])
    .map((status) => ({
      label: ASSIGNMENT_FILTER_LABELS[status],
      href: assignmentListHref({ ...query, status }),
      count: items.filter((item) => item.displayStatus === status).length,
    }))
    .filter((s) => s.count > 0);
  return (
    <TeachingCategoryCards
      kind="作业"
      allHref={assignmentListHref(query)}
      cards={cards}
      statuses={statuses}
      focus={{
        label: "待批改",
        count: pending.length,
        href: assignmentListHref({ ...query, pendingOnly: true }),
      }}
      newHref="/teacher/assignments/new"
      actions={
        <>
          <Link
            className="tt-btn-line"
            href="/teacher/assignments?section=HISTORY"
          >
            历史作业
          </Link>
          <Link
            className="tt-btn-line"
            href="/teacher/assignments?view=STUDENTS"
          >
            按学生查询
          </Link>
        </>
      }
    />
  );
}
