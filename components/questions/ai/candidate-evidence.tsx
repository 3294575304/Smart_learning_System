import React from "react";
import type { Candidate } from "./candidate-review";

function formatSourceLocator(locator: string): string {
  const cleaned = locator
    .replace(
      /chapters\.CH-(\d+)\.knowledgePoints\.KP-([\d-]+)/gi,
      "· 第 $1 章 · 知识点 $2",
    )
    .replace(/chapters\.CH-(\d+)/gi, "· 第 $1 章")
    .replace(/knowledgePoints\.KP-([\d-]+)/gi, "· 知识点 $1")
    .replace(/objectives\.OBJ-([\d-]+)/gi, "· 课程目标 $1")
    .replace(/sections\.(\S+)/gi, "· 小节 $1")
    .replace(/\s*·\s*·\s*/g, " · ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "课程教学资料";
}

export function CandidateEvidence({
  candidate,
}: {
  candidate: Pick<Candidate, "sourceRefs" | "qualityFlags">;
}) {
  const warnings = candidate.qualityFlags.filter(
    (flag) => flag !== "PROGRAMMING_VERIFIED",
  );
  const sandboxVerified = candidate.qualityFlags.includes(
    "PROGRAMMING_VERIFIED",
  );
  const needsReview = !candidate.sourceRefs.length || warnings.length > 0;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {needsReview ? (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-800">
            需重点复核
          </span>
        ) : (
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
            {sandboxVerified ? "引用完整 · 沙箱已验" : "引用完整 · 无风险提醒"}
          </span>
        )}
        <p
          className={
            needsReview
              ? "text-xs font-medium text-amber-800"
              : "text-xs text-slate-600"
          }
        >
          {!candidate.sourceRefs.length
            ? "未附引用，请人工核对"
            : warnings.length
              ? `已附 ${candidate.sourceRefs.length} 处引用 · 有 ${warnings.length} 条核验提醒`
              : `已附 ${candidate.sourceRefs.length} 处课程参考依据，请核对引用与答案是否一致`}
        </p>
      </div>
      <details className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm leading-6">
        <summary className="cursor-pointer font-medium text-slate-700">
          出题依据 · {candidate.sourceRefs.length} 处参考
        </summary>
        <div className="mt-2 space-y-2 text-slate-600">
          {candidate.sourceRefs.length > 0 ? (
            <ul className="space-y-1.5">
              {candidate.sourceRefs.map((item) => {
                const trimmed = item.text.trim();
                const looksLikeJson =
                  (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
                  (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
                  trimmed.includes('"objectives":') ||
                  trimmed.includes('"chapters":');
                const readableText = looksLikeJson
                  ? "结构化课程资料，请按来源位置核对原文。"
                  : trimmed.length > 140
                    ? `${trimmed.slice(0, 140)}…`
                    : trimmed;
                return (
                  <li
                    key={item.id}
                    className="rounded border border-slate-200/80 bg-white px-2.5 py-1.5"
                  >
                    <div className="font-medium text-slate-800">
                      参考来源：{formatSourceLocator(item.locator)}
                    </div>
                    <p className="mt-0.5 leading-5 text-slate-600">
                      {readableText}
                    </p>
                    {!looksLikeJson && trimmed.length > 140 && (
                      <details>
                        <summary className="cursor-pointer text-sky-800">
                          查看完整引用
                        </summary>
                        <blockquote className="max-h-48 overflow-y-auto overscroll-contain break-words whitespace-pre-wrap">
                          {trimmed}
                        </blockquote>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-slate-500">
              本题没有可追溯的引用片段。请对照课程资料核实题干、答案与解析。
            </p>
          )}
          {candidate.qualityFlags.length > 0 ? (
            <div className="space-y-1 rounded border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-amber-800">
              <div className="font-medium">核验提醒：</div>
              {candidate.qualityFlags.map((flag) => {
                const friendlyFlags: Record<string, string> = {
                  PROGRAMMING_VERIFIED: "参考代码与测试用例已通过沙箱运行验证",
                  UNVERIFIED_REFERENCE: "建议老师复核一下参考答案与解析细节",
                  SIMILAR_TO_EXISTING:
                    "与题库已有题目略微相似，入库前可酌情微调题干",
                  OBJECTIVE_INFERRED:
                    "课程目标由 AI 根据知识点自动推断，可按需调整",
                };
                return <p key={flag}>• {friendlyFlags[flag] ?? flag}</p>;
              })}
            </div>
          ) : (
            <p className="text-slate-600">
              暂无自动核验提示，请自行核对答案和解析。
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
