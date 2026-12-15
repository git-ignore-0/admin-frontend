import { onTestFinished, vi } from "vitest";
import { DASHBOARD_CHANGED_EVENT } from "@/lib/admin-dashboard-cache";

export function observeDashboardChanges() {
  const changed = vi.fn();
  document.body.dataset.adminSession ??= "test";
  window.addEventListener(DASHBOARD_CHANGED_EVENT, changed);
  onTestFinished(() => {
    window.removeEventListener(DASHBOARD_CHANGED_EVENT, changed);
    delete document.body.dataset.adminSession;
    delete document.documentElement.dataset.adminPageSession;
  });
  return changed;
}
