import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export function AdminBackLink({
  href,
  label,
  className = "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold whitespace-nowrap text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800",
}: {
  href: string;
  label: string;
  className?: string;
}) {
  return (
    <Link href={href} className={className} replace>
      <ArrowLeft aria-hidden className="size-3.5" />
      {label}
    </Link>
  );
}
