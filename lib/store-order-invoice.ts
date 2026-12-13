import type { AdminLocale } from "@/lib/admin-i18n";
import { formatCommerceQuantity } from "@/lib/commerce-quantity";
import { formatDecimalInput } from "@/lib/numeric-input";
import type {
  StoreOrder,
  StoreOrderLine,
  StoreOrderPaymentQr,
  StorePaymentMethod,
  StorePaymentStatus,
} from "@/lib/types";

export type OrderSheetData = {
  referenceCode: string;
  rows: { id: string; name: string; quantity: string }[];
};

export function productPrintLabels(
  line: StoreOrderLine,
  locale: AdminLocale,
): { name: string; unit: string } {
  return {
    name: line.names?.[locale] || line.name,
    unit: line.unit_labels?.[locale] || line.unit_label,
  };
}

function formatOrderedQuantity(line: StoreOrderLine, unit: string, locale: AdminLocale) {
  const quantity = formatCommerceQuantity(line.ordered_quantity, line.sale_mode, locale);
  if (line.sale_mode === "weight") return quantity;

  const size = formatDecimalInput(line.unit_size);
  if (size === "1") return `${quantity} ${unit}`;

  const localizedSize = locale === "vi" ? size.replace(".", ",") : size;
  return `${quantity} × ${localizedSize} ${unit}`;
}

export function buildOrderSheet(order: StoreOrder, locale: AdminLocale): OrderSheetData {
  return {
    referenceCode: order.reference_code,
    rows: order.lines.map((line) => {
      const { name, unit } = productPrintLabels(line, locale);
      return { id: line.id, name, quantity: formatOrderedQuantity(line, unit, locale) };
    }),
  };
}

/** The VietQR image of the transfer Core describes; the order code is the transfer content. */
export function storeOrderQrImageUrl({ qr_payload: qr }: StoreOrderPaymentQr) {
  const query = new URLSearchParams({
    amount: String(qr.amount),
    addInfo: qr.addInfo,
    accountName: qr.accountName,
  });
  return `https://img.vietqr.io/image/${qr.acqId}-${qr.accountNo}-qr_only.png?${query}`;
}

// Single place to edit the seller block. Optional fields print only when set.
export const storeOrderInvoiceSeller: {
  name: string;
  address?: string;
  email?: string;
  phone?: string;
} = { name: "Natural Farming Vietnam" };

const copy = {
  vi: {
    title: "Hóa đơn",
    invoiceNumber: "Mã đơn hàng",
    dateOfIssue: "Ngày đặt",
    orderStatus: "Trạng thái đơn hàng",
    paymentMethod: "Thanh toán",
    paymentStatus: "Trạng thái thanh toán",
    seller: "Bên bán",
    billTo: "Người nhận",
    description: "Mô tả",
    quantity: "SL",
    chargedQuantity: "Tính tiền: {quantity} sản phẩm",
    unitPrice: "Đơn giá",
    amount: "Thành tiền",
    subtotal: "Tạm tính",
    discount: "Giảm giá",
    shippingFee: "Phí giao hàng",
    total: "Tổng cộng",
    qrTitle: "Quét mã để thanh toán",
    qrAlt: "Mã QR chuyển khoản",
    transferContent: "Nội dung chuyển khoản",
    paymentMethods: { bank_transfer: "Chuyển khoản", cash: "Tiền mặt" },
    paymentStatuses: {
      not_required: "Không cần thanh toán",
      unconfirmed: "Chưa thanh toán",
      received: "Đã thanh toán",
      refunded: "Đã hoàn tiền",
    },
  },
  en: {
    title: "Invoice",
    invoiceNumber: "Order number",
    dateOfIssue: "Date placed",
    orderStatus: "Order status",
    paymentMethod: "Payment method",
    paymentStatus: "Payment status",
    seller: "Seller",
    billTo: "Bill to",
    description: "Description",
    quantity: "Qty",
    chargedQuantity: "Charged: {quantity} items",
    unitPrice: "Unit price",
    amount: "Amount",
    subtotal: "Subtotal",
    discount: "Discount",
    shippingFee: "Delivery fee",
    total: "Total",
    qrTitle: "Scan to pay",
    qrAlt: "Bank transfer QR code",
    transferContent: "Transfer content",
    paymentMethods: { bank_transfer: "Bank transfer", cash: "Cash" },
    paymentStatuses: {
      not_required: "No payment required",
      unconfirmed: "Not paid yet",
      received: "Paid",
      refunded: "Refunded",
    },
  },
} satisfies Record<
  AdminLocale,
  {
    paymentMethods: Record<StorePaymentMethod, string>;
    paymentStatuses: Record<StorePaymentStatus, string>;
  } & Record<string, unknown>
>;

export function storeOrderInvoiceCopy(locale: AdminLocale) {
  return copy[locale];
}
