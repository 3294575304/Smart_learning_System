import assert from "node:assert/strict";
import test from "node:test";

import { getWorkspaceNavigationKind } from "@/lib/workspace-navigation-feedback";

test("same-page filters and exam tab destinations use distinct feedback", () => {
  const current = new URL(
    "http://localhost:3000/teacher/exams/exam/classes/assignment/submissions",
  );
  assert.equal(
    getWorkspaceNavigationKind(
      current,
      new URL("?status=PENDING_REVIEW", current),
    ),
    "refresh",
  );
  assert.equal(
    getWorkspaceNavigationKind(
      current,
      new URL("results", current),
    ),
    "page",
  );
  assert.equal(
    getWorkspaceNavigationKind(current, new URL("#results", current)),
    null,
  );
  assert.equal(
    getWorkspaceNavigationKind(current, new URL("/api/download", current)),
    null,
  );
  assert.equal(
    getWorkspaceNavigationKind(
      current,
      new URL("https://example.com", current),
    ),
    null,
  );
});
