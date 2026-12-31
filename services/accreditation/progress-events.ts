import "server-only";

// A wake-up carries no user details, scores or comments. Clients reload through the authorised GET.
const shared = globalThis as typeof globalThis & {
  accreditationUpdates?: Map<string, Set<() => void>>;
};
const updates = (shared.accreditationUpdates ??= new Map<
  string,
  Set<() => void>
>());
export function notifyProgress(id: string) {
  updates.get(id)?.forEach((wake) => wake());
}
export function progressFeed(
  ids: string[],
  revision: number,
  signal: AbortSignal,
) {
  const encoder = new TextEncoder();
  let dispose = () => {};
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) =>
        controller.enqueue(encoder.encode(text + "\n\n"));
      const wake = () => send("data: changed");
      for (const id of ids) {
        const group = updates.get(id) ?? new Set<() => void>();
        updates.set(id, group);
        group.add(wake);
      }
      let ended = false;
      const beat = setInterval(() => send(": heartbeat"), 12000);
      // Periodically reconnect to revalidate the session and grant.
      const timeout = setTimeout(() => finish(), 90000);
      const finish = () => {
        if (ended) return;
        dispose();
        controller.close();
      };
      dispose = () => {
        ended = true;
        clearTimeout(timeout);
        clearInterval(beat);
        signal.removeEventListener("abort", finish);
        for (const id of ids) {
          const group = updates.get(id);
          group?.delete(wake);
          if (!group?.size) updates.delete(id);
        }
      };
      signal.addEventListener("abort", finish, { once: true });
      if (signal.aborted) finish();
      else send("retry: 1500\ndata: " + revision);
    },
    cancel() {
      dispose();
    },
  });
}
