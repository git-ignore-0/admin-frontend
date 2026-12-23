import type { AdminLocale } from "@/lib/admin-i18n";
import { formatWeightKg, type CommerceSaleMode } from "@/lib/commerce-quantity";

/**
 * What a Farm lacks for a line, in the line's base unit: units, or grams by weight.
 * Nothing while the line has no valid quantity or the Farm already covers it.
 */
export function stockReceiptShortfall(requested: number | undefined, available = 0) {
  return requested === undefined ? 0 : Math.max(0, requested - available);
}

/** A shortfall as the supply form's quantity text: whole units, or kg by weight. */
export function stockReceiptQuantityText(
  shortfall: number,
  saleMode: CommerceSaleMode | undefined,
  locale: AdminLocale,
) {
  if (shortfall <= 0) return "";
  return saleMode === "weight" ? formatWeightKg(shortfall, locale, false) : String(shortfall);
}

/**
 * Whether a received intent lets the Farm fill the line today: the batch sells from today
 * at the latest, and what it adds closes the gap.
 */
export function stockReceiptCovers({
  requested,
  available = 0,
  received,
  startDate,
  today,
}: {
  requested: number | undefined;
  available?: number;
  received: number;
  startDate: string;
  today: string;
}) {
  return requested !== undefined && startDate <= today && available + received >= requested;
}
