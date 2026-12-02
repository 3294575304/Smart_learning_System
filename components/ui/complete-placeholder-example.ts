import type { KeyboardEvent } from "react";

type TextEntryElement = HTMLInputElement | HTMLTextAreaElement;

export function completePlaceholderExampleOnTab(
  event: KeyboardEvent<TextEntryElement>,
  fill: (value: string) => void,
  exampleOverride?: string,
) {
  const field = event.currentTarget;
  if (event.key !== "Tab" || event.shiftKey || field.value.trim()) return;

  const match = field.placeholder.match(/^例如(?:\s*[:：，,]\s*|\s+)(.+)$/u);
  const example = exampleOverride ?? match?.[1]?.trim();
  if (example) fill(example);
}
