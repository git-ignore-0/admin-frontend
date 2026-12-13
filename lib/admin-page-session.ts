export function renderedSessionBinding() {
  return document.querySelector<HTMLElement>("[data-admin-session]")?.dataset.adminSession;
}

export function pageSessionBinding(marker = renderedSessionBinding()) {
  if (!marker) return undefined;
  // A partial navigation can render a new shell while work from the previous login
  // still exists in this document. Only a full reload can use the new page binding.
  document.documentElement.dataset.adminPageSession ??= marker;
  return document.documentElement.dataset.adminPageSession;
}
