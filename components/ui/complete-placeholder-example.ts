import type { KeyboardEvent } from "react";

type TextEntryElement = HTMLInputElement | HTMLTextAreaElement;

export function completePlaceholderExampleOnTab(
  event: KeyboardEvent<TextEntryElement>,
  fill: (value: string) => void,
  exampleOverride?: string,
) {
  const field = event.currentTarget;
  // Keep native focus traversal. Only explicitly opted-in fields may accept examples.
  if (
    event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.altKey ||
    event.metaKey || event.defaultPrevented || event.repeat ||
    event.nativeEvent?.isComposing || event.nativeEvent?.keyCode === 229 ||
    field.disabled || field.readOnly || field.value.trim() || field.validity?.badInput
  ) return;

  const match = field.placeholder.match(/^(?:例如|如)(?:\s*[:：，,]\s*|\s+)(.+)$/u);
  const example = (exampleOverride ?? match?.[1])?.replace(/（Tab 补全）$/u, "").trim();
  if (!example || (field.maxLength >= 0 && example.length > field.maxLength)) return;
  fill(example);
}
