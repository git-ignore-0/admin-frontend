import { adminDictionaries, type AdminLocale } from "@/lib/admin-i18n";
import type {
  StoreOrderAction,
  StoreOrderSource,
  StorePaymentMethod,
  StoreOrderStatus,
  StorePaymentStatus,
} from "@/lib/types";

type WorkflowAction = Exclude<StoreOrderAction, "edit_note">;

const copy = {
  vi: {
    title: "Đơn hàng Store",
    back: "Danh sách đơn hàng",
    createOrder: adminDictionaries.vi.breadcrumb.createStoreOrder,
    duplicateOrder: "Sao chép đơn",
    search: "Tìm đơn hàng",
    searchPlaceholder: "Mã đơn, tên hoặc số điện thoại",
    searchButton: "Tìm kiếm",
    searching: "Đang tìm…",
    orderStatus: "Trạng thái",
    paymentStatus: "Trạng thái tiền",
    all: "Tất cả",
    loading: "Đang tải đơn hàng…",
    empty: "Không có đơn hàng phù hợp.",
    noOrders: "Không có đơn hàng",
    emptyUserOrders: "Người dùng này chưa có đơn hàng.",
    userFilter: "Đang lọc theo người dùng",
    clearUserFilter: "Bỏ lọc người dùng",
    invalidUserFilter: "Bộ lọc người dùng không hợp lệ.",
    loadingUserFilter: "Đang tải thông tin người dùng…",
    userNotFound: "Không tìm thấy người dùng.",
    orderColumn: "Đơn hàng",
    reference: "Mã đơn",
    recipient: "Người nhận",
    total: "Tổng phải trả",
    placedAt: "Ngày đặt",
    overdue: "Quá ngày giao",
    paymentMethod: "Phương thức thanh toán",
    paymentMethodBankTransfer: "Chuyển khoản",
    paymentMethodCash: "Tiền mặt",
    adminNote: "Ghi chú nội bộ",
    customerNote: "Ghi chú đơn hàng",
    emptyAdminNote: "Chưa có ghi chú",
    saveNote: "Lưu ghi chú",
    source: "Nguồn đơn",
    sources: {
      customer: "Đơn khách",
      admin: "Đơn Admin tạo",
      csa_round: "Đơn theo đợt CSA",
    } satisfies Record<StoreOrderSource, string>,
    csaBenefit: "Dùng điểm CSA",
    refresh: "Làm mới",
    share: "Chia sẻ",
    printOrder: "In đơn hàng",
    printDocument: "Mẫu in",
    orderSheet: "Phiếu đặt hàng",
    salesInvoice: "Hóa đơn bán hàng",
    invoiceShort: "Hóa đơn",
    printLanguage: "Ngôn ngữ in",
    print: "In",
    shareCopied: "Đã sao chép liên kết đơn hàng",
    shareOriginUnavailable: "Origin của trang bán hàng chưa được cấu hình đúng.",
    shareClipboardError: "Không thể sao chép liên kết đơn hàng. Hãy thử lại.",
    refreshList: "Làm mới",
    staleSnapshot:
      "Dữ liệu đang hiển thị chưa được làm mới. Các thao tác tạm khóa đến khi tải lại thành công.",
    conflictReloadRequired:
      "Đơn hàng hoặc nguồn tồn đã thay đổi. Hãy tải trạng thái mới trước khi tiếp tục.",
    detailLoading: "Đang tải chi tiết đơn hàng…",
    recipientTitle: "Người nhận và giao nhận",
    recipientName: "Họ tên người nhận",
    ward: "Phường/xã",
    province: "Tỉnh/thành phố",
    phone: "Số điện thoại",
    address: "Địa chỉ",
    productsTitle: "Sản phẩm",
    supplyingFarm: "Trang trại cung cấp",
    chooseFarm: "Chọn trang trại cung cấp.",
    chooseFarmPlaceholder: "Chọn trang trại",
    farmStock: "Còn {count}",
    farmIneligible: "Trang trại đã chọn không còn đáp ứng đủ số lượng. Vui lòng chọn lại.",
    farmUnavailable: "Trang trại đã chọn không còn khả dụng. Vui lòng chọn lại.",
    farmUnavailableOption: "Trang trại không còn khả dụng",
    noEligibleFarm: "Không có trang trại nào đáp ứng đủ số lượng sản phẩm này.",
    prepareInvalid: "Kiểm tra số lượng và trang trại của từng sản phẩm.",
    prepareQuantity: "Số lượng thực tế · {product}",
    prepareQuantityRange: "Nhập số nguyên từ 1 đến {max}.",
    prepareHint:
      "Chỉ được giảm số lượng so với khách đặt. Hết hẳn một sản phẩm thì hủy cả đơn. Đã chốt thì không sửa được nữa.",
    prepareChanges: "Thay đổi so với đơn khách đặt",
    prepareNoChanges: "Không có thay đổi số lượng.",
    prepareTotal: "Tổng tiền",
    orderedQuantity: "Đặt {ordered} → thực tế {current}",
    detailPaymentStatus: "Trạng thái thanh toán",
    paymentSummary: "Thanh toán",
    quantity: "Số lượng",
    quotaUsage: "Quyền lợi CSA: {quantity} sản phẩm · {units} lượt",
    cashUsage: "Tiền mặt: {quantity} sản phẩm",
    listedSubtotal: "Tiền hàng",
    quotaCovered: "Điểm CSA",
    cashSubtotal: "Tạm tính tiền mặt",
    deliveryDate: "Ngày giao",
    deliveryDateNew: "Ngày giao mới",
    deliveryDateInvalid: "Chọn ngày giao từ hôm nay trở đi.",
    deliveryDateUnchanged: "Ngày giao mới trùng ngày hiện tại.",
    sourceRound: "Đợt CSA",
    sourceOrder: "Đơn CSA",
    discount: "Giảm giá",
    discountCode: "Mã",
    shippingFee: "Phí giao hàng",
    shippingDiscount: "Lý do miễn phí giao hàng",
    timelineTitle: "Lịch sử xử lý",
    paymentReceivedAt: "Đã xác nhận thanh toán",
    reconciliationNote: "Ghi chú thanh toán",
    note: "Ghi chú thanh toán",
    paymentMethodRequired: "Hãy chọn phương thức thanh toán.",
    paymentConfirm:
      "Tôi xác nhận đã nhận đủ tiền. Phương thức thanh toán không sửa được sau khi lưu.",
    confirmedAt: "Xác nhận lúc",
    preparedAt: "Chốt số lượng lúc",
    shippingAt: "Bắt đầu giao lúc",
    deliveredAt: "Giao lúc",
    cancelledAt: "Hủy lúc",
    cancellationReason: "Lý do hủy",
    orderedTotal: "Tổng khách đặt",
    batchQuantity: "SL: {count}",
    actions: "Thao tác đơn hàng",
    actionLabels: {
      confirm: "Xác nhận đơn",
      prepare: "Chuẩn bị hàng",
      start_delivery: "Bắt đầu giao",
      deliver: "Xác nhận đã giao",
      record_payment: "Ghi nhận thanh toán",
      cancel: "Hủy đơn",
      change_delivery_date: "Đổi ngày giao",
    } satisfies Record<WorkflowAction, string>,
    actionTitles: {
      confirm: "Xác nhận đơn hàng",
      prepare: "Chốt số lượng và nguồn hàng",
      start_delivery: "Bắt đầu giao đơn hàng",
      deliver: "Xác nhận khách đã nhận hàng",
      record_payment: "Ghi nhận đã nhận đủ tiền",
      cancel: "Hủy đơn hàng",
      change_delivery_date: "Đổi ngày giao",
    } satisfies Record<WorkflowAction, string>,
    cancelRestocks: "Hàng đã xuất kho sẽ tự hoàn về đúng lô cũ.",
    cancelReason: "Lý do hủy",
    refundConfirm:
      "Tôi đã hoàn tiền cho khách. Đơn đã thu tiền chỉ hủy được khi xác nhận điều này; hệ thống không tự chuyển tiền.",
    deleteOrder: "Xóa đơn",
    deleteTitle: "Xóa đơn {code}?",
    deleteIntro:
      "Đơn sẽ biến mất khỏi danh sách đơn của khách và của admin, không xem lại hay khôi phục được.",
    deleteIntroReturns: "Lịch sử kho vẫn giữ dòng bán và ghi thêm dòng hoàn do xóa đơn.",
    deleteReturns: "Hàng trả về kho:",
    deleteReturn: "{quantity} {product} trả về lô {farm} {start} – {end}",
    deleteNoStock: "Kho không thay đổi.",
    deleting: "Đang xóa…",
    deleteCheckAgain: "Kiểm tra lại",
    deleteChecking: "Đang kiểm tra…",
    deleteUncertain: "Chưa rõ đơn đã được xóa chưa. Bấm Kiểm tra lại trước khi xóa tiếp.",
    deleteNotApplied: "Đơn chưa được xóa. Bạn có thể xóa lại.",
    deleteRecoveryUnavailable:
      "Không lưu được trạng thái xóa trong trình duyệt. Hãy bật quyền lưu trữ rồi thử lại.",
    deleteRecoveryReadFailed:
      "Không đọc được trạng thái xóa đã lưu. Hãy kiểm tra quyền lưu trữ của trình duyệt rồi bấm Kiểm tra lại.",
    deleteForbidden: "Chỉ xóa được đơn do admin tạo.",
    deleteRewarded: "Đơn đã được cộng điểm giới thiệu nên không xóa được.",
    deletePaid: "Đơn đã ghi nhận thanh toán nên không xóa được. Chỉ có thể hủy đơn.",
    deleteUnavailable: "Đơn này không còn xóa được.",
    deleted: "Đã xóa đơn {code}",
    cancelReasonRequired: "Hãy nhập lý do hủy.",
    actionTextTooLong: "Nội dung tối đa {max} ký tự.",
    actionTextInvalid: "Nội dung chứa ký tự không hợp lệ.",
    deliveredConfirm: "Tôi xác nhận khách đã nhận hàng.",
    mutationSuccess: "Đã cập nhật đơn hàng.",
    mutationRetired:
      "Chưa xác định được kết quả yêu cầu trước. Các thao tác cập nhật đơn đã bị khóa trong phiên này.",
    mutationUncertain:
      "Chưa xác định được kết quả. Nếu thử lại, hệ thống sẽ gửi lại đúng yêu cầu trước.",
    prepareUncertain:
      "Chưa xác định được kết quả chốt số lượng. Nếu thử lại, hệ thống sẽ gửi lại đúng yêu cầu trước.",
    prepareSubmitting: "Đang gửi yêu cầu chốt số lượng",
    mutationConfirmedReload: "Đã xác nhận thao tác. Hãy tải lại trạng thái đơn trước khi tiếp tục.",
    saving: "Đang xử lý…",
    cancelButton: "Đóng",
    retryRequest: "Thử lại yêu cầu trước",
    conflict:
      "Đơn hàng hoặc tồn kho đã thay đổi. Hãy làm mới và kiểm tra lựa chọn trước khi thử lại.",
    mixedFarmConflict:
      "Yêu cầu trước chọn nhiều trang trại cho cùng một sản phẩm. Hãy làm mới rồi chọn một trang trại cho mỗi sản phẩm.",
    changedIntentConflict:
      "Yêu cầu không khớp với thao tác đã gửi. Hãy tải lại đơn và kiểm tra lịch sử trước khi tiếp tục.",
    reloadAfterConflict: "Tải trạng thái mới",
    shippingDiscountReasons: {
      csa_round: "Giao hàng trong gói CSA",
      csa_companion_delivery: "Miễn phí giao kèm CSA",
      active_csa_with_csa_product: "Thành viên CSA mua sản phẩm CSA",
    },
    cancellationReasons: {
      reselection_expired: "Đã hết hạn chọn lại sản phẩm",
      buyer_cancelled: "Khách đã hủy đơn",
    },
    statuses: {
      pending_review: "Chờ xác nhận",
      preparing: "Đang chuẩn bị",
      pending_delivery: "Đã sẵn sàng",
      shipping: "Đang giao",
      delivered: "Đã giao · Chờ thanh toán",
      completed: "Hoàn thành",
      cancelled: "Đã hủy",
    } satisfies Record<StoreOrderStatus, string>,
    paymentStatuses: {
      not_required: "Không cần thu tiền",
      unconfirmed: "Chưa thu tiền",
      received: "Đã thu tiền",
      refunded: "Đã hoàn tiền",
    } satisfies Record<StorePaymentStatus, string>,
  },
  en: {
    title: "Store orders",
    back: "Store orders",
    createOrder: adminDictionaries.en.breadcrumb.createStoreOrder,
    duplicateOrder: "Duplicate order",
    search: "Search orders",
    searchPlaceholder: "Order code, recipient, or phone",
    searchButton: "Search",
    searching: "Searching…",
    orderStatus: "Status",
    paymentStatus: "Payment status",
    all: "All",
    loading: "Loading Store orders…",
    empty: "No matching Store orders.",
    noOrders: "No orders",
    emptyUserOrders: "This user has no orders.",
    userFilter: "Filtered by user",
    clearUserFilter: "Clear user filter",
    invalidUserFilter: "The user filter is invalid.",
    loadingUserFilter: "Loading user information…",
    userNotFound: "User not found.",
    orderColumn: "Order",
    reference: "Order code",
    recipient: "Recipient",
    total: "Amount due",
    placedAt: "Placed",
    overdue: "Past delivery date",
    paymentMethod: "Payment method",
    paymentMethodBankTransfer: "Bank transfer",
    paymentMethodCash: "Cash",
    adminNote: "Internal note",
    customerNote: "Order note",
    emptyAdminNote: "No notes yet",
    saveNote: "Save note",
    source: "Order source",
    sources: {
      customer: "Customer order",
      admin: "Admin-created order",
      csa_round: "CSA round order",
    } satisfies Record<StoreOrderSource, string>,
    csaBenefit: "CSA points",
    refresh: "Refresh",
    share: "Share",
    printOrder: "Print order",
    printDocument: "Document type",
    orderSheet: "Order sheet",
    salesInvoice: "Sales invoice",
    invoiceShort: "Invoice",
    printLanguage: "Print language",
    print: "Print",
    shareCopied: "Order link copied",
    shareOriginUnavailable: "The public storefront origin is not configured correctly.",
    shareClipboardError: "Couldn't copy the order link. Try again.",
    refreshList: "Refresh",
    staleSnapshot:
      "The displayed data has not been refreshed. Actions are locked until reloading succeeds.",
    conflictReloadRequired:
      "The order or inventory sources changed. Load the latest state before continuing.",
    detailLoading: "Loading order details…",
    recipientTitle: "Recipient & delivery",
    recipientName: "Recipient name",
    ward: "Ward/commune",
    province: "Province/city",
    phone: "Phone number",
    address: "Address",
    productsTitle: "Products",
    supplyingFarm: "Supplying farm",
    chooseFarm: "Select a supplying farm.",
    chooseFarmPlaceholder: "Select a farm",
    farmStock: "{count} available",
    farmIneligible: "The selected farm can no longer fulfill the quantity. Select another farm.",
    farmUnavailable: "The selected farm is no longer available. Select another farm.",
    farmUnavailableOption: "Farm no longer available",
    noEligibleFarm: "No farm can fulfill the required quantity for this product.",
    prepareInvalid: "Check the quantity and the supplying farm of each product.",
    prepareQuantity: "Actual quantity · {product}",
    prepareQuantityRange: "Enter a whole number from 1 to {max}.",
    prepareHint:
      "A quantity can only be lowered from what the customer ordered. If a product ran out, cancel the whole order. A prepared order cannot be edited.",
    prepareChanges: "Changes from the customer's order",
    prepareNoChanges: "No quantity changes.",
    prepareTotal: "Total",
    orderedQuantity: "Ordered {ordered} → actual {current}",
    detailPaymentStatus: "Payment status",
    paymentSummary: "Payment",
    quantity: "Quantity",
    quotaUsage: "CSA benefits: {quantity} items · {units} units",
    cashUsage: "Cash: {quantity} items",
    listedSubtotal: "Listed product value",
    quotaCovered: "CSA points",
    cashSubtotal: "Cash subtotal",
    deliveryDate: "Delivery date",
    deliveryDateNew: "New delivery date",
    deliveryDateInvalid: "Choose today or a later date.",
    deliveryDateUnchanged: "The new date is the same as the current one.",
    sourceRound: "CSA round",
    sourceOrder: "CSA order",
    discount: "Discount",
    discountCode: "Code",
    shippingFee: "Delivery fee",
    shippingDiscount: "Free-delivery reason",
    timelineTitle: "Order history",
    paymentReceivedAt: "Payment confirmed",
    reconciliationNote: "Payment note",
    note: "Payment note",
    paymentMethodRequired: "Select the payment method.",
    paymentConfirm:
      "I confirm the full amount was received. The payment method cannot be changed after saving.",
    confirmedAt: "Confirmed",
    preparedAt: "Quantities finalized",
    shippingAt: "Delivery started",
    deliveredAt: "Delivered",
    cancelledAt: "Cancelled",
    cancellationReason: "Cancellation reason",
    orderedTotal: "Total ordered",
    batchQuantity: "Qty: {count}",
    actions: "Order actions",
    actionLabels: {
      confirm: "Confirm order",
      prepare: "Prepare goods",
      start_delivery: "Start delivery",
      deliver: "Mark delivered",
      record_payment: "Record payment",
      cancel: "Cancel order",
      change_delivery_date: "Change delivery date",
    } satisfies Record<WorkflowAction, string>,
    actionTitles: {
      confirm: "Confirm the order",
      prepare: "Finalize quantities and sources",
      start_delivery: "Start delivering the order",
      deliver: "Confirm customer receipt",
      record_payment: "Record that the full payment was received",
      cancel: "Cancel order",
      change_delivery_date: "Change the delivery date",
    } satisfies Record<WorkflowAction, string>,
    cancelRestocks: "Stock already taken out returns to its original batches.",
    cancelReason: "Cancellation reason",
    refundConfirm:
      "I have refunded the customer. A paid order can only be cancelled with this confirmation; the system moves no money.",
    deleteOrder: "Delete order",
    deleteTitle: "Delete order {code}?",
    deleteIntro:
      "The order disappears from the customer's and the Admin's order lists and cannot be viewed or restored.",
    deleteIntroReturns: "Stock history keeps the sale and records a return for the deletion.",
    deleteReturns: "Stock returned:",
    deleteReturn: "{quantity} {product} back to batch {farm} {start} – {end}",
    deleteNoStock: "Stock does not change.",
    deleting: "Deleting…",
    deleteCheckAgain: "Check again",
    deleteChecking: "Checking…",
    deleteUncertain:
      "It is not yet known whether the order was deleted. Check again before deleting.",
    deleteNotApplied: "The order was not deleted. You can delete it again.",
    deleteRecoveryUnavailable:
      "Could not save the deletion status in this browser. Enable storage and try again.",
    deleteRecoveryReadFailed:
      "The saved deletion status could not be read. Check your browser storage settings and select Check again.",
    deleteForbidden: "Only orders created by an Admin can be deleted.",
    deleteRewarded: "Referral points were credited for this order, so it cannot be deleted.",
    deletePaid:
      "A payment was recorded for this order, so it cannot be deleted. It can only be cancelled.",
    deleteUnavailable: "This order can no longer be deleted.",
    deleted: "Deleted order {code}",
    cancelReasonRequired: "Enter a cancellation reason.",
    actionTextTooLong: "Enter at most {max} characters.",
    actionTextInvalid: "The text contains an unsupported character.",
    deliveredConfirm: "I confirm the customer received the order.",
    mutationSuccess: "Order updated.",
    mutationRetired:
      "The previous request is unconfirmed. Changes to this order are locked for this session.",
    mutationUncertain: "The result is unconfirmed. Retrying will send the same request.",
    prepareUncertain:
      "The result of finalizing quantities is unconfirmed. Retrying will send the same request.",
    prepareSubmitting: "Submitting quantities",
    mutationConfirmedReload: "The action is confirmed. Reload the order before continuing.",
    saving: "Processing…",
    cancelButton: "Close",
    retryRequest: "Retry previous request",
    conflict:
      "The order or inventory sources changed. The draft was kept; reload and review before retrying.",
    mixedFarmConflict:
      "The previous request selected multiple farms for one product. Reload and select one farm per product.",
    changedIntentConflict:
      "The request differs from the submitted action. Reload the order and review its history before continuing.",
    reloadAfterConflict: "Load latest state",
    shippingDiscountReasons: {
      csa_round: "Delivery included in CSA",
      csa_companion_delivery: "Free delivery with CSA",
      active_csa_with_csa_product: "CSA member purchasing a CSA product",
    },
    cancellationReasons: {
      reselection_expired: "Reselection deadline expired",
      buyer_cancelled: "Cancelled by the customer",
    },
    statuses: {
      pending_review: "Awaiting confirmation",
      preparing: "Preparing",
      pending_delivery: "Ready",
      shipping: "Out for delivery",
      delivered: "Delivered · Awaiting payment",
      completed: "Completed",
      cancelled: "Cancelled",
    } satisfies Record<StoreOrderStatus, string>,
    paymentStatuses: {
      not_required: "Nothing to collect",
      unconfirmed: "Not yet paid",
      received: "Paid",
      refunded: "Refunded",
    } satisfies Record<StorePaymentStatus, string>,
  },
} as const;

export function storeOrdersCopy(locale: AdminLocale) {
  return copy[locale];
}

export function storeOrderConflictMessage(code: string | undefined, locale: AdminLocale) {
  const labels = storeOrdersCopy(locale);
  if (code === "store_allocation_mixed_farm") return labels.mixedFarmConflict;
  if (code === "store_idempotency_conflict") return labels.changedIntentConflict;
  return labels.conflict;
}

export function storeOrderStatusLabel(status: StoreOrderStatus, locale: AdminLocale) {
  return storeOrdersCopy(locale).statuses[status];
}

export function storeOrderActionLabel(action: WorkflowAction, locale: AdminLocale) {
  return storeOrdersCopy(locale).actionLabels[action];
}

export function storeOrderActionTitle(action: WorkflowAction, locale: AdminLocale) {
  return storeOrdersCopy(locale).actionTitles[action];
}

export function storePaymentMethodLabel(method: StorePaymentMethod, locale: AdminLocale) {
  const c = copy[locale];
  return method === "cash" ? c.paymentMethodCash : c.paymentMethodBankTransfer;
}

function translatedReason(reasons: Record<string, string>, reason: string): string {
  return Object.prototype.hasOwnProperty.call(reasons, reason) ? reasons[reason] : reason;
}

export function storeShippingDiscountReason(reason: string, locale: AdminLocale) {
  const reasons = copy[locale].shippingDiscountReasons as Record<string, string>;
  return translatedReason(reasons, reason);
}

export function storeCancellationReason(reason: string, locale: AdminLocale) {
  const reasons = copy[locale].cancellationReasons as Record<string, string>;
  return translatedReason(reasons, reason);
}
