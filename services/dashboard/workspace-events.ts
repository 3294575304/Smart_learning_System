import { EventEmitter } from "node:events";

import { invalidateTeacherDashboardCache } from "@/services/dashboard/teacher-dashboard-cache";

export interface WorkspaceEventBus {
  publish(teacherId: string): void;
  subscribe(teacherId: string, listener: () => void): () => void;
}

// Next bundles the submission and stream routes separately in the same server.
const runtime = globalThis as typeof globalThis & {
  teacherWorkspaceEvents?: EventEmitter;
  teacherWorkspaceEventBus?: WorkspaceEventBus;
};

function createInMemoryEventBus(): WorkspaceEventBus {
  const emitter = (runtime.teacherWorkspaceEvents ??= new EventEmitter());
  emitter.setMaxListeners(0);
  return {
    publish(teacherId) {
      emitter.emit(teacherId);
    },
    subscribe(teacherId, listener) {
      emitter.on(teacherId, listener);
      return () => {
        emitter.off(teacherId, listener);
      };
    },
  };
}

function getWorkspaceEventBus(): WorkspaceEventBus {
  return (runtime.teacherWorkspaceEventBus ??= createInMemoryEventBus());
}

/**
 * Allows multi-instance deployments to plug in a shared Pub/Sub adapter
 * (e.g. Redis) without changing callers or SSE route handlers.
 */
export function setWorkspaceEventBus(bus: WorkspaceEventBus) {
  runtime.teacherWorkspaceEventBus = bus;
}

export function notifyWorkspace(teacherId: string) {
  invalidateTeacherDashboardCache(teacherId);
  getWorkspaceEventBus().publish(teacherId);
}

export function workspaceStream(teacherId: string, signal: AbortSignal) {
  const encoder = new TextEncoder();
  const bus = getWorkspaceEventBus();
  let dispose: () => void = () => {};
  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const safeEnqueue = (chunk: Uint8Array) => {
        if (closed) return;
        try {
          controller.enqueue(chunk);
        } catch {
          close();
        }
      };
      const send = () => safeEnqueue(encoder.encode("data: refresh\n\n"));
      const heartbeat = () => safeEnqueue(encoder.encode(": ready\n\n"));
      const ping = setInterval(heartbeat, 25000);
      // EventSource reconnects and rechecks the teacher session.
      const expiry = setTimeout(close, 300000);
      let unsubscribe: () => void = () => {};
      function close() {
        if (closed) return;
        closed = true;
        dispose();
        try {
          controller.close();
        } catch {
          /* Stream may already be closed by consumer abort. */
        }
      }
      dispose = () => {
        clearInterval(ping);
        clearTimeout(expiry);
        unsubscribe();
        unsubscribe = () => {};
        signal.removeEventListener("abort", close);
      };
      if (signal.aborted) return close();
      unsubscribe = bus.subscribe(teacherId, send);
      signal.addEventListener("abort", close, { once: true });
      heartbeat();
    },
    cancel() {
      dispose();
    },
  });
}
