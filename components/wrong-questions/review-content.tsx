"use client";
import { useState, useMemo, type ReactNode } from "react";
import { pythonLanguage } from "@codemirror/lang-python";
import { highlightTree, classHighlighter } from "@lezer/highlight";

function Code({ text }: { text: string }) {
  const [notice, setNotice] = useState("");
  const tokens = useMemo(() => {
    const parts: ReactNode[] = [];
    let position = 0;
    highlightTree(
      pythonLanguage.parser.parse(text),
      classHighlighter,
      (start, end, classes) => {
        parts.push(
          text.slice(position, start),
          <span key={start} className={classes}>
            {text.slice(start, end)}
          </span>,
        );
        position = end;
      },
    );
    return [...parts, text.slice(position)];
  }, [text]);
  return (
    <div className="my-3 rounded-lg bg-slate-50 p-4">
      <div className="study-actions">
        <span role="status" className="text-xs">
          {notice}
        </span>
        <button
          className="study-btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setNotice("已复制");
            } catch {
              setNotice("请手动选择代码复制");
            }
          }}
        >
          复制代码
        </button>
      </div>
      <pre className="study-code overflow-x-auto text-sm leading-7">
        <code>{tokens}</code>
      </pre>
    </div>
  );
}
export function ReviewContent({ text }: { text: string }) {
  const parts = text.split(/```(?:python|py)?[ \t]*\r?\n?/i);
  return (
    <div className="mt-2 leading-7">
      {parts.map((part, index) => {
        if (index % 2) return <Code text={part} key={index} />;
        const offset = part.search(
          /^(?:[a-zA-Z_]\w*\s*=|def |for |import |print\()/m,
        );
        return (
          <div key={index}>
            <p className="break-words whitespace-pre-wrap">
              {offset < 0 ? part : part.slice(0, offset)}
            </p>
            {offset >= 0 && <Code text={part.slice(offset)} />}
          </div>
        );
      })}
    </div>
  );
}
