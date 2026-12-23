import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export function percentile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return Math.round(sorted[idx]!);
}

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

async function runLoadTest() {
  const baseUrl = parseArg("base-url", "http://127.0.0.1:3000").replace(
    /\/+$/,
    "",
  );
  const concurrency = Math.max(1, Number(parseArg("concurrency", "30")) || 30);
  const totalRequests = Math.max(
    concurrency,
    Number(parseArg("requests", "150")) || 150,
  );
  const paths = parseArg("paths", "/login,/api/health")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  const latencies: number[] = [];
  let completed = 0;
  let errors = 0;
  let cursor = 0;
  const startedAt = performance.now();

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= totalRequests) return;
      const targetPath = paths[idx % paths.length]!;
      const t0 = performance.now();
      try {
        const res = await fetch(`${baseUrl}${targetPath}`, {
          redirect: "manual",
          cache: "no-store",
        });
        await res.arrayBuffer();
        if (res.status >= 500) errors += 1;
      } catch {
        errors += 1;
      } finally {
        latencies.push(performance.now() - t0);
        completed += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedSec = Math.max(0.001, (performance.now() - startedAt) / 1000);
  latencies.sort((a, b) => a - b);

  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);
  const p99 = percentile(latencies, 99);
  const max = Math.round(latencies.at(-1) ?? 0);
  const rps = Number((completed / elapsedSec).toFixed(1));
  const errorRate = Number(((errors / Math.max(1, completed)) * 100).toFixed(2));
  const passed = errorRate <= 1 && p95 <= 1500;

  console.log(`Target: ${baseUrl} (${paths.join(", ")})`);
  console.log("-".repeat(64));
  console.log(
    `Completed: ${completed}/${totalRequests} | Errors: ${errors} (${errorRate}%) | RPS: ${rps} req/s`,
  );
  console.log(`Latency:   P50=${p50}ms | P95=${p95}ms | P99=${p99}ms | Max=${max}ms`);
  console.log(
    `Verdict:   ${passed ? "PASS" : "WARN"} (ErrorRate <= 1%, P95 <= 1500ms)`,
  );

  const outDir = resolve(".data", "delivery-reports");
  await mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const outPath = resolve(outDir, `load-test-${stamp}.md`);
  const md = [
    "# 智学课堂 · 高并发压测验收报告",
    "",
    `- **压测时间**：${new Date().toISOString()}`,
    `- **目标地址**：${baseUrl}`,
    `- **压测路径**：${paths.join("、")}`,
    `- **并发数 / 总请求数**：${concurrency} / ${totalRequests}`,
    `- **验收结论**：${passed ? "PASS（通过）" : "WARN（超出参考门禁，请排查）"}`,
    "",
    "| 指标 | 实测结果 |",
    "| :--- | ---: |",
    `| 完成请求数 | ${completed} |`,
    `| 失败数 / 错误率 | ${errors} (${errorRate}%) |`,
    `| 吞吐量 (RPS) | ${rps} req/s |`,
    `| P50 延迟 | ${p50} ms |`,
    `| P95 延迟 | ${p95} ms |`,
    `| P99 延迟 | ${p99} ms |`,
    `| 最大延迟 | ${max} ms |`,
    "",
  ].join("\n");
  await writeFile(outPath, md, "utf8");
  console.log(`Report:    ${outPath}`);

  if (!passed) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("verify-load.ts")) {
  runLoadTest().catch((error: unknown) => {
    console.error(
      "Load test failed:",
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  });
}
