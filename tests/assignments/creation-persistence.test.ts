import assert from "node:assert/strict";
import test from "node:test";
import {
  examMemoryKey,
  readCreationDraft,
  writeCreationDraft,
  removeCreationDraft,
} from "../../lib/creation-draft";

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    clear: () => values.clear(),
  };
}

test("creation history survives tab close and respects teacher and entry", (t) => {
  const sessionStorage = storage();
  const localStorage = storage();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { sessionStorage, localStorage },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const key = examMemoryKey("teacher", "courseId=c");
  writeCreationDraft(key, "exam");
  sessionStorage.clear();
  assert.equal(readCreationDraft(key), "exam");
  assert.equal(readCreationDraft(examMemoryKey("other", "courseId=c")), null);
  assert.equal(readCreationDraft(examMemoryKey("teacher", "courseId=d")), null);
  const assignment = "assignment:create:v1:teacher";
  sessionStorage.setItem(assignment, "legacy");
  assert.equal(readCreationDraft(assignment, true), "legacy");
  assert.equal(sessionStorage.getItem(assignment), null);
  assert.equal(localStorage.getItem(assignment), "legacy");
  sessionStorage.setItem(assignment, "older");
  assert.equal(readCreationDraft(assignment, true), "legacy");
  removeCreationDraft(assignment);
  assert.equal(readCreationDraft(assignment, true), null);
  assert.equal(readCreationDraft(key), "exam");
});
