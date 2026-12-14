import { EventEmitter } from "node:events";

// Next bundles the submission and stream routes separately in the same server.
const runtime = globalThis as typeof globalThis & {
  teacherWorkspaceEvents?: EventEmitter;
};
const events = (runtime.teacherWorkspaceEvents ??= new EventEmitter());

export function notifyWorkspace(teacherId: string) {
  events.emit(teacherId);
}

export function workspaceStream(teacherId: string, signal: AbortSignal) {
  const encoder = new TextEncoder();
  let dispose: () => void;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const send = () => controller.enqueue(encoder.encode("data: refresh\n\n"));
      const heartbeat = () => controller.enqueue(encoder.encode(": ready\n\n"));
      const ping = setInterval(heartbeat, 25000);
      // EventSource reconnects and rechecks the teacher session.
      const expiry = setTimeout(close, 300000);
      function close() {
        dispose();
        controller.close();
      }
      dispose = () => {
        clearInterval(ping);
        clearTimeout(expiry);
        events.off(teacherId, send);
        signal.removeEventListener("abort", close);
      };
      if (signal.aborted) return close();
      events.on(teacherId, send);
      signal.addEventListener("abort", close, { once: true });
      heartbeat();
    },
    cancel() {
      dispose();
    },
  });
}
