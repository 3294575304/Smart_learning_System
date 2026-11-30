import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

interface PageIndexProps {
  page: number;
  totalPages: number;
  hrefForPage: (page: number) => string;
  ariaLabel: string;
  summary?: string;
  nativeNavigation?: boolean;
}

function visiblePageNumbers(page: number, totalPages: number): number[] {
  const currentPage = Math.min(Math.max(page, 1), totalPages);
  const pages = new Set([1, totalPages]);
  for (
    let candidate = Math.max(1, currentPage - 1);
    candidate <= Math.min(totalPages, currentPage + 1);
    candidate += 1
  ) {
    pages.add(candidate);
  }
  return [...pages].sort((left, right) => left - right);
}

const iconLinkClassName =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/70 hover:text-sky-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500";

export function PageIndex({
  page,
  totalPages,
  hrefForPage,
  ariaLabel,
  summary,
  nativeNavigation = false,
}: PageIndexProps) {
  if (totalPages <= 1) return null;

  const pages = visiblePageNumbers(page, totalPages);
  // GET-filtered pages can keep pagination usable independently of client routing.
  const PaginationLink = nativeNavigation ? "a" : Link;

  return (
    <nav
      aria-label={ariaLabel}
      className="flex flex-wrap items-center justify-center gap-1.5"
    >
      {summary ? (
        <span className="mr-2 text-sm text-slate-500">{summary}</span>
      ) : null}
      {page > 1 ? (
        <PaginationLink
          aria-label="上一页"
          className={iconLinkClassName}
          href={hrefForPage(page - 1)}
          title="上一页"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
        </PaginationLink>
      ) : null}
      {pages.map((pageNumber, index) => {
        const previousPage = pages[index - 1];
        const hasGap =
          previousPage !== undefined && pageNumber - previousPage > 1;

        return (
          <span className="contents" key={pageNumber}>
            {hasGap ? (
              <span
                aria-hidden="true"
                className="inline-flex size-9 items-center justify-center text-sm text-slate-400"
              >
                …
              </span>
            ) : null}
            <PaginationLink
              aria-current={pageNumber === page ? "page" : undefined}
              aria-label={`第 ${pageNumber} 页`}
              className={`inline-flex size-9 shrink-0 items-center justify-center rounded-lg border text-sm font-medium tabular-nums transition focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none ${
                pageNumber === page
                  ? "border-sky-700 bg-sky-700 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50/70 hover:text-sky-800"
              }`}
              href={hrefForPage(pageNumber)}
            >
              {pageNumber}
            </PaginationLink>
          </span>
        );
      })}
      {page < totalPages ? (
        <PaginationLink
          aria-label="下一页"
          className={iconLinkClassName}
          href={hrefForPage(page + 1)}
          title="下一页"
        >
          <ChevronRight aria-hidden="true" className="size-4" />
        </PaginationLink>
      ) : null}
    </nav>
  );
}
