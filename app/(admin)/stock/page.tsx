import { StockList } from "@/components/stock-list";
import { getAdminLocale } from "@/lib/admin-locale";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";

export async function generateMetadata() {
  return { title: stockLedgerCopy(await getAdminLocale()).stockListTitle };
}

export default function StockPage() {
  return <StockList />;
}
