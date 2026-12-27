import type { KeyboardEvent } from "react";

type TextEntryElement = HTMLInputElement | HTMLTextAreaElement;

/**
 * 从输入框 placeholder 中提取可按 Tab 键一键填充的示例文本。
 * 支持：
 * - 句首格式：「例如：...」「如：...」「如 ...」「例：...」
 * - 括号格式：「选填修改备注（如：卷面复核 / 平时表现调整）」
 * 自动去除尾部的「（Tab 补全）」「，Tab 补全」「…」提示，并在包含多选项「 / 」时取第一项。
 */
export function extractPlaceholderExample(
  placeholder: string,
  exampleOverride?: string,
): string | null {
  if (exampleOverride !== undefined) {
    const cleaned = exampleOverride.trim();
    return cleaned || null;
  }
  const stripped = placeholder
    .trim()
    .replace(/[（(]\s*Tab\s*补全\s*[）)]$/iu, "")
    .replace(/…$/u, "")
    .trim();

  const prefixMatch = stripped.match(
    /^(?:例如|如|例)(?:\s*[:：，,]\s*|\s+)(.+)$/u,
  );
  const parenMatch = prefixMatch
    ? null
    : stripped.match(/[（(](?:例如|如|例)(?:\s*[:：，,]\s*|\s+)([^）)]+)[）)]/u);

  const raw = (prefixMatch?.[1] ?? parenMatch?.[1] ?? "")
    .replace(/[，,]\s*Tab\s*补全$/iu, "")
    .replace(/[（(]\s*Tab\s*补全\s*[）)]$/iu, "")
    .trim();
  if (!raw) return null;

  // 如果示例用「 / 」列举了多个备选，填充第一个具体示例，避免把斜杠一并填入表单
  const firstChoice = raw.includes(" / ") ? raw.split(" / ")[0]!.trim() : raw;
  return firstChoice || null;
}

export function completePlaceholderExampleOnTab(
  event: KeyboardEvent<TextEntryElement>,
  fill: (value: string) => void,
  exampleOverride?: string,
) {
  const field = event.currentTarget;
  // Keep native focus traversal. Only explicitly opted-in fields may accept examples.
  if (
    event.key !== "Tab" ||
    event.shiftKey ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.defaultPrevented ||
    event.repeat ||
    event.nativeEvent?.isComposing ||
    event.nativeEvent?.keyCode === 229 ||
    field.disabled ||
    field.readOnly ||
    field.value.trim() ||
    field.validity?.badInput
  ) {
    return;
  }

  const example = extractPlaceholderExample(field.placeholder, exampleOverride);
  if (
    !example ||
    (field.maxLength >= 0 && example.length > field.maxLength)
  ) {
    return;
  }
  fill(example);
}
