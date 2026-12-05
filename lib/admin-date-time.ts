import { adminDateInputToIso, isoDateToAdminInput } from "@/lib/admin-date";
import { formatZonedDateTimeInput, zonedDateTimeInputToIso } from "@/lib/zoned-date-time";

const ADMIN_DEFAULT_TIME_ZONE = "Asia/Ho_Chi_Minh";

/** The two draft strings of one date and time field: `dd/mm/yyyy` and `HH:mm`. */
export type AdminDateTimeValue = { date: string; time: string };

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/u;

export function isAdminTimeInput(value: string) {
  return TIME_PATTERN.test(value);
}

/** The instant a complete, existing local date and time stands for, or null while it is incomplete. */
export function adminDateTimeToIso(
  { date, time }: AdminDateTimeValue,
  timeZone = ADMIN_DEFAULT_TIME_ZONE,
): string | null {
  const day = adminDateInputToIso(date);
  if (!day || !isAdminTimeInput(time)) return null;
  try {
    return zonedDateTimeInputToIso(`${day}T${time}`, timeZone);
  } catch {
    return null;
  }
}

export function isoToAdminDateTime(
  iso: string,
  timeZone = ADMIN_DEFAULT_TIME_ZONE,
): AdminDateTimeValue {
  const [day, time] = formatZonedDateTimeInput(iso, timeZone).split("T");
  return { date: isoDateToAdminInput(day), time };
}
