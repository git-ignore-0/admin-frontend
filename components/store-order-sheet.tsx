import { StoreOrderPrintHeader } from "@/components/store-order-print-header";
import type { AdminLocale } from "@/lib/admin-i18n";
import type { OrderSheetData } from "@/lib/store-order-invoice";

import styles from "./store-order-invoice.module.css";

const copy = {
  vi: {
    title: "Phiếu đặt hàng",
    orderNumber: "Mã đơn hàng",
    recipient: "Người nhận",
    phone: "Số điện thoại",
    address: "Địa chỉ",
    rowNumber: "STT",
    product: "Sản phẩm",
    quantity: "Số lượng",
  },
  en: {
    title: "Order Sheet",
    orderNumber: "Order number",
    recipient: "Recipient",
    phone: "Phone number",
    address: "Address",
    rowNumber: "No.",
    product: "Product",
    quantity: "Quantity",
  },
};

export function StoreOrderSheet({ data, locale }: { data: OrderSheetData; locale: AdminLocale }) {
  const c = copy[locale];

  return (
    <article className={styles.invoice} lang={locale}>
      <StoreOrderPrintHeader title={c.title} />

      <dl className={styles.meta}>
        <dt>{c.orderNumber}</dt>
        <dd>{data.referenceCode}</dd>
        <dt>{c.recipient}</dt>
        <dd>{data.recipient.name}</dd>
        <dt>{c.phone}</dt>
        <dd>{data.recipient.phone}</dd>
        {data.recipient.address && (
          <>
            <dt>{c.address}</dt>
            <dd>{data.recipient.address}</dd>
          </>
        )}
      </dl>

      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col" className={styles.num}>
              {c.rowNumber}
            </th>
            <th scope="col">{c.product}</th>
            <th scope="col" className={styles.num}>
              {c.quantity}
            </th>
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row, index) => (
            <tr key={row.id}>
              <td className={styles.num}>{index + 1}</td>
              <td>{row.name}</td>
              <td className={styles.num}>{row.quantity}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}
