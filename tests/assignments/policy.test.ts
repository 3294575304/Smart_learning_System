import assert from "node:assert/strict";
import test from "node:test";
import {
  AssignmentStatus,
  ClassroomStatus,
  CourseStatus,
  MembershipStatus,
} from "@prisma/client";

import { ResourceNotFoundError } from "../../services/auth/policy";
import { AssignmentOperationError } from "../../services/assignments/errors";
import {
  assertActiveMembership,
  assertAssignmentAcceptsWork,
  assertCanStartAttempt,
  assertTeacherOwnsClassroom,
  assertAssignmentIsVisible,
} from "../../services/assignments/policy";

test("已关闭及归档作业可读，继续拒绝写入、草稿和预约未开放内容", () => {
  const now = new Date();
  for (const status of [AssignmentStatus.CLOSED, AssignmentStatus.ARCHIVED]) {
    const assignment = {
      status,
      publishedAt: new Date(now.getTime() - 1000),
      dueAt: new Date(now.getTime() + 10000),
    };
    assert.doesNotThrow(() => assertAssignmentIsVisible(assignment, now, true));
    assert.throws(
      () => assertAssignmentAcceptsWork(assignment, now),
      ResourceNotFoundError,
    );
  }
  assert.throws(
    () =>
      assertAssignmentIsVisible(
        { status: AssignmentStatus.DRAFT, publishedAt: now },
        now,
        true,
      ),
    ResourceNotFoundError,
  );
  assert.throws(
    () =>
      assertAssignmentIsVisible(
        {
          status: AssignmentStatus.CLOSED,
          publishedAt: new Date(now.getTime() + 1000),
        },
        now,
        true,
      ),
    ResourceNotFoundError,
  );
});

test("teacher may only publish to an owned active classroom", () => {
  assert.doesNotThrow(() =>
    assertTeacherOwnsClassroom("teacher-1", {
      teacherId: "teacher-1",
      status: ClassroomStatus.ACTIVE,
      course: { status: CourseStatus.ACTIVE },
    }),
  );
  assert.throws(
    () =>
      assertTeacherOwnsClassroom("teacher-1", {
        teacherId: "teacher-2",
        status: ClassroomStatus.ACTIVE,
      }),
    ResourceNotFoundError,
  );
  assert.throws(
    () =>
      assertTeacherOwnsClassroom("teacher-1", {
        teacherId: "teacher-1",
        status: ClassroomStatus.ACTIVE,
        course: { status: CourseStatus.ARCHIVED },
      }),
    AssignmentOperationError,
  );
  const now = new Date();
  assert.throws(
    () =>
      assertAssignmentAcceptsWork(
        {
          status: AssignmentStatus.PUBLISHED,
          publishedAt: new Date(now.getTime() - 1000),
          dueAt: new Date(now.getTime() + 10000),
          classroom: {
            status: ClassroomStatus.ACTIVE,
            course: { status: CourseStatus.ARCHIVED },
          },
        },
        now,
      ),
    AssignmentOperationError,
  );
});

test("inactive membership is hidden as a missing assignment", () => {
  assert.throws(
    () => assertActiveMembership({ status: MembershipStatus.LEFT }),
    ResourceNotFoundError,
  );
});

test("work is rejected before publish and at the deadline", () => {
  const now = new Date("2026-07-15T10:00:00.000Z");
  assert.throws(
    () =>
      assertAssignmentAcceptsWork(
        {
          status: AssignmentStatus.PUBLISHED,
          publishedAt: new Date("2026-07-15T11:00:00.000Z"),
          dueAt: new Date("2026-07-15T12:00:00.000Z"),
        },
        now,
      ),
    ResourceNotFoundError,
  );
  assert.throws(
    () =>
      assertAssignmentAcceptsWork(
        {
          status: AssignmentStatus.PUBLISHED,
          publishedAt: new Date("2026-07-15T09:00:00.000Z"),
          dueAt: now,
        },
        now,
      ),
    AssignmentOperationError,
  );
});

test("second attempt requires the assignment resubmission switch", () => {
  assert.throws(
    () => assertCanStartAttempt(false, 1),
    AssignmentOperationError,
  );
  assert.doesNotThrow(() => assertCanStartAttempt(true, 1));
});

test("结课与管理员关闭都阻止作答，授课中允许正常提交", () => {
  const now = new Date();
  const assignment = {
    status: AssignmentStatus.PUBLISHED,
    publishedAt: new Date(now.getTime() - 1000),
    dueAt: new Date(now.getTime() + 10000),
  };
  assert.doesNotThrow(() =>
    assertAssignmentAcceptsWork(
      { ...assignment, classroom: { status: ClassroomStatus.ACTIVE } },
      now,
    ),
  );
  for (const status of [
    ClassroomStatus.COMPLETED,
    ClassroomStatus.CLOSED,
    ClassroomStatus.ARCHIVED,
  ]) {
    assert.throws(
      () =>
        assertAssignmentAcceptsWork(
          { ...assignment, classroom: { status } },
          now,
        ),
      /班级已结课或已关闭/,
    );
    assert.throws(() =>
      assertTeacherOwnsClassroom("teacher-1", {
        teacherId: "teacher-1",
        status,
      }),
    );
  }
});
