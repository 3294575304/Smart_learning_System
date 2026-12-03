type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const fieldSelector =
  'input:not([type="hidden"]):not([type="button"]):not([type="submit"]), select, textarea';
const issues = new WeakMap<Field, HTMLSpanElement>();
let nextErrorId = 0;

export function isValidationField(element: unknown): element is Field {
  return (
    element instanceof HTMLElement &&
    element.matches(fieldSelector) &&
    !element.matches(":disabled") &&
    !element.hasAttribute("readonly")
  );
}

export function focusValidationField(element: HTMLElement) {
  const target =
    element.closest<HTMLElement>("[data-file-dropzone]") ?? element;
  const scrollTarget = element.classList.contains("sr-only")
    ? (target.closest("label") ?? target.parentElement ?? target)
    : target;
  if (target !== element && !target.hasAttribute("tabindex"))
    target.tabIndex = -1;
  target.focus({ preventScroll: true });
  scrollTarget.scrollIntoView({ block: "center", inline: "nearest" });
}

export function clearValidationError(field: Field) {
  const message = issues.get(field);
  if (!message) return;
  message.remove();
  issues.delete(field);
  field.removeAttribute("data-validation-invalid");
  field.removeAttribute("data-validation-group");
  const details = (field.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter((id) => id && id !== message.id);
  if (details.length) field.setAttribute("aria-describedby", details.join(" "));
  else field.removeAttribute("aria-describedby");
  if (
    message.dataset.setInvalid &&
    field.getAttribute("aria-invalid") === "true"
  )
    field.removeAttribute("aria-invalid");
}

function showValidationError(field: Field, text: string, group?: Element) {
  clearValidationError(field);
  const message = document.createElement("span");
  message.id = `required-field-error-${++nextErrorId}`;
  message.className = "field-validation-message";
  message.textContent = text;
  if (field.getAttribute("aria-invalid") !== "true") {
    field.setAttribute("aria-invalid", "true");
    message.dataset.setInvalid = "true";
  }
  field.setAttribute("data-validation-invalid", "");
  const describedBy = field.getAttribute("aria-describedby");
  field.setAttribute(
    "aria-describedby",
    [describedBy, message.id].filter(Boolean).join(" "),
  );
  const upload = field.closest("[data-file-dropzone]");
  if (group) {
    group.append(message);
    field.dataset.validationGroup = "";
  } else {
    const label = field.labels?.[0];
    let anchor = upload ?? field;
    // An externally labelled input may be inside an icon or password wrapper.
    // Keep its message on the line below the complete control.
    const container = label?.parentElement;
    if (
      label &&
      container &&
      !label.contains(field) &&
      container.contains(anchor)
    ) {
      while (anchor.parentElement && anchor.parentElement !== container)
        anchor = anchor.parentElement;
    }
    anchor.insertAdjacentElement("afterend", message);
  }
  issues.set(field, message);
}

function available(field: Field) {
  return (
    field.getClientRects().length > 0 || field.classList.contains("sr-only")
  );
}

function missingText(field: Field) {
  if (
    field instanceof HTMLSelectElement ||
    /^(file|checkbox|radio)$/.test(field.type)
  )
    return "请选择此项。";
  return "请填写此项。";
}

export function reportNativeValidation(field: Field) {
  showValidationError(
    field,
    field.validity.valueMissing ? missingText(field) : field.validationMessage,
  );
}

export function validateMarkedFields(
  scope: HTMLElement,
  ignoredNames: readonly string[] = [],
) {
  let first: Field | undefined;
  const visited = new Set<Field>();
  for (const marker of scope.querySelectorAll("[data-required-mark]")) {
    if (!marker.getClientRects().length) continue;
    const label = marker.closest<HTMLLabelElement>("label");
    const group =
      marker.closest("legend")?.parentElement ??
      marker.closest("[data-required-group]");
    const upload = marker.closest("[data-file-dropzone]");
    const candidates = label?.control
      ? [label.control]
      : Array.from((group ?? upload)?.querySelectorAll(fieldSelector) ?? []);
    const fields = candidates
      .filter(isValidationField)
      .filter(
        (field) => available(field) && !ignoredNames.includes(field.name),
      );
    const field = fields[0];
    if (!field || visited.has(field)) continue;
    visited.add(field);
    const fileDropzone = field.closest("[data-file-dropzone]");
    const empty =
      field instanceof HTMLInputElement && field.type === "file"
        ? fileDropzone
          ? !fileDropzone.hasAttribute("data-file-selected")
          : !field.files?.length
        : field instanceof HTMLInputElement &&
            (field.type === "checkbox" || field.type === "radio")
          ? !fields.some(
              (item) => item instanceof HTMLInputElement && item.checked,
            )
          : !field.value.trim();
    if (!empty) {
      clearValidationError(field);
      continue;
    }
    showValidationError(field, missingText(field), group ?? undefined);
    first ??= field;
  }
  if (first) focusValidationField(first);
  return !first;
}
