import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { prisma } from "@/lib/prisma";
import {
  formatDeliveryReportMarkdown,
  getDeliveryReadinessReport,
} from "@/services/system-health/delivery-check";

async function main() {
  const report = await getDeliveryReadinessReport();
  for (const item of report.checks) {
    const tag = `[${item.status}]`.padEnd(7);
    console.log(`${tag} ${item.name} — ${item.detail}`);
    if (item.remediation) {
      console.log(`        建议: ${item.remediation}`);
    }
  }
  console.log("-".repeat(60));
  console.log(
    `交付结论: ${report.overallStatus} (${report.summary.passed}/${report.summary.total} 通过, ${report.summary.warnings} 告警, ${report.summary.blocked} 阻断)`,
  );

  const outputDir = resolve(".data", "delivery-reports");
  await mkdir(outputDir, { recursive: true });
  const stamp = report.checkedAt.slice(0, 10).replaceAll("-", "");
  const outputPath = resolve(outputDir, `delivery-check-${stamp}.md`);
  await writeFile(outputPath, formatDeliveryReportMarkdown(report), "utf8");
  console.log(`验收报告已写入: ${outputPath}`);

  if (report.overallStatus === "BLOCKED") {
    process.exitCode = 1;
  }
}

main()
  .catch((error: unknown) => {
    console.error(
      "Delivery verification failed:",
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
