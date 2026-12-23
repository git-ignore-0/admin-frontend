import type { StockReceiptDialogProps } from "@/components/stock-receipt-dialog";

/** The Farm the receipt stands in for, as Core would answer. */
export const receivedFarmId = "66666666-6666-4666-8666-666666666666";

/**
 * Stands in for the receipt dialog on the order screens, which have their own tests of it:
 * it shows what the line hands over and answers as a save that does or does not cover it.
 */
export function StockReceiptDialog({
  initialFarmId,
  requested,
  available,
  onSaved,
  onClose,
}: StockReceiptDialogProps) {
  const answer = (covers: boolean) => {
    onSaved({ farmId: receivedFarmId, covers });
    onClose();
  };
  return (
    <div role="dialog" aria-label="Receipt">
      <span>
        {`initial=${initialFarmId ?? ""} requested=${requested ?? ""} available=${
          available ? [...available].map(([farm, count]) => `${farm}:${count}`).join(",") : "none"
        }`}
      </span>
      <button type="button" onClick={() => answer(true)}>
        Received enough
      </button>
      <button type="button" onClick={() => answer(false)}>
        Received some
      </button>
    </div>
  );
}
