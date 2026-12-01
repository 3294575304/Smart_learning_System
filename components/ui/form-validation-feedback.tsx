"use client";

import { useEffect } from "react";
import {
  clearValidationError,
  focusValidationField,
  isValidationField,
  reportNativeValidation,
  validateMarkedFields,
} from "@/lib/form-validation";

export function FormValidationFeedback() {
  useEffect(() => {
    let firstInvalid: HTMLElement | undefined;
    function invalid(event: Event) {
      if (!isValidationField(event.target)) return;
      event.preventDefault();
      reportNativeValidation(event.target);
      if (firstInvalid) return;
      firstInvalid = event.target;
      queueMicrotask(() => {
        const field = firstInvalid;
        firstInvalid = undefined;
        if (field?.isConnected) focusValidationField(field);
      });
    }
    function submit(event: SubmitEvent) {
      if (!(event.target instanceof HTMLFormElement)) return;
      if (!event.target.hasAttribute("data-validate-required")) return;
      if (!validateMarkedFields(event.target)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    function edit(event: Event) {
      if (!isValidationField(event.target)) return;
      clearValidationError(event.target);
      const group = event.target.closest("fieldset, [data-required-group]");
      if (event.target.type === "radio" || event.target.type === "checkbox") {
        for (const field of group?.querySelectorAll(
          "[data-validation-invalid]",
        ) ?? [])
          if (
            isValidationField(field) &&
            (field.hasAttribute("data-validation-group") ||
              (field.type === "radio" &&
                field.name &&
                field.name === event.target.name))
          )
            clearValidationError(field);
      }
    }
    document.addEventListener("invalid", invalid, true);
    document.addEventListener("submit", submit, true);
    document.addEventListener("input", edit);
    document.addEventListener("change", edit);
    return () => {
      document.removeEventListener("invalid", invalid, true);
      document.removeEventListener("submit", submit, true);
      document.removeEventListener("input", edit);
      document.removeEventListener("change", edit);
    };
  }, []);
  return null;
}
