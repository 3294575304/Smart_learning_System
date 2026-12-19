import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PaperDraftList } from "@/components/exams/paper-draft-list";
import { buildBreadcrumbs } from "@/components/dashboard/breadcrumbs";

test("试卷草稿箱展示空状态、解析进度和审核入口", () => {
  assert.match(
    renderToStaticMarkup(React.createElement(PaperDraftList, { drafts: [] })),
    /暂无试卷草稿/,
  );
  const html = renderToStaticMarkup(
    React.createElement(PaperDraftList, {
      drafts: [
        {
          id: "draft1",
          sourceFileName: "期中卷.docx",
          title: "",
          status: "PENDING",
          job: { status: "RUNNING", progress: 42 },
          updatedAt: new Date(0),
          _count: { questions: 3 },
        },
      ],
    }),
  );
  assert.ok(html.includes("/teacher/exams/drafts/draft1"));
  assert.match(html, /期中卷.docx/);
  assert.match(html, /解析中 42%/);
});
test("草稿详情可以通过面包屑返回草稿箱", () => {
  const path = "/teacher/exams/drafts";
  assert.equal(buildBreadcrumbs(path).at(-1)?.label, "试卷草稿箱");
  assert.equal(buildBreadcrumbs(path + "/draft1").at(-2)?.href, path);
});
