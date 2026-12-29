import React from "react";
import type { ProgrammingConfigRevisionInput } from "@/services/programming-questions/schemas";

const languageLabels = { PYTHON: "Python 3", C: "C", CPP: "C++" };

export function ProgrammingCandidatePreview({
  config,
}: {
  config: ProgrammingConfigRevisionInput;
}) {
  const { testCases, standardCode, limits, starterCode } = config;
  const cases = [...testCases].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <details className="@container col-span-full min-w-0 rounded-md border border-slate-200 text-xs text-slate-700">
      <summary className="cursor-pointer rounded-md bg-slate-50 px-3 py-2.5 font-semibold text-slate-800 hover:bg-slate-100">
        测试用例与参考答案
        <span className="ml-2 inline-block font-normal text-slate-600">
          {cases.length} 组 · {config.totalPoints} 分 · 限时 {limits.wallTimeMs}{" "}
          ms
        </span>
      </summary>
      <div className="grid divide-y divide-slate-200 border-t border-slate-200 @min-[38rem]:grid-cols-2 @min-[38rem]:divide-x @min-[38rem]:divide-y-0">
        <section className="min-w-0">
          <h4 className="px-3 py-2 font-semibold text-slate-900">测试用例</h4>
          <ol className="max-h-80 divide-y divide-slate-100 overflow-auto">
            {cases.map((item) => (
              <li
                key={item.sortOrder}
                className="space-y-2 px-3 py-2 first:pt-0"
              >
                <div className="flex items-center gap-2">
                  {item.visibility === "PUBLIC" ? (
                    <span className="shrink-0 rounded bg-sky-50 px-1.5 py-0.5 text-sky-800">
                      公开样例
                    </span>
                  ) : (
                    <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                      隐藏用例
                    </span>
                  )}
                  <span className="font-medium [overflow-wrap:anywhere]">
                    {item.name}
                  </span>
                  <span className="ml-auto shrink-0 text-slate-600">
                    {item.points} 分
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-2">
                  {[
                    ["标准输入", item.stdin],
                    ["期望输出", item.expectedOutput],
                  ].map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="mb-1 text-slate-600">{label}</dt>
                      <dd>
                        <pre className="max-h-32 overflow-auto rounded bg-slate-50 px-2 py-1.5 font-mono leading-5 text-slate-900">
                          {value || "（空）"}
                        </pre>
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ol>
        </section>
        <section className="min-w-0">
          <h4 className="flex flex-wrap items-center justify-between gap-1 px-3 py-2 font-semibold text-slate-900">
            参考答案（仅教师可见）
            <span className="font-normal text-slate-600">
              {languageLabels[config.language ?? "PYTHON"]}
            </span>
          </h4>
          <pre className="mx-3 mb-3 max-h-80 overflow-auto rounded bg-slate-900 p-3 font-mono leading-5 text-slate-50">
            <code>{standardCode?.trim() ? standardCode : "暂无参考答案"}</code>
          </pre>
        </section>
      </div>
      <details className="border-t border-slate-200 px-3 py-2">
        <summary className="cursor-pointer font-medium">
          初始代码与运行限制
        </summary>
        <pre className="mt-2 max-h-48 overflow-auto rounded bg-slate-50 p-2 font-mono leading-5">
          <code>{starterCode || "无初始代码"}</code>
        </pre>
        <p className="mt-2 leading-5 text-slate-600">
          CPU 时间 {limits.cpuTimeMs} ms · 内存 {limits.memoryBytes} 字节 · 输出{" "}
          {limits.outputBytes} 字节 · 进程数 {limits.processCount}
        </p>
      </details>
    </details>
  );
}
