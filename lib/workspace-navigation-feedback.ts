export const workspaceNavigationEvent = "workspace:navigate";
export const workspaceFeedbackDelayMs = 180;

export function getWorkspaceNavigationKind(current: URL, next: URL) {
  if (next.origin !== current.origin || next.pathname.startsWith("/api/")) {
    return null;
  }
  if (next.pathname !== current.pathname) return "page";
  return next.search === current.search ? null : "refresh";
}

export function navigateWorkspace(href: string) {
  window.dispatchEvent(
    new CustomEvent(workspaceNavigationEvent, { detail: href }),
  );
  window.location.assign(href);
}
