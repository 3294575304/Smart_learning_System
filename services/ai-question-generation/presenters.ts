export type AiStatusTone =
  "neutral" | "info" | "success" | "warning" | "danger";

export interface AiStatusPresentation {
  label: string;
  tone: AiStatusTone;
}

const BATCH_STATUS_MAP: Record<string, AiStatusPresentation> = {
  PENDING: { label: "排队中", tone: "info" },
  RUNNING: { label: "生成中", tone: "info" },
  READY: { label: "待审核", tone: "success" },
  PARTIAL: { label: "部分成功", tone: "warning" },
  COMPLETED: { label: "已全部处理", tone: "success" },
  FAILED: { label: "生成失败", tone: "danger" },
  CANCELLED: { label: "已取消", tone: "neutral" },
};

const CANDIDATE_STATUS_MAP: Record<string, AiStatusPresentation> = {
  REVIEW: { label: "待审核", tone: "warning" },
  CONFIRMED: { label: "已入库", tone: "success" },
  DISCARDED: { label: "已丢弃", tone: "neutral" },
  FAILED: { label: "生成失败", tone: "danger" },
};

export function presentAiBatchStatus(status: string): AiStatusPresentation {
  return BATCH_STATUS_MAP[status] ?? { label: status, tone: "neutral" };
}

export function presentAiCandidateStatus(status: string): AiStatusPresentation {
  return CANDIDATE_STATUS_MAP[status] ?? { label: status, tone: "neutral" };
}

export function isAiBatchTerminalStatus(
  status: string | null | undefined,
): boolean {
  if (!status) return false;
  return status !== "PENDING" && status !== "RUNNING";
}

const FAILURE_REASON_MAP: Record<string, string> = {
  AI_PROVIDER_TIMEOUT: "模型响应超时，请稍后重试或减少单次出题数量。",
  AI_PROVIDER_RATE_LIMITED: "模型调用频率受限，请稍等片刻后重试。",
  AI_PROVIDER_UNAVAILABLE: "AI 服务暂时不可用，请稍后重试。",
  AI_SCHEMA_INVALID:
    "模型返回格式不符合题目规范，可点击「重试失败题」重新生成。",
  SOURCE_FILE_UNREADABLE:
    "上传的教学文件无法提取文本内容，请确认不是纯图片扫描件。",
  SOURCE_QUESTION_MISSING: "原题已不存在或已被移除，请重新选择原题。",
  NO_ACTIVE_CONCEPTS:
    "所选课程尚无已发布的知识图谱，请先发布知识图谱或切换出题模式。",
};

export function formatAiFailureReason(code: string | null | undefined): string {
  if (!code) return "";
  return FAILURE_REASON_MAP[code] ?? code;
}
