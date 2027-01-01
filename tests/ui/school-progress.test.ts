import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SchoolProgressTable } from "@/components/admin/governance/school-progress-table";
import type { SchoolMajorOverview } from "@/services/accreditation/school-overview-types";
Object.assign(globalThis, { React });

test("各学院使用同一五步明细，显示所选批次及未建原因，区分名录数与已建数", () => {
  const render = (college: string) => {
    const row = {
      collegeName: college,
      managers: [],
      threshold: 0.68,
      name: "计算机",
      id: "a",
      activeCycle: {
        id: "batch",
        name: "2025级",
        phase: "已发布",
        steps: {
          planUploaded: true,
          syllabusReady: true,
          reportsReady: true,
          checksReady: true,
          reportPublished: true,
          reviewStage: "已发布",
          totalCourses: 84,
          syllabusCount: 84,
          reportCount: 84,
          validMappingCount: 212,
          supportCount: 212,
        },
      },
    };
    const majors = [
      row,
      { ...row, id: "b", name: "人工智能", activeCycle: null },
    ] as unknown as SchoolMajorOverview[];
    return renderToStaticMarkup(
      React.createElement(SchoolProgressTable, {
        college,
        batch: "2025级",
        majors,
        onOpen: () => {},
      }),
    );
  };
  const first = render("软件学院"),
    second = render("信息工程学院");
  assert.equal(first.replaceAll("软件学院", "信息工程学院"), second);
  assert.match(first, /各专业评价进度/);
  assert.match(first, /212 \/ 212/);
  assert.match(first, /已建批次 1 个/);
  assert.match(first, /50.0%/);
  assert.match(first, /查看原因/);
  assert.match(first, /workspaceId=a&amp;cycleId=batch/);
  assert.doesNotMatch(first, /workspaceId=b/);
});
