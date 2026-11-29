import { describe, expect, it } from "vitest";

import { adminDictionaries } from "@/lib/admin-i18n";
import {
  adminDateInputToIso,
  formatAdminDate,
  formatAdminDateInputValue,
  formatAdminDateTime,
  formatAdminDateTimeInZone,
  isoDateToAdminInput,
  membershipLastReceiptDate,
} from "@/lib/admin-date";
import { requestErrorMessage } from "@/lib/client-error";
import { firstValidationField } from "@/lib/client-api";
import { couponErrorMessage } from "@/lib/csa-coupons";
import { isTrustedAdminRequest } from "@/lib/csrf";
import { formatZonedDateTimeInput, zonedDateTimeInputToIso } from "@/lib/zoned-date-time";

describe("admin request protection", () => {
  const origin = "https://admin.naturalfarmingvietnam.com";

  it("allows reads but requires both same origin and marker for mutations", () => {
    expect(isTrustedAdminRequest("GET", null, origin, null)).toBe(true);
    expect(isTrustedAdminRequest("POST", origin, origin, "1")).toBe(true);
    expect(
      isTrustedAdminRequest("POST", "https://forum.naturalfarmingvietnam.com", origin, "1"),
    ).toBe(false);
    expect(isTrustedAdminRequest("POST", origin, origin, null)).toBe(false);
  });
});

describe("workshop timezone conversion", () => {
  it("shows and parses wall time in the workshop timezone", () => {
    const instant = "2026-07-20T02:00:00.000Z";
    expect(formatZonedDateTimeInput(instant, "Asia/Ho_Chi_Minh")).toBe("2026-07-20T09:00");
    expect(zonedDateTimeInputToIso("2026-07-20T09:00", "Asia/Ho_Chi_Minh")).toBe(instant);
    expect(formatZonedDateTimeInput(instant, "Asia/Singapore")).toBe("2026-07-20T10:00");
  });
});

describe("admin date display", () => {
  it("formats timestamps in the fixed Vietnam timezone", () => {
    expect(formatAdminDateTime("2026-08-01T08:21:00Z")).toBe("01/08/2026 15:21");
    expect(formatAdminDateTime("2026-11-28T18:30:00Z")).toBe("29/11/2026 01:30");
    expect(formatAdminDateTime("2026-11-28T17:00:00Z")).toBe("29/11/2026 00:00");
  });

  it("formats date-only values without timezone date shifts", () => {
    expect(formatAdminDate("2026-08-01")).toBe("01/08/2026");
    expect(formatAdminDate("2026-03-09")).toBe("09/03/2026");
    expect(isoDateToAdminInput("2026-08-01")).toBe("01/08/2026");
  });

  it("parses only real dd/mm/yyyy dates and returns the ISO API value", () => {
    expect(formatAdminDateInputValue("01082026")).toBe("01/08/2026");
    expect(adminDateInputToIso("01/08/2026")).toBe("2026-08-01");
    expect(adminDateInputToIso("29/02/2028")).toBe("2028-02-29");
    expect(adminDateInputToIso("2026-08-01")).toBeNull();
    expect(adminDateInputToIso("31/02/2026")).toBeNull();
    expect(adminDateInputToIso("29/02/2027")).toBeNull();
  });

  it("shows the day before an exclusive Membership end boundary", () => {
    expect(membershipLastReceiptDate("2027-01-01")).toBe("2026-12-31");
  });

  it("uses the requested fallback for missing or invalid values", () => {
    expect(formatAdminDate(undefined)).toBe("—");
    expect(formatAdminDateTime(null)).toBe("—");
    expect(formatAdminDateTime("not-a-date")).toBe("—");
    expect(formatAdminDate("2026-02-30", "N/A")).toBe("N/A");
  });

  it("displays the original Workshop instant in the event timezone", () => {
    const instant = "2026-11-28T17:00:00Z";
    expect(formatAdminDateTimeInZone(instant, "Asia/Singapore")).toBe("29/11/2026 01:00");
    expect(formatAdminDateTimeInZone(instant, "America/Los_Angeles")).toBe("28/11/2026 09:00");
  });

  it("does not change with the browser or process timezone", () => {
    const originalTimeZone = process.env.TZ;
    process.env.TZ = "America/New_York";
    const inNewYork = formatAdminDateTime("2026-08-01T08:21:00Z");
    process.env.TZ = "Asia/Tokyo";
    const inTokyo = formatAdminDateTime("2026-08-01T08:21:00Z");
    if (originalTimeZone) process.env.TZ = originalTimeZone;
    else delete process.env.TZ;

    expect(inNewYork).toBe("01/08/2026 15:21");
    expect(inTokyo).toBe(inNewYork);
  });
});

describe("localized API errors", () => {
  it("explains transport, response and permission failures in both languages", () => {
    for (const t of Object.values(adminDictionaries)) {
      expect(requestErrorMessage(new Error("network_error"), t)).toBe(t.common.networkError);
      expect(requestErrorMessage(new Error("request_timeout"), t)).toBe(t.common.requestTimeout);
      expect(requestErrorMessage(new Error("upstream_timeout"), t)).toBe(t.common.requestTimeout);
      expect(requestErrorMessage(new Error("upstream_unavailable"), t)).toBe(t.common.serverError);
      expect(requestErrorMessage(new Error("invalid_response"), t)).toBe(t.common.invalidResponse);
      expect(requestErrorMessage(new Error("forbidden"), t)).toBe(t.common.forbidden);
      expect(requestErrorMessage(new Error("validation_error"), t)).toBe(t.common.invalidData);
      expect(
        new Set([
          t.common.networkError,
          t.common.requestTimeout,
          t.common.serverError,
          t.common.invalidResponse,
          t.common.forbidden,
          t.common.invalidData,
        ]).size,
      ).toBe(6);
      expect(t.common.serverError).not.toMatch(/terminal|Django/i);
      expect(t.common.networkError).not.toMatch(/terminal|Django/i);
    }
  });

  it("preserves localized validation field labels", () => {
    const validationError = Object.assign(new Error("validation_error"), {
      field: "links",
      status: 400,
    });
    expect(
      requestErrorMessage(validationError, adminDictionaries.en, {
        links: "Links",
      }),
    ).toContain("Links");
  });

  it("shares transport messages with voucher screens while keeping voucher-specific errors", () => {
    const t = adminDictionaries.vi;
    expect(couponErrorMessage(new Error("upstream_timeout"), t)).toBe(t.common.requestTimeout);
    const code = Object.keys(t.csaCoupons.errors)[0] as keyof typeof t.csaCoupons.errors;
    expect(couponErrorMessage(new Error(code), t)).toBe(t.csaCoupons.errors[code]);
  });

  it("reports the nested translation field instead of the translations wrapper", () => {
    expect(firstValidationField({ translations: [{ body: ["Invalid link"] }] })).toBe("body");
  });
});
