import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FieldRequirement } from "@/components/ui/field-requirement";

Object.assign(globalThis, { React });

test("必填标记对视觉用户显示星号，对辅助技术提供明确说明", () => {
  const html = renderToStaticMarkup(React.createElement(FieldRequirement));
  assert.match(html, /<span[^>]+aria-hidden="true"[^>]*>\*<\/span>/);
  assert.match(html, /<span class="sr-only">（必填）<\/span>/);
});

test("选填标记使用文字并且没有星号", () => {
  const html = renderToStaticMarkup(
    React.createElement(FieldRequirement, { optional: true }),
  );
  assert.match(html, /（选填）/);
  assert.doesNotMatch(html, /\*/);
});
