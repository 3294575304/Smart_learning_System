"use client";

import { useRouter } from "next/navigation";
import type { HTMLAttributes, MouseEvent, ReactNode } from "react";

const INTERACTIVE_SELECTOR =
  'a, button, input, select, textarea, label, summary, [role="button"], [role="menuitem"], [data-no-card-nav]';

type ClickableCardProps = {
  href: string;
  as?: "article" | "li" | "div";
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "onClick">;

export function ClickableCard({
  href,
  as = "article",
  className,
  children,
  ...rest
}: ClickableCardProps) {
  const router = useRouter();

  function handleClick(event: MouseEvent<HTMLElement>) {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;
    const selection = window.getSelection?.()?.toString().trim();
    if (selection) return;
    if (event.metaKey || event.ctrlKey) {
      window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    router.push(href);
  }

  const Tag = as;
  return (
    <Tag
      {...rest}
      onClick={handleClick}
      className={className ? `${className} cursor-pointer` : "cursor-pointer"}
    >
      {children}
    </Tag>
  );
}
