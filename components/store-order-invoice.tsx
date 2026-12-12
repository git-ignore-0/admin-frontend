"use client";

import { formatAdminDate } from "@/lib/admin-date";
import type { AdminLocale } from "@/lib/admin-i18n";
import { formatCommerceQuantity, formatCommercePrice } from "@/lib/commerce-quantity";
import { formatVietnamPhone } from "@/lib/phone-number";
import {
  storeOrderInvoiceCopy,
  storeOrderInvoiceSeller,
  storeOrderQrImageUrl,
} from "@/lib/store-order-invoice";
import { formatStoreMoney } from "@/lib/store-orders";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import type { StoreOrder } from "@/lib/types";

import styles from "./store-order-invoice.module.css";

export function StoreOrderInvoice({
  order,
  locale,
  location,
}: {
  order: StoreOrder;
  locale: AdminLocale;
  location: string;
}) {
  const c = storeOrderInvoiceCopy(locale);
  const { quotaUsage, statuses } = storeOrdersCopy(locale);
  const seller = storeOrderInvoiceSeller;
  const recipient = order.shipping_address;
  const total = formatStoreMoney(order.total_vnd, locale);
  const money = (value: string) => formatStoreMoney(value, locale);

  return (
    <article className={styles.invoice} lang={locale}>
      <header className={styles.header}>
        <h2 className={styles.title}>{c.title}</h2>
        {/* eslint-disable-next-line @next/next/no-img-element -- print document, fixed small asset */}
        <img className={styles.logo} src="/images/logo-horizontal.png" alt={c.logoAlt} />
      </header>

      <dl className={styles.meta}>
        <dt>{c.invoiceNumber}</dt>
        <dd>{order.reference_code}</dd>
        <dt>{c.dateOfIssue}</dt>
        <dd>{formatAdminDate(order.placed_at)}</dd>
        {order.status === "cancelled" && (
          <>
            <dt>{c.orderStatus}</dt>
            <dd>
              <strong>{statuses.cancelled}</strong>
            </dd>
          </>
        )}
        {order.payment_method && (
          <>
            <dt>{c.paymentMethod}</dt>
            <dd>{c.paymentMethods[order.payment_method]}</dd>
          </>
        )}
        <dt>{c.paymentStatus}</dt>
        <dd>{c.paymentStatuses[order.payment_status]}</dd>
      </dl>

      <div className={styles.parties}>
        <section className={styles.party}>
          <h3 className={styles.partyTitle}>{c.seller}</h3>
          <p>{seller.name}</p>
          {seller.address && <p>{seller.address}</p>}
          {seller.email && <p>{seller.email}</p>}
          {seller.phone && <p>{formatVietnamPhone(seller.phone)}</p>}
        </section>
        <section className={styles.party}>
          <h3 className={styles.partyTitle}>{c.billTo}</h3>
          <p>{recipient.recipient_name}</p>
          <p>{formatVietnamPhone(recipient.phone_number)}</p>
          {recipient.address && <p>{recipient.address}</p>}
          {location && <p className={styles.sub}>{location}</p>}
        </section>
      </div>

      <table className={styles.table}>
        <thead>
          <tr>
            <th>{c.description}</th>
            <th className={styles.num}>{c.quantity}</th>
            <th className={styles.num}>{c.unitPrice}</th>
            <th className={styles.num}>{c.amount}</th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((line) => (
            <tr key={line.id}>
              <td>
                {line.names?.[locale] || line.name}
                {line.sale_mode !== "weight" && (
                  <div className={styles.sub}>
                    {line.unit_size} {line.unit_labels?.[locale] || line.unit_label}
                  </div>
                )}
                {line.quota_quantity > 0 && (
                  <>
                    <div className={styles.sub}>
                      {quotaUsage
                        .replace("{quantity}", String(line.quota_quantity))
                        .replace("{units}", String(line.quota_units))}
                    </div>
                    <div className={styles.sub}>
                      {c.chargedQuantity.replace("{quantity}", String(line.cash_quantity))}
                    </div>
                  </>
                )}
              </td>
              <td className={styles.num}>
                {formatCommerceQuantity(line.quantity, line.sale_mode, locale)}
              </td>
              <td className={styles.num}>
                {formatCommercePrice(line.unit_price_vnd, locale, line.sale_mode)}
              </td>
              <td className={styles.num}>{money(line.cash_subtotal_vnd)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <table className={styles.totals}>
        <tbody>
          <tr>
            <th scope="row">{c.subtotal}</th>
            <td>{money(order.subtotal_vnd)}</td>
          </tr>
          {order.coupon && (
            <tr>
              <th scope="row">{c.discount}</th>
              <td>−{money(order.discount_amount_vnd)}</td>
            </tr>
          )}
          <tr>
            <th scope="row">{c.shippingFee}</th>
            <td>{money(order.shipping_fee_vnd)}</td>
          </tr>
          <tr className={styles.strong}>
            <th scope="row">{c.total}</th>
            <td>{total}</td>
          </tr>
        </tbody>
      </table>

      {order.payment_qr && (
        <section className={styles.qr}>
          <h3 className={styles.partyTitle}>{c.qrTitle}</h3>
          <div className={styles.qrImage}>
            {/* eslint-disable-next-line @next/next/no-img-element -- print document, remote VietQR image */}
            <img
              className={styles.qrCode}
              src={storeOrderQrImageUrl(order.payment_qr)}
              alt={c.qrAlt}
              width={160}
              height={160}
              referrerPolicy="no-referrer"
              draggable={false}
            />
            {/* eslint-disable-next-line @next/next/no-img-element -- print document, fixed small asset */}
            <img className={styles.qrLogo} src="/images/logo-mark.png" alt="" aria-hidden="true" />
          </div>
          <p className={styles.sub}>
            {c.transferContent}: {order.payment_qr.transfer_content}
          </p>
        </section>
      )}

      <footer className={styles.footer}>
        <span>
          {order.reference_code} · {total}
        </span>
      </footer>
    </article>
  );
}
