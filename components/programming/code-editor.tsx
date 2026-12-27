"use client";

import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { cpp } from "@codemirror/lang-cpp";
import { python } from "@codemirror/lang-python";
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { FileCode2 } from "lucide-react";
import { tags } from "@lezer/highlight";
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

/**
 * Python 代码编辑器。
 *
 * 深色主题参考 VS Code 工作台，提供行号、Python 语法高亮、括号匹配、
 * 当前行高亮和 Tab 缩进。
 *
 * `toolbar` 是右槽位，用来把「运行样例」这类主操作并进编辑器顶栏，
 * 避免按钮和它作用的代码块在视觉上分离。
 */
const TOKEN_COLORS = HighlightStyle.define([
  { tag: tags.keyword, color: "#c586c0" },
  { tag: [tags.string, tags.character], color: "#ce9178" },
  { tag: [tags.number, tags.bool, tags.null], color: "#d16969" },
  { tag: tags.comment, color: "#8299b2", fontStyle: "italic" },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: "#dcdcaa",
  },
  { tag: [tags.typeName, tags.className], color: "#4ec9b0" },
  { tag: tags.operator, color: "#d4d4d4" },
  { tag: tags.meta, color: "#c586c0" },
]);

const LIGHT_TOKEN_COLORS = HighlightStyle.define([
  { tag: tags.keyword, color: "#7c3aed", fontWeight: "600" },
  { tag: [tags.string, tags.character], color: "#15803d" },
  { tag: [tags.number, tags.bool, tags.null], color: "#c2410c" },
  { tag: tags.comment, color: "#64748b", fontStyle: "italic" },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: "#0369a1",
  },
  { tag: [tags.typeName, tags.className], color: "#0f766e" },
  { tag: tags.operator, color: "#475569" },
  { tag: tags.meta, color: "#a16207" },
]);

const EDITOR_THEME = EditorView.theme(
  {
    "&": {
      backgroundColor: "#1e1e1e",
      backgroundImage:
        "linear-gradient(to right, #252525 0, #252525 3em, #383838 3em, #383838 calc(3em + 1px), #1e1e1e calc(3em + 1px))",
      color: "#d4d4d4",
      fontSize: "14px",
    },
    ".cm-scroller": {
      fontFamily: "Consolas, 'Courier New', monospace",
      lineHeight: "1.75",
      overflow: "auto",
      minHeight: "288px",
      maxHeight: "560px",
      scrollbarColor: "#4b5563 #1e1e1e",
    },
    ".cm-content": {
      padding: "14px 0",
      minHeight: "288px",
      caretColor: "#aeafad",
    },
    ".cm-line": { padding: "0 14px" },
    ".cm-gutters": {
      backgroundColor: "transparent",
      color: "#858585",
      borderRight: "0",
      height: "100%",
      minHeight: "288px",
      // 保留 CodeMirror 按文档高度设置的 min-height，避免长代码滚动时截断行号栏。
      alignSelf: "stretch",
      userSelect: "none",
    },
    ".cm-lineNumbers": {
      minWidth: "3em",
      fontVariantNumeric: "tabular-nums",
    },
    ".cm-lineNumbers .cm-gutterElement": {
      padding: "0 10px 0 8px",
      textAlign: "right",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "#303030",
      color: "#c6c6c6",
    },
    ".cm-activeLine": { backgroundColor: "#292929" },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
      backgroundColor: "#454545 !important",
    },
    "&.cm-focused": {
      outline: "1px solid rgba(111, 190, 151, 0.45)",
      outlineOffset: "-1px",
    },
  },
  { dark: true },
);

const LIGHT_EDITOR_THEME = EditorView.theme(
  {
    "&": {
      backgroundColor: "#f8fafc",
      color: "#0f172a",
      fontSize: "14px",
    },
    ".cm-scroller": {
      fontFamily: "Consolas, 'Courier New', monospace",
      lineHeight: "1.75",
      overflow: "auto",
      minHeight: "288px",
      maxHeight: "560px",
    },
    ".cm-content": {
      padding: "14px 0",
      minHeight: "288px",
      caretColor: "transparent",
    },
    ".cm-line": { padding: "0 14px" },
    ".cm-gutters": {
      backgroundColor: "#f1f5f9",
      color: "#64748b",
      borderRight: "1px solid #e2e8f0",
      alignSelf: "stretch",
      userSelect: "none",
    },
    ".cm-lineNumbers": {
      minWidth: "3em",
      fontVariantNumeric: "tabular-nums",
    },
    ".cm-lineNumbers .cm-gutterElement": {
      padding: "0 10px 0 8px",
      textAlign: "right",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "#e0f2fe",
      color: "#0369a1",
    },
    ".cm-activeLine": { backgroundColor: "rgba(14, 165, 233, 0.06)" },
    "&.cm-focused": { outline: "2px solid #38bdf8", outlineOffset: "-2px" },
  },
  { dark: false },
);

const FILL_EDITOR_THEME = EditorView.theme({
  "&": { height: "100%", minHeight: "0" },
  ".cm-scroller": {
    alignItems: "stretch !important",
    flex: "1 1 0%",
    height: "100%",
    maxHeight: "none",
    minHeight: "0",
  },
  ".cm-content": { minHeight: "100%" },
  ".cm-gutters": {
    alignSelf: "stretch !important",
    height: "100%",
    minHeight: "100%",
  },
});

export function PythonCodeEditor({
  language = "PYTHON",
  value,
  onChange,
  disabled = false,
  toolbar,
  label = "程序代码",
  onRun,
  progress,
  variant = "dark",
  showToolbar = true,
  muteWhenDisabled = true,
  fillHeight = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  toolbar?: ReactNode;
  language?: string;
  label?: string;
  /** Ctrl/Cmd + Enter 触发，写代码时比挪鼠标点按钮快得多。 */
  onRun?: () => void;
  /** 0-100；有值时在顶栏下方显示一条进度线。 */
  progress?: number | null;
  variant?: "dark" | "light";
  showToolbar?: boolean;
  muteWhenDisabled?: boolean;
  /** Fill a fixed-height two-column question panel. */
  fillHeight?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const callback = useRef(onChange);
  callback.current = onChange;
  const runRef = useRef(onRun);
  runRef.current = onRun;
  const initial = useRef({ value, disabled, label, variant, fillHeight });
  const compartments = useRef({
    editable: new Compartment(),
    label: new Compartment(),
  });

  useEffect(() => {
    const hostElement = host.current;
    if (!hostElement) return;
    const config = compartments.current;
    const editor = new EditorView({
      parent: hostElement,
      state: EditorState.create({
        doc: initial.current.value,
        extensions: [
          lineNumbers(),
          history(),
          keymap.of([
            {
              key: "Mod-Enter",
              run: () => {
                runRef.current?.();
                return true;
              },
            },
            ...defaultKeymap,
            ...historyKeymap,
            indentWithTab,
          ]),
          bracketMatching(),
          indentOnInput(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          syntaxHighlighting(
            initial.current.variant === "light"
              ? LIGHT_TOKEN_COLORS
              : TOKEN_COLORS,
          ),
          EditorState.tabSize.of(4),
          indentUnit.of("    "),
          language === "PYTHON" ? python() : cpp(),
          config.editable.of([
            EditorState.readOnly.of(initial.current.disabled),
            EditorView.editable.of(!initial.current.disabled),
          ]),
          config.label.of(
            EditorView.contentAttributes.of({
              "aria-label": initial.current.label,
              spellcheck: "false",
              autocapitalize: "off",
              autocorrect: "off",
            }),
          ),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              callback.current(update.state.doc.toString());
            }
          }),
          initial.current.variant === "light"
            ? LIGHT_EDITOR_THEME
            : EDITOR_THEME,
          initial.current.fillHeight ? FILL_EDITOR_THEME : [],
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [language]);

  useEffect(() => {
    const editor = view.current;
    if (editor && editor.state.doc.toString() !== value)
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: value },
      });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.editable.reconfigure([
        EditorState.readOnly.of(disabled),
        EditorView.editable.of(!disabled),
      ]),
    });
  }, [disabled]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.label.reconfigure(
        EditorView.contentAttributes.of({
          "aria-label": label,
          spellcheck: "false",
          autocapitalize: "off",
          autocorrect: "off",
        }),
      ),
    });
  }, [label]);

  return (
    <div
      className={`min-w-0 overflow-hidden rounded-lg border bg-[#1e1e1e] shadow-[0_8px_24px_rgba(0,0,0,0.14)] ${variant === "light" ? "border-slate-200 bg-white shadow-none" : "border-[#373737]"} ${fillHeight ? "flex min-h-0 flex-1 flex-col" : ""}`}
    >
      {showToolbar ? (
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 bg-[#272727] px-3">
          <div className="flex items-center gap-2 font-mono text-xs text-slate-300">
            <FileCode2 aria-hidden="true" className="size-4 text-[#8ec7aa]" />
            <span>
              {language === "C"
                ? "C17"
                : language === "CPP"
                  ? "C++17"
                  : "Python 3"}
            </span>
          </div>
          {!disabled && <span className="text-xs text-slate-300">Tab 缩进 · Shift + Tab 反缩进 · Esc 后按 Tab 离开</span>}
          {toolbar ? (
            <div className="flex flex-wrap items-center gap-2 py-1">
              {toolbar}
            </div>
          ) : null}
        </div>
      ) : null}
      {typeof progress === "number" ? (
        <div className="h-0.5 w-full bg-[#3b3b3b]" role="presentation">
          <div
            className="h-full bg-[#62b08f] transition-[width] duration-300"
            style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
          />
        </div>
      ) : null}
      <div
        className={`relative min-w-0 ${fillHeight ? "min-h-0 flex-1" : ""} ${disabled && muteWhenDisabled ? "opacity-70" : ""}`}
        ref={host}
      />
      {variant === "dark" && showToolbar ? (
        <div
          aria-label="编辑器状态"
          className="flex min-h-6 shrink-0 items-center justify-between gap-3 bg-[#333] px-3 font-mono text-[10px] text-slate-200"
          role="status"
        >
          <span className="flex items-center gap-1.5">
            <FileCode2 aria-hidden="true" className="size-3" />
            {language === "C"
              ? "C17"
              : language === "CPP"
                ? "C++17"
                : "Python 3"}
          </span>
          <span className="flex items-center gap-3 text-slate-300">
            <span>UTF-8</span>
            <span>LF</span>
            <span>Spaces: 4</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}
