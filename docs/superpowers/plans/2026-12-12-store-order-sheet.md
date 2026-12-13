# Phiếu đặt hàng cho trang trại — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cho phép Admin in yêu cầu chuẩn bị hàng theo số lượng khách đặt ở mọi trạng thái, cùng nơi in hóa đơn bán hàng theo số lượng thực tế.

**Architecture:** Một cửa sổ in, hai mẫu tài liệu độc lập. Dùng chi tiết đơn hiện có, một ngôn ngữ cho bản xem trước và chỉ gắn mẫu đang chọn vào DOM. Backend tiếp tục sở hữu số lượng, giá và trạng thái.

**Tech Stack:** Admin Next.js, React, TypeScript, Mantine 8, TanStack Query, Vitest, pnpm 9.15.9. Chạy lệnh từ `admin-frontend/`.

**Spec:** [Phương án 3 và quy tắc in](#phuong-an-3) bên dưới, theo xác nhận ngày 12/12/2026. Mốc kiểm tra Admin `74fb225`, Backend `e9fb11d`.

## Global Constraints

<a id="phuong-an-3"></a>

### Phương án 3

```text
┌───────────────────────────────────────────────────┐
│  Phiếu đặt hàng     Hóa đơn bán hàng           ×  │
│  ━━━━━━━━━━━━━━                                   │
├───────────────────────────────────────────────────┤
│  PHIẾU ĐẶT HÀNG                          [Logo]   │
│  Mã đơn hàng   SO261212AB123                      │
│                                                   │
│  STT   Sản phẩm                         Số lượng  │
│   1    Cà chua                             10 kg  │
│   2    Rau muống                           10 bó  │
│   3    Cà rốt                         3 × 0,5 kg  │
├───────────────────────────────────────────────────┤
│  [Tiếng Việt | English]                  [🖨 In]  │
└───────────────────────────────────────────────────┘
```

- Một nút **In đơn hàng / Print order** ở mỗi điểm vào hiện có. Không có tiêu đề popup hiển thị. Tài liệu vẫn có tiêu đề, logo và đúng mã `reference_code`.
- Header và footer cố định, chỉ phần giữa cuộn. Tab gạch chân theo theme. Màn hình hẹp dùng **Hóa đơn / Invoice** cho nhãn dài, giữ tên truy cập đầy đủ. Không thêm nút Đóng.
- Ngôn ngữ mặc định theo Admin mỗi lần mở. Đổi ngôn ngữ chỉ đổi bản in. Giữ ngôn ngữ khi đổi tab, đưa vùng cuộn về đầu khi đổi loại phiếu. Không ghi cookie hay tùy chọn toàn cục.
- Mọi đơn mà Admin được xem đều có Phiếu đặt hàng, kể cả đơn đã hủy. Tạm khóa thao tác khi đang tải hoặc ghi theo cơ chế sẵn có. Không thêm điều kiện thanh toán hoặc phân quyền mới.
- Mặc định vào hóa đơn nếu đủ điều kiện, còn lại vào phiếu. Tab hóa đơn vẫn hiện nhưng bị khóa nếu không đủ điều kiện. Dùng đúng dữ liệu chi tiết khi mở, kể cả khi trạng thái trên danh sách đã cũ.

| Trạng thái                                       | Phiếu đặt hàng | Hóa đơn | Mở mặc định |
| ------------------------------------------------ | -------------- | ------- | ----------- |
| Chờ xác nhận                                     | Có             | Khóa    | Phiếu       |
| Đang chuẩn bị                                    | Có             | Khóa    | Phiếu       |
| Đã sẵn sàng                                      | Có             | Có      | Hóa đơn     |
| Đang giao                                        | Có             | Có      | Hóa đơn     |
| Đã giao                                          | Có             | Có      | Hóa đơn     |
| Hoàn thành                                       | Có             | Có      | Hóa đơn     |
| Hủy trước khi chốt, thiếu hoặc sai `prepared_at` | Có             | Khóa    | Phiếu       |
| Hủy sau khi chốt, `prepared_at` hợp lệ           | Có             | Có      | Hóa đơn     |

- Phiếu chỉ có nhận diện, mã đơn và bảng STT, tên, số lượng kèm đơn vị. Không có thông tin khách, liên hệ, địa chỉ, ghi chú, giá, phí, giảm giá, điểm CSA, tổng tiền, QR, cột thực tế, chữ ký hay chân trang có tiền. Không gom đơn hoặc chia theo trang trại.
- Đơn đã hủy dùng cùng mẫu tối giản. Không thêm cảnh báo riêng trên popup hay bản in.
- Không đổi dữ liệu lưu, API, BFF, DB, luật chốt hàng, tài khoản ngân hàng, thao tác kho, điểm CSA hay định dạng hóa đơn bán hàng.

## Review Focus

1. Khách đặt 10 kg, Admin chốt 8 kg. Phiếu vẫn 10 kg, hóa đơn 8 kg, cả hai cùng mã.
2. Ba gói 0,5 kg phải in rõ số gói và quy cách. Không in 3 kg hoặc làm mất thông tin đóng gói.
3. Hủy trước và sau chốt, đơn Admin nhập trực tiếp Đã giao và đơn CSA có phần tiền mặt bằng 0 đều chọn đúng mẫu.
4. Từ hóa đơn sang phiếu, không còn dữ liệu khách hay QR trong DOM in, không chờ tải địa chỉ để in phiếu.
5. Đổi tab, đổi ngôn ngữ, đóng và mở đơn khác, lỗi tải đơn hoặc phiên hết hạn không được làm in nhầm đơn.

---

## Bản đồ module

| Module             | File                                                                                    | Trách nhiệm                                                                                               |
| ------------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Điều kiện in       | `lib/store-orders.ts`                                                                   | Đổi tên hàm hiện có thành `canPrintStoreInvoice` khi chuyển cả hai nơi gọi. Giữ nguyên điều kiện hóa đơn. |
| Trình bày dữ liệu  | `lib/store-order-invoice.ts`                                                            | Dùng chung cách chọn tên, đơn vị và fallback. Bổ sung nhãn phiếu và định dạng số lượng đặt.               |
| Mẫu phiếu mới      | `components/store-order-sheet.tsx`                                                      | Chỉ nhận mã đơn và dòng hàng đã chọn lọc, dựng bảng riêng.                                                |
| Hóa đơn hiện tại   | `components/store-order-invoice.tsx`                                                    | Dùng helper tên và đơn vị chung. Giữ `quantity`, tiền, địa chỉ, QR, điện thoại và chân trang.             |
| Cửa sổ in          | `components/store-order-invoice-dialog.tsx` → `components/store-order-print-dialog.tsx` | Một nơi quản lý tài liệu, ngôn ngữ, trạng thái sẵn sàng, focus, cuộn và in.                               |
| Giao diện và dịch  | `components/store-order-invoice.module.css`, `lib/store-orders-copy.ts`                 | Dùng lại style tài liệu, bổ sung bố cục tabs, footer và nhãn UI hai ngôn ngữ.                             |
| Điểm vào           | `components/store-order-list.tsx`, `components/store-order-detail.tsx`                  | Cho mọi trạng thái mở cửa sổ. Giữ kiểm soát tải, ghi và quyền truy cập.                                   |
| Kiểm thử, tài liệu | `tests/`, `docs/admin-frontend.md`                                                      | Kiểm tra dữ liệu, thao tác, hồi quy và cập nhật quy tắc in trong mục Store orders.                        |

Dùng nguyên `lib/types.ts`, `lib/commerce-quantity.ts`, `lib/numeric-input.ts`, `components/use-store-order-list-dialog.ts`, `lib/use-administrative-unit-names.ts`, `components/overlay-layout.module.css` và `app/globals.css`. Giữ tên portal `store-order-invoice-portal` vì CSS in toàn trang dựa vào tên này. Chỉ thay đổi các file trên nếu kiểm thử chứng minh có thiếu sót. Không sửa Backend, website, Farmer Web hoặc Flarum.

### Task 1 — Dữ liệu và mẫu Phiếu đặt hàng

**Files** — tạo `components/store-order-sheet.tsx`, `tests/store-order-sheet.test.tsx`. Sửa `lib/store-order-invoice.ts`, `components/store-order-invoice.tsx`, `components/store-order-invoice.module.css` nếu cần.

**Interfaces** — dùng `StoreOrderLine`, `StoreOrder`, `AdminLocale`. Tạo `productPrintLabels(line: StoreOrderLine, locale: AdminLocale): { name: string; unit: string }`, `buildOrderSheet(order: StoreOrder, locale: AdminLocale): OrderSheetData`. Kiểu `OrderSheetData` chỉ gồm `referenceCode: string` và `rows: { id: string; name: string; quantity: string }[]`. Mẫu `StoreOrderSheet({ data, locale }: { data: OrderSheetData; locale: AdminLocale })`.

- [x] 1. Viết test từ `storeOrderFixture`. Kiểm tra cấu trúc chính xác của dữ liệu phiếu, không truyền nguyên đơn vào mẫu. Với `ordered_quantity=10000`, `quantity=8000`, mode weight, kỳ vọng `10 kg`; với 1250 g kỳ vọng `1,25 kg` và `1.25 kg`. Dòng thanh toán hoàn toàn bằng CSA vẫn giữ đủ số lượng.
- [x] 2. Kiểm tra 10 đơn vị quy cách `1.000` in `10 bó`, 3 đơn vị quy cách `0.500` in `3 × 0,5 kg` hoặc `3 × 0.5 kg`. Kiểm tra tên và đơn vị thiếu bản dịch hoặc map rỗng, mã đơn và thứ tự dòng. Với đơn có QR, voucher và địa chỉ, xác nhận bảng chỉ có ba cột, không có chi tiết thanh toán hoặc khách.
- [x] 3. Chạy `pnpm exec vitest run tests/store-order-sheet.test.tsx`, xác nhận thiếu mẫu hoặc helper mới.
- [x] 4. Trong helper chung dùng `line.names?.[locale] || line.name` và `line.unit_labels?.[locale] || line.unit_label`. Dùng `formatCommerceQuantity(line.ordered_quantity, line.sale_mode, locale)`. Hàng cân đã trả về kg. Hàng theo đơn vị dùng `formatDecimalInput(line.unit_size)`, bỏ hệ số 1, đổi dấu thập phân cho tiếng Việt. Không tự thêm hậu tố tiếng Anh, dùng nhãn danh mục đã lưu. Thay hai biểu thức chọn bản dịch trên hóa đơn bằng helper chung.
- [x] 5. Dựng `article lang`, logo, tiêu đề Phiếu đặt hàng / Order Sheet, Mã đơn hàng / Order number, STT / No., Sản phẩm / Product, Số lượng / Quantity. Dùng bảng HTML có `thead`, căn phải số lượng, cho tên dài xuống dòng. Tận dụng style của hóa đơn. Không rẽ nhánh ẩn từng trường tài chính bằng CSS.
- [x] 6. Chạy `pnpm exec vitest run tests/store-order-sheet.test.tsx tests/store-order-invoice.test.tsx`. Cả hai mẫu phải qua.
- [ ] 7. Mốc commit khi được yêu cầu — `Add bilingual farm order sheets using original quantities`.

### Task 2 — Popup phương án 3 và điều kiện in

**Files** — đổi tên file dialog như bảng trên. Sửa `lib/store-orders.ts`, `lib/store-orders-copy.ts`, `components/store-order-invoice.module.css`, `components/store-order-list.tsx`, `components/store-order-detail.tsx`, `tests/store-orders-domain.test.ts`, `tests/store-order-invoice.test.tsx`, `tests/store-orders-list.test.tsx`, `tests/store-orders-detail.test.tsx`.

**Interfaces** — `canPrintStoreInvoice(order: Pick<StoreOrder, "status" | "prepared_at">): boolean`. `StoreOrderPrintDialog({order, opener, onClose})` giữ nguyên kiểu props hiện tại. `StoreOrderPrintButton` giữ API. Loại tài liệu nội bộ `"sheet" | "invoice"`.

- [x] 1. Giữ test điều kiện cũ dưới tên mới, thêm ca hủy có timestamp sai. Viết test popup theo tám dòng trạng thái, kiểm tra tab mặc định, tab bị khóa, không mở bằng bàn phím khi bị khóa. Sửa fixture test hóa đơn đang mặc định `pending_review` thành đơn đủ điều kiện để các test địa chỉ tiếp tục đo đúng hành vi.
- [x] 2. Test hai điểm vào, thay nhãn Print invoice thành Print order. Kiểm tra đơn chờ xác nhận mở được ở cả hai, đơn đã giao mặc định vào hóa đơn. Giữ test tải đúng một chi tiết từ menu, chặn mở trùng, lỗi tải, Esc và trả focus. Mô phỏng danh sách và chi tiết khác trạng thái, dùng trạng thái từ chi tiết.
- [x] 3. Test đổi ngôn ngữ rồi đổi tab trên cùng đơn 10 → 8 kg, xác nhận đúng mã, số lượng, giữ ngôn ngữ, cuộn về đầu. Kiểm tra không còn ảnh QR, bảng tiền hay địa chỉ khi sang phiếu. Với địa chỉ đang chờ, phiếu in được ngay. Mở đơn khác phải reset. Kiểm tra một lần nhấn gọi `window.print()` đúng một lần.
- [x] 4. Chạy `pnpm exec vitest run tests/store-orders-domain.test.ts tests/store-order-invoice.test.tsx tests/store-orders-list.test.tsx tests/store-orders-detail.test.tsx`. Xác nhận các ca mới thất bại do nút bị khóa hoặc thiếu tabs.
- [x] 5. Đổi tên helper và dialog cùng các import. Bỏ chặn theo trạng thái ở hai nút mở, giữ `actionBusy` và các chốt tải hiện tại. Thay `printInvoice` bằng `printOrder`, `invoiceLanguage` bằng `printLanguage`. Dùng `t.common.vietnamese`, `t.common.english`. UI theo ngôn ngữ Admin, tài liệu theo lựa chọn riêng.
- [x] 6. Dùng Mantine Tabs có điều khiển, `aria-label` cho dialog và tablist, nút × có tên truy cập. Không có tiêu đề hiển thị. Đặt tabs và × trong header, switch nhỏ bên trái và nút In bên phải footer. Dùng layout hiện tại, `noPrint` cho cả header và footer. Chỉ một vùng cuộn trong body. Trên chiều cao rất thấp, đảm bảo người dùng vẫn cuộn tới được nội dung và nút In.
- [x] 7. Chọn mặc định theo helper. Khóa tab và kiểm tra lại trước khi render hóa đơn nếu trạng thái đổi. Chỉ mount panel đang chọn, đặt `keepMounted={false}`. Giữ focus trap, Esc, khôi phục focus và portal cũ. Dùng ref body để reset cuộn. Dùng `useAdministrativeUnitNames` với cả hai mã là `null` khi ở phiếu, chỉ áp dụng loading khi in hóa đơn. Không tạo endpoint hay gọi lại chi tiết khi đổi tab.
- [x] 8. Chạy lại lệnh bước 4 cùng `tests/store-order-sheet.test.tsx`. Kiểm tra không còn import cũ bằng `rg 'StoreOrderInvoiceDialog|canPrintStoreOrder|printInvoice|invoiceLanguage' components lib tests`.
- [ ] 9. Mốc commit khi được yêu cầu — `Offer order sheets and invoices from one print dialog at every order status`.

### Task 3 — Nghiệm thu và tài liệu

**Files** — `docs/admin-frontend.md`, kiểm tra lại các file task 1 và 2.

- [x] 1. Cập nhật mục Store orders mô tả hai loại tài liệu, điều kiện in và nguồn số lượng. Sửa mô tả cũ nói hóa đơn in mã voucher, vì hóa đơn hiện chỉ in số tiền giảm.
- [x] 2. Chạy `pnpm exec vitest run tests/store-order*.test.* tests/phone-number.test.ts`, `pnpm run typecheck`, `pnpm exec eslint components/store-order-{list,detail,invoice,sheet,print-dialog}.tsx lib/store-{orders,orders-copy,order-invoice}.ts tests/store-order*.test.*`, `git diff --check`. Kỳ vọng không có lỗi. Kiểm tra Prettier cả file mới.
- [ ] 3. Người dùng nghiệm thu trên desktop và mobile theo quy định workspace. Kiểm tra popup hẹp 360 px, zoom 200%, đơn dài, đóng bằng × và Esc. Xem trước A4 và lưu PDF của phiếu ngắn, dài, hóa đơn có QR và đơn hủy. Kiểm tra không có trang trắng, mất dòng, lộ điều khiển, dữ liệu khách hay QR trên phiếu. Xác nhận hóa đơn vẫn có QR khi đủ điều kiện và không có dòng tổng thừa.
- [ ] 4. Báo kết quả thử, phần chưa kiểm tra và CI. Mốc commit tài liệu khi được yêu cầu — `Document order sheet and invoice printing rules`. Không tự push hay deploy.
