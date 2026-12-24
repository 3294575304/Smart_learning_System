import { useEffect, useState } from "react";

export function reportTickDelay(
  value: number,
  reported: number,
  succeeded: boolean,
) {
  if (succeeded) return value === 100 ? 300 : 16;
  const target = Math.min(98, Math.max(12, reported));
  if (value < target) return 45;
  // Leave room for the next worker milestone, even on long AI requests.
  const ceiling = target < 40 ? 39 : target < 90 ? 89 : 98;
  return value < ceiling
    ? Math.round(350 + 1800 * (value / ceiling) ** 3)
    : null;
}

export function useReportProgress(
  id: string | null,
  report?: { status: string; backgroundJob: { progress: number } | null },
) {
  const [state, setState] = useState({ id, value: 0, ready: false });
  const succeeded = report?.status === "SUCCEEDED";
  const failed = report?.status === "FAILED";
  const reported = report?.backgroundJob?.progress ?? 0;
  useEffect(() => {
    if (state.id !== id) {
      setState({ id, value: 0, ready: false });
      return;
    }
    if (!id || failed || state.ready) return;
    const delay = reportTickDelay(state.value, reported, succeeded);
    if (delay === null) return;
    const timer = window.setTimeout(() => {
      setState({
        id,
        value: Math.min(100, state.value + 1),
        ready: state.value === 100,
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [id, state, reported, succeeded, failed]);
  return state.id === id ? state : { value: 0, ready: false };
}
