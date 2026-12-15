import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";

import { AdminDateTimeInput } from "@/components/admin-date-time-input";
import {
  adminDateTimeToIso,
  isAdminTimeInput,
  isoToAdminDateTime,
  type AdminDateTimeValue,
} from "@/lib/admin-date-time";

afterEach(cleanup);

function Field({ initial = { date: "", time: "" } }: { initial?: AdminDateTimeValue }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="placed">Placed</label>
      <AdminDateTimeInput
        id="placed"
        value={value}
        onValueChange={setValue}
        pickerLabel="Choose date"
        timeLabel="Time"
        max="2026-12-05"
      />
      <output>{JSON.stringify(value)}</output>
    </>
  );
}

it("edits the date and the time of one value without losing the other", () => {
  render(<Field initial={{ date: "05/12/2026", time: "09:00" }} />);
  fireEvent.change(screen.getByLabelText("Placed"), { target: { value: "01122026" } });
  fireEvent.change(screen.getByLabelText("Time"), { target: { value: "23:30" } });
  expect(screen.getByRole("status", { hidden: true })).toHaveTextContent(
    JSON.stringify({ date: "01/12/2026", time: "23:30" }),
  );
});

it("picks a day from the calendar and respects its latest day", () => {
  render(<Field initial={{ date: "05/12/2026", time: "09:00" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Choose date" }));
  expect(screen.getByRole("button", { name: "6 December 2026" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "4 December 2026" }));
  expect(screen.getByLabelText("Placed")).toHaveValue("04/12/2026");
  expect(screen.getByLabelText("Time")).toHaveValue("09:00");
});

it("turns a complete local draft into an instant in the requested time zone", () => {
  expect(adminDateTimeToIso({ date: "05/12/2026", time: "09:00" })).toBe(
    "2026-12-05T02:00:00.000Z",
  );
  expect(adminDateTimeToIso({ date: "05/12/2026", time: "09:00" }, "UTC")).toBe(
    "2026-12-05T09:00:00.000Z",
  );
  expect(adminDateTimeToIso({ date: "05/12/2026", time: "09:00" }, "America/New_York")).toBe(
    "2026-12-05T14:00:00.000Z",
  );
});

it.each([
  { date: "", time: "09:00" },
  { date: "31/02/2026", time: "09:00" },
  { date: "05/12/2026", time: "" },
  { date: "05/12/2026", time: "24:00" },
  { date: "05/12/2026", time: "9:00" },
])("has no instant for an incomplete or impossible draft %j", (value) => {
  expect(adminDateTimeToIso(value)).toBeNull();
});

it("reads an instant back as the local draft strings", () => {
  expect(isoToAdminDateTime("2026-12-05T16:45:00Z")).toEqual({
    date: "05/12/2026",
    time: "23:45",
  });
  expect(isoToAdminDateTime("2026-12-05T16:45:00Z", "UTC")).toEqual({
    date: "05/12/2026",
    time: "16:45",
  });
  expect(isAdminTimeInput("23:59")).toBe(true);
  expect(isAdminTimeInput("23:60")).toBe(false);
});
