const CHAPTER_DIGITS = "零一二三四五六七八九";

export function formatChineseChapterNumber(number: number): string {
  if (!Number.isFinite(number) || number < 1) return String(number);
  const int = Math.floor(number);
  if (int < 10) return CHAPTER_DIGITS.charAt(int);
  if (int >= 100) return String(int);
  const tens = Math.floor(int / 10);
  const ones = int % 10;
  return `${tens === 1 ? "" : CHAPTER_DIGITS.charAt(tens)}十${ones ? CHAPTER_DIGITS.charAt(ones) : ""}`;
}

const EXISTING_CHAPTER_PREFIX = /^第\s*[\d零〇一二三四五六七八九十百千]+\s*章/u;

/**
 * 统一为章节名称补齐中文序数前缀（如「第一章 Python 概述」）。
 * 若原名已包含「第X章」前缀则原样返回，保证幂等，避免重复拼接。
 */
export function formatChapterTitle(
  name: string,
  zeroBasedIndex: number,
): string {
  const trimmed = name.trim();
  if (!trimmed) return `第${formatChineseChapterNumber(zeroBasedIndex + 1)}章`;
  if (EXISTING_CHAPTER_PREFIX.test(trimmed)) return trimmed;
  return `第${formatChineseChapterNumber(zeroBasedIndex + 1)}章 ${trimmed}`;
}
