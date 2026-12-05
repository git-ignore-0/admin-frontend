import type { AdminLocale } from "@/lib/admin-i18n";
import type { StoreOrder, StorePaymentStatus } from "@/lib/types";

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
    logoAlt: "Natural Farming Vietnam",
    invoiceNumber: "Mã đơn hàng",
    dateOfIssue: "Ngày đặt",
    orderStatus: "Trạng thái đơn hàng",
    paymentMethod: "Thanh toán",
    paymentStatus: "Trạng thái thanh toán",
    seller: "Bên bán",
    billTo: "Người nhận",
    wardCode: "Mã phường/xã",
    provinceCode: "Mã tỉnh/thành phố",
    description: "Mô tả",
    quantity: "SL",
    chargedQuantity: "Tính tiền: {quantity} sản phẩm",
    unitPrice: "Đơn giá",
    amount: "Thành tiền",
    subtotal: "Tạm tính",
    discount: "Giảm giá",
    shippingFee: "Phí giao hàng",
    total: "Tổng cộng",
    orderTotal: "Tổng đơn hàng",
    paymentMethods: { bank_transfer: "Chuyển khoản", cash: "Tiền mặt" },
    paymentStatuses: {
      not_required: "Không cần thanh toán",
      unconfirmed: "Chưa xác nhận",
      received: "Đã nhận tiền",
      refund_required: "Cần hoàn tiền",
      refunded: "Đã hoàn tiền",
    },
  },
  en: {
    title: "Invoice",
    logoAlt: "Natural Farming Vietnam",
    invoiceNumber: "Order number",
    dateOfIssue: "Date placed",
    orderStatus: "Order status",
    paymentMethod: "Payment method",
    paymentStatus: "Payment status",
    seller: "Seller",
    billTo: "Bill to",
    wardCode: "Ward/commune code",
    provinceCode: "Province/city code",
    description: "Description",
    quantity: "Qty",
    chargedQuantity: "Charged: {quantity} items",
    unitPrice: "Unit price",
    amount: "Amount",
    subtotal: "Subtotal",
    discount: "Discount",
    shippingFee: "Delivery fee",
    total: "Total",
    orderTotal: "Order total",
    paymentMethods: { bank_transfer: "Bank transfer", cash: "Cash" },
    paymentStatuses: {
      not_required: "No payment required",
      unconfirmed: "Unconfirmed",
      received: "Received",
      refund_required: "Refund required",
      refunded: "Refunded",
    },
  },
} satisfies Record<
  AdminLocale,
  {
    paymentMethods: Record<StoreOrder["payment_method"], string>;
    paymentStatuses: Record<StorePaymentStatus, string>;
  } & Record<string, unknown>
>;

export function storeOrderInvoiceCopy(locale: AdminLocale) {
  return copy[locale];
}
