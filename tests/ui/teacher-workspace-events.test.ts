import assert from "node:assert/strict";
import test from "node:test";

import {
  notifyWorkspace,
  setWorkspaceEventBus,
  workspaceStream,
  type WorkspaceEventBus,
} from "@/services/dashboard/workspace-events";

test("workspaceStream 推送心跳、接收刷新事件并在 abort 后干净退订", async () => {
  const listeners = new Map<string, Set<() => void>>();
  let subscribeCount = 0;
  let unsubscribeCount = 0;

  const customBus: WorkspaceEventBus = {
    publish(teacherId) {
      listeners.get(teacherId)?.forEach((fn) => fn());
    },
    subscribe(teacherId, listener) {
      subscribeCount += 1;
      const set = listeners.get(teacherId) ?? new Set();
      set.add(listener);
      listeners.set(teacherId, set);
      return () => {
        unsubscribeCount += 1;
        set.delete(listener);
      };
    },
  };

  setWorkspaceEventBus(customBus);

  const controller = new AbortController();
  const stream = workspaceStream("teacher-test-1", controller.signal);
  const reader = stream.getReader();
  const decoder = new TextDecoder();

  const first = await reader.read();
  assert.equal(first.done, false);
  assert.equal(decoder.decode(first.value), ": ready\n\n");

  notifyWorkspace("teacher-test-1");
  const second = await reader.read();
  assert.equal(second.done, false);
  assert.equal(decoder.decode(second.value), "data: refresh\n\n");

  controller.abort();
  const end = await reader.read();
  assert.equal(end.done, true);
  assert.equal(subscribeCount, 1);
  assert.equal(unsubscribeCount, 1);
});
