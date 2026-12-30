import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminShell } from "@/components/admin-shell";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { ToastProvider, useToast } from "@/components/toast-provider";

vi.mock("next/navigation", () => ({
  usePathname: () => "/users",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
const rule = (selector: string) =>
  css.match(new RegExp(`^  ${selector.replace(/[*[\]]/gu, "\\$&")} \\{([^}]*)\\}`, "mu"))?.[1] ??
  "";

it("shows a thin page scrollbar that the scroll lock can hide", () => {
  expect(rule("*")).toContain("scrollbar-width: thin;");
  expect(rule("html")).toContain("scrollbar-color:");
  expect(rule("html")).not.toContain("overflow");
  expect(rule("body")).toContain("overflow-y: scroll;");
  // No backdrop can cover a gutter.
  expect(css).not.toContain("scrollbar-gutter");
});

function Page({ dialog }: { dialog?: string }) {
  const toast = useToast();
  return (
    <>
      <button onClick={() => toast("Saved")}>Notify</button>
      {dialog && (
        <ConfirmationDialog
          key={dialog}
          title={dialog}
          busy={false}
          busyLabel="Saving"
          cancelLabel="Cancel"
          confirmLabel="Confirm"
          onCancel={() => {}}
          onConfirm={() => {}}
        >
          <p>Content</p>
        </ConfirmationDialog>
      )}
    </>
  );
}

it("keeps the page, header and toasts in place while a dialog hides the scrollbar", async () => {
  const { body, documentElement } = document;
  const locked = () => getComputedStyle(body).overflow === "hidden";
  // jsdom has no layout: a 10px scrollbar, gone while the page is locked.
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(1010);
  vi.spyOn(documentElement, "clientWidth", "get").mockImplementation(() =>
    locked() ? 1010 : 1000,
  );
  // jsdom applies neither cascade layers nor `!important`: the last rule wins.
  const lock = "body[data-scroll-locked]";
  const styles = ["body { margin: 0 }", `${lock} { ${rule(lock)} }`].map((text) => {
    const style = document.createElement("style");
    style.textContent = text;
    onTestFinished(() => style.remove());
    return style;
  });
  document.head.append(styles[0]);
  const view = (dialog?: string) => (
    <AdminI18nProvider initialLocale="en">
      <ToastProvider>
        <AdminShell
          sessionBinding="scrollbar"
          user={{ name: "Admin", email: null, login_phone_number: "+84912345678" }}
        >
          <Page dialog={dialog} />
        </AdminShell>
      </ToastProvider>
    </AdminI18nProvider>
  );
  const { rerender } = render(view());
  await act(async () => screen.getByRole("button", { name: "Notify" }).click());
  const header = document.querySelector("header.mantine-AppShell-header")!;
  const toasts = screen.getByText("Saved").closest('[data-position="top-right"]')!;
  expect(locked()).toBe(false);

  // The second dialog replaces the first at once, as after creating a guest's account.
  for (const dialog of ["Create account", "Account created"]) {
    await act(async () => rerender(view(dialog)));
    document.head.append(styles[1]);
    expect(screen.getByRole("dialog", { name: dialog })).toBeVisible();
    expect(locked()).toBe(true);
    expect(getComputedStyle(body).marginRight).toBe("10px");
    expect(rule(lock)).toContain("!important");
    expect(getComputedStyle(body).paddingRight).toBe("0px");
    expect(getComputedStyle(header).right).toBe("10px");
    expect(getComputedStyle(toasts).marginRight).toBe("10px");
  }

  await act(async () => rerender(view()));
  expect(locked()).toBe(false);
  expect(getComputedStyle(header).right).not.toBe("10px");
});
