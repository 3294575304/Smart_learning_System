import type { ClassroomStatus } from "@prisma/client";
import React from "react";

import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { CLASSROOM_STATUS_LABELS } from "@/services/classrooms/presentation";

const STATUS_TONES: Record<ClassroomStatus, StatusTone> = {
  ACTIVE: "success",
  COMPLETED: "info",
  CLOSED: "warning",
  ARCHIVED: "neutral",
};

export function ClassroomStatusBadge({ status }: { status: ClassroomStatus }) {
  return (
    <StatusBadge tone={STATUS_TONES[status]}>
      {CLASSROOM_STATUS_LABELS[status]}
    </StatusBadge>
  );
}
