"use client";

import { RouteError } from "@/components/feedback/route-error";

export default function TeacherExamsError({ reset }: { reset: () => void }) {
  return <RouteError reset={reset} />;
}
