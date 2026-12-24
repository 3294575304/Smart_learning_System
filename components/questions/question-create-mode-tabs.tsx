"use client";

import { Sparkles } from "lucide-react";
import { SegmentedTabs, type SegmentedTabItem } from "@/components/ui/segmented-tabs";

export type QuestionCreateMode = "manual" | "import" | "ai";

const ITEMS: ReadonlyArray<SegmentedTabItem<QuestionCreateMode>> = [
  { value: "manual", label: "手动创建", href: "/teacher/questions/new" },
  { value: "import", label: "批量导入", href: "/teacher/questions/import" },
  {
    value: "ai",
    label: "AI 出题",
    href: "/teacher/questions/ai",
    accent: "ai",
    icon: <Sparkles aria-hidden="true" className="size-3.5" />,
  },
];

export function QuestionCreateModeTabs({
  active,
}: {
  active: QuestionCreateMode;
}) {
  return (
    <SegmentedTabs
      ariaLabel="添加题目方式"
      asNav
      items={ITEMS}
      size="md"
      value={active}
    />
  );
}
