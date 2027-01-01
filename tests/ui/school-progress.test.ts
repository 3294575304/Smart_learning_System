import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SchoolProgressTable } from "@/components/admin/governance/school-progress-table";
import type { SchoolMajorOverview } from "@/services/accreditation/school-overview-types";
Object.assign(globalThis, { React });

test("专业进度保留批次核查与未建原因，不再重复显示汇总卡片", () => {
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
  assert.doesNotMatch(first, /已建批次 1 个|已完成核对|材料齐全/);
  assert.match(first, /课程数据收集进度/);
  assert.doesNotMatch(first, /归集|课程复核|待送审|支撑课报送/);
  assert.match(first, /查看原因/);
  assert.equal(first.match(/data-evaluation-status="approved"/g)?.length, 1);
  assert.match(first, /data-evaluation-status="neutral"/);
  assert.match(first, /lucide-circle-check/);
  assert.match(first, /<option value="已撤回">已撤回<\/option>/);
  assert.match(first, /workspaceId=a&amp;cycleId=batch/);
  assert.doesNotMatch(first, /workspaceId=b/);
});
