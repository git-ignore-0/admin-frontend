import { StockReceipt } from "@/components/stock-receipt";
import { getAdminLocale } from "@/lib/admin-locale";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";

export async function generateMetadata() {
  return { title: stockLedgerCopy(await getAdminLocale()).receiptTitle };
}

export default function StockReceiptPage() {
  return <StockReceipt />;
}
