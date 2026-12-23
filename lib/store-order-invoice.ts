import type { AdminLocale } from "@/lib/admin-i18n";
import { formatCommerceQuantity } from "@/lib/commerce-quantity";
import { formatDecimalInput } from "@/lib/numeric-input";
import { formatVietnamPhone } from "@/lib/phone-number";
import type {
  StoreOrder,
  StoreOrderLine,
  StoreOrderPaymentQr,
  StorePaymentMethod,
  StorePaymentStatus,
} from "@/lib/types";

export type OrderSheetData = {
  referenceCode: string;
  recipient: { name: string; phone: string; address: string };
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

export function otherPrintLocale(locale: AdminLocale): AdminLocale {
  return locale === "vi" ? "en" : "vi";
}

export function invoiceLineLabels(line: StoreOrderLine, locale: AdminLocale) {
  const primary = productPrintLabels(line, locale);
  const secondary = productPrintLabels(line, otherPrintLocale(locale));

  function labels(first: string, second: string, saved: string) {
    const main = first.trim() || saved.trim() || second.trim();
    const sub = second.trim() || saved.trim();
    return [main, sub && sub !== main ? sub : undefined] as const;
  }

  const [name, secondaryName] = labels(primary.name, secondary.name, line.name);
  const [unit, secondaryUnit] = labels(primary.unit, secondary.unit, line.unit_label);
  return { name, secondaryName, unit, secondaryUnit };
}

/**
 * What the sheet asks for: the saved lines while the order is being prepared (Admin may
 * have edited them), then what the customer ordered, since the invoice shows what went out.
 * A Product added while preparing was never ordered, so it keeps its saved quantity.
 */
function sheetQuantity(line: StoreOrderLine, status: StoreOrder["status"]) {
  return status === "preparing" || line.ordered_quantity === 0
    ? line.quantity
    : line.ordered_quantity;
}

function formatSheetQuantity(
  line: StoreOrderLine,
  status: StoreOrder["status"],
  unit: string,
  locale: AdminLocale,
) {
  const quantity = formatCommerceQuantity(sheetQuantity(line, status), line.sale_mode, locale);
  if (line.sale_mode === "weight") return quantity;

  const size = formatDecimalInput(line.unit_size);
  if (size === "1") return `${quantity} ${unit}`;

  const localizedSize = locale === "vi" ? size.replace(".", ",") : size;
  return `${quantity} × ${localizedSize} ${unit}`;
}

export function buildOrderSheet(
  order: StoreOrder,
  locale: AdminLocale,
  location = "",
): OrderSheetData {
  const { recipient_name, phone_number, address } = order.shipping_address;
  return {
    referenceCode: order.reference_code,
    recipient: {
      name: recipient_name,
      phone: formatVietnamPhone(phone_number) ?? "",
      address: [address, location].filter(Boolean).join(", "),
    },
    // A line removed while preparing is not packed.
    rows: order.lines
      .filter((line) => line.quantity > 0)
      .map((line) => {
        const { name, unit } = productPrintLabels(line, locale);
        return {
          id: line.id,
          name,
          quantity: formatSheetQuantity(line, order.status, unit, locale),
        };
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
    deliveryDate: "Ngày giao",
    orderStatus: "Trạng thái đơn hàng",
    paymentMethod: "Thanh toán",
    paymentStatus: "Trạng thái thanh toán",
    seller: "Bên bán",
    description: "Mô tả",
    quantity: "SL",
    benefits: "Quyền lợi CSA",
    charged: "Tính tiền",
    items: () => "sản phẩm",
    units: () => "lượt",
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
    deliveryDate: "Delivery date",
    orderStatus: "Order status",
    paymentMethod: "Payment method",
    paymentStatus: "Payment status",
    seller: "Seller",
    description: "Description",
    quantity: "Qty",
    benefits: "CSA benefits",
    charged: "Charged",
    items: (count: number) => (count === 1 ? "item" : "items"),
    units: (count: number) => (count === 1 ? "unit" : "units"),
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
