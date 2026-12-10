import { describe, expect, it } from "vitest";
import { adminListHref, readAdminListPage } from "@/lib/admin-list-navigation";

describe("admin list navigation", () => {
  it.each(["", "0", "-1", "1.5", "NaN", "10001", "9007199254740992"])(
    "starts at page one for an invalid page %j",
    (value) => expect(readAdminListPage(new URLSearchParams({ page: value }))).toBe(1),
  );
  it("accepts the supported page boundaries", () => {
    expect(readAdminListPage(new URLSearchParams("page=1"))).toBe(1);
    expect(readAdminListPage(new URLSearchParams("page=10000"))).toBe(10000);
  });
  it("preserves other filters and encodes a new search while returning to page one", () => {
    const current = new URLSearchParams("status=published&type=farmer&page=2");
    expect(adminListHref("/testimonials", current, { search: "Đồng Nai", page: "" })).toBe(
      "/testimonials?status=published&type=farmer&search=%C4%90%E1%BB%93ng+Nai",
    );
    expect(current.get("page")).toBe("2");
  });
  it("omits the query delimiter after clearing the final filter", () => {
    expect(
      adminListHref("/redemptions", new URLSearchParams("status=pending"), { status: "" }),
    ).toBe("/redemptions");
  });
});
