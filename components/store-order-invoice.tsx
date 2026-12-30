"use client";

import { StoreOrderPrintHeader } from "@/components/store-order-print-header";
import { formatAdminDate } from "@/lib/admin-date";
import type { AdminLocale } from "@/lib/admin-i18n";
import { formatCommerceQuantity, formatCommercePrice, formatXu } from "@/lib/commerce-quantity";
import { formatVietnamPhone } from "@/lib/phone-number";
import {
  invoiceLineLabels,
  otherPrintLocale,
  storeOrderInvoiceCopy,
  storeOrderInvoiceSeller,
  storeOrderQrImageUrl,
} from "@/lib/store-order-invoice";
import { formatStoreMoney, storeCoinOrderDue, isRefundedInCoins } from "@/lib/store-orders";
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
  const secondaryLocale = otherPrintLocale(locale);
  const sub = storeOrderInvoiceCopy(secondaryLocale);
  const orders = storeOrdersCopy(locale);
  const secondaryOrders = storeOrdersCopy(secondaryLocale);

  function pair(main: string, translation?: string) {
    if (!translation || translation === main) return main;
    return (
      <span>
        <span>{main}</span>{" "}
        <small className={styles.translation} lang={secondaryLocale}>
          ({translation})
        </small>
      </span>
    );
  }

  const seller = storeOrderInvoiceSeller;
  const recipient = order.shipping_address;
  const amountDue = storeCoinOrderDue(order);
  const coinsLabel = order.status === "cancelled" ? "coinsReturned" : "coinsUsed";
  const money = (value: string) => formatStoreMoney(value, locale);

  return (
    <article className={`${styles.invoice} ${styles.customer}`} lang={locale}>
      <StoreOrderPrintHeader title={pair(c.title, sub.title)} />

      <dl className={styles.meta}>
        <dt>{pair(c.invoiceNumber, sub.invoiceNumber)}</dt>
        <dd>{order.reference_code}</dd>
        <dt>{pair(c.dateOfIssue, sub.dateOfIssue)}</dt>
        <dd>{formatAdminDate(order.placed_at)}</dd>
        {order.delivery_date && (
          <>
            <dt>{pair(c.deliveryDate, sub.deliveryDate)}</dt>
            <dd>{formatAdminDate(order.delivery_date)}</dd>
          </>
        )}
        {(order.status === "cancelled" || order.status === "returned") && (
          <>
            <dt>{pair(c.orderStatus, sub.orderStatus)}</dt>
            <dd>
              <strong>
                {pair(orders.statuses[order.status], secondaryOrders.statuses[order.status])}
              </strong>
            </dd>
          </>
        )}
        {order.payment_method && (
          <>
            <dt>{pair(c.paymentMethod, sub.paymentMethod)}</dt>
            <dd>
              {pair(
                c.paymentMethods[order.payment_method],
                sub.paymentMethods[order.payment_method],
              )}
            </dd>
          </>
        )}
        <dt>{pair(c.paymentStatus, sub.paymentStatus)}</dt>
        <dd>
          {isRefundedInCoins(order)
            ? pair(orders.refundedInCoins, secondaryOrders.refundedInCoins)
            : pair(
                c.paymentStatuses[order.payment_status],
                sub.paymentStatuses[order.payment_status],
              )}
        </dd>
      </dl>

      <div className={styles.parties}>
        <section className={styles.party}>
          <h3 className={styles.partyTitle}>{pair(c.seller, sub.seller)}</h3>
          <p>{seller.name}</p>
          {seller.address && <p>{seller.address}</p>}
          {seller.email && <p>{seller.email}</p>}
          {seller.phone && <p>{formatVietnamPhone(seller.phone)}</p>}
        </section>
        <section className={styles.party}>
          <h3 className={styles.partyTitle}>{pair(orders.recipient, secondaryOrders.recipient)}</h3>
          <p>{recipient.recipient_name}</p>
          <p>{formatVietnamPhone(recipient.phone_number)}</p>
          {recipient.address && <p>{recipient.address}</p>}
          {location && <p className={styles.sub}>{location}</p>}
        </section>
      </div>

      <table className={styles.table}>
        <thead>
          <tr>
            <th>{pair(c.description, sub.description)}</th>
            <th className={styles.num}>{pair(c.quantity, sub.quantity)}</th>
            <th className={styles.num}>{pair(c.unitPrice, sub.unitPrice)}</th>
            <th className={styles.num}>{pair(c.amount, sub.amount)}</th>
          </tr>
        </thead>
        <tbody>
          {order.lines.flatMap((line) => {
            // A line removed while preparing was never delivered or charged.
            if (line.quantity === 0) return [];
            const { name, secondaryName, unit, secondaryUnit } = invoiceLineLabels(line, locale);
            const { quota_quantity: used, quota_units: units, cash_quantity: charged } = line;
            return (
              <tr key={line.id}>
                <td>
                  <div className={styles.productName}>{pair(name, secondaryName)}</div>
                  {line.sale_mode !== "weight" && (
                    <div className={styles.sub}>
                      {pair(`${line.unit_size} ${unit}`, secondaryUnit)}
                    </div>
                  )}
                  {used > 0 && (
                    <>
                      <div className={`${styles.sub} ${styles.usage}`}>
                        {pair(c.benefits, sub.benefits)}{" "}
                        {pair(`${used} ${c.items(used)}`, sub.items(used))}{" "}
                        {pair(`${units} ${c.units(units)}`, sub.units(units))}
                      </div>
                      <div className={`${styles.sub} ${styles.usage}`}>
                        {pair(c.charged, sub.charged)}{" "}
                        {pair(`${charged} ${c.items(charged)}`, sub.items(charged))}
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
            );
          })}
        </tbody>
      </table>

      <table className={styles.totals}>
        <tbody>
          <tr>
            <th scope="row">{pair(c.subtotal, sub.subtotal)}</th>
            <td>{money(order.subtotal_vnd)}</td>
          </tr>
          {order.coupon && (
            <tr>
              <th scope="row">{pair(c.discount, sub.discount)}</th>
              <td>−{money(order.discount_amount_vnd)}</td>
            </tr>
          )}
          <tr>
            <th scope="row">{pair(c.shippingFee, sub.shippingFee)}</th>
            <td>{money(order.shipping_fee_vnd)}</td>
          </tr>
          <tr className={styles.strong}>
            <th scope="row">{pair(c.total, sub.total)}</th>
            <td>{money(order.total_vnd)}</td>
          </tr>
          {order.coins_used !== "0" && (
            <tr>
              <th scope="row">{pair(orders[coinsLabel], secondaryOrders[coinsLabel])}</th>
              <td>
                {coinsLabel === "coinsUsed" && "−"}
                {formatXu(order.coins_used, locale)}
              </td>
            </tr>
          )}
          {amountDue !== null && (
            <tr className={styles.strong}>
              <th scope="row">{pair(orders.amountDue, secondaryOrders.amountDue)}</th>
              <td>{money(amountDue)}</td>
            </tr>
          )}
        </tbody>
      </table>

      {order.payment_qr && (
        <section className={styles.qr}>
          <h3 className={styles.partyTitle}>{pair(c.qrTitle, sub.qrTitle)}</h3>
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
            {pair(
              `${c.transferContent}: ${order.payment_qr.transfer_content}`,
              sub.transferContent,
            )}
          </p>
        </section>
      )}

      <footer className={styles.footer}>
        <span>
          {order.reference_code} · {money(amountDue ?? order.total_vnd)}
        </span>
      </footer>
    </article>
  );
}
