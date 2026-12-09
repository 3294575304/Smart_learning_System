"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function TeacherRouteTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div key={pathname} className="sl-fade-slide min-w-0">
      {children}
    </div>
  );
}
