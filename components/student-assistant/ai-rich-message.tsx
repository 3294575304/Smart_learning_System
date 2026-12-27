"use client";

import { Check, Copy } from "lucide-react";
import React, { useState } from "react";

type Block =
  | { type: "code"; lang: string; code: string }
  | { type: "text"; content: string };

function splitCodeBlocks(raw: string): Block[] {
  const blocks: Block[] = [];
  const regex = /```([a-zA-Z0-9_+#.-]*)\r?\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = regex.exec(raw);

  while (match !== null) {
    if (match.index > lastIndex) {
      const textChunk = raw.slice(lastIndex, match.index).trim();
      if (textChunk) blocks.push({ type: "text", content: textChunk });
    }
    blocks.push({
      type: "code",
      lang: match[1]?.trim() || "code",
      code: match[2].replace(/\r?\n$/, ""),
    });
    lastIndex = match.index + match[0].length;
    match = regex.exec(raw);
  }

  if (lastIndex < raw.length) {
    const tail = raw.slice(lastIndex).trim();
    if (tail) blocks.push({ type: "text", content: tail });
  }

  return blocks.length > 0 ? blocks : [{ type: "text", content: raw }];
}

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(text);
  let key = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${key++}`}
          className="mx-0.5 rounded-md border border-sky-200/80 bg-sky-50 px-1.5 py-0.5 font-mono text-[12px] font-semibold text-sky-800"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${key++}`} className="font-bold text-slate-900">
          {token.slice(2, -2)}
        </strong>,
      );
    }
    lastIndex = match.index + token.length;
    match = tokenRegex.exec(text);
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlockCard({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-800/80 px-3 py-1.5 text-[11px] text-slate-400">
        <span className="font-mono font-semibold uppercase tracking-wide">
          {lang}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 transition hover:border-sky-400/70 hover:bg-sky-500/15 hover:text-white"
        >
          {copied ? (
            <>
              <Check aria-hidden="true" className="size-3 text-emerald-400" />
              已复制
            </>
          ) : (
            <>
              <Copy aria-hidden="true" className="size-3" />
              复制代码
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto px-3.5 py-3 font-mono text-[12px] leading-relaxed text-slate-100">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function TextChunk({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let listItems: { ordered: boolean; items: string[] } | null = null;
  let key = 0;

  const flushList = () => {
    if (!listItems) return;
    if (listItems.ordered) {
      elements.push(
        <ol
          key={`ol-${key++}`}
          className="my-1.5 list-decimal space-y-1 pl-5 text-[13px] leading-6 text-slate-800"
        >
          {listItems.items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
    } else {
      elements.push(
        <ul
          key={`ul-${key++}`}
          className="my-1.5 list-disc space-y-1 pl-5 text-[13px] leading-6 text-slate-800"
        >
          {listItems.items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
    }
    listItems = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      flushList();
      elements.push(
        <p
          key={`h-${key++}`}
          className="mt-2 mb-1 text-[13.5px] font-bold text-slate-900 first:mt-0"
        >
          {renderInline(headingMatch[1])}
        </p>,
      );
      continue;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (!listItems || listItems.ordered) {
        flushList();
        listItems = { ordered: false, items: [] };
      }
      listItems.items.push(bulletMatch[1]);
      continue;
    }

    const numMatch = line.match(/^\d+[.)、]\s+(.+)$/);
    if (numMatch) {
      if (!listItems || !listItems.ordered) {
        flushList();
        listItems = { ordered: true, items: [] };
      }
      listItems.items.push(numMatch[1]);
      continue;
    }

    flushList();
    elements.push(
      <p key={`p-${key++}`} className="my-1 leading-6 first:mt-0 last:mb-0">
        {renderInline(line)}
      </p>,
    );
  }
  flushList();

  return <>{elements}</>;
}

export function AiRichMessage({ content }: { content: string }) {
  const blocks = splitCodeBlocks(content);
  return (
    <div className="min-w-0 space-y-1.5 break-words">
      {blocks.map((block, index) =>
        block.type === "code" ? (
          <CodeBlockCard key={index} lang={block.lang} code={block.code} />
        ) : (
          <TextChunk key={index} content={block.content} />
        ),
      )}
    </div>
  );
}
