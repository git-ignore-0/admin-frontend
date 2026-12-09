import type { AdminLocale } from "@/lib/admin-i18n";

export function commerceWeightCopy(locale: AdminLocale) {
  return locale === "vi"
    ? {
        saleMode: "Kiểu bán",
        unit: "Theo phần",
        weight: "Theo cân",
        price: "Giá mỗi kg",
        minimum: "Khối lượng đặt tối thiểu (kg)",
        quantity: "Khối lượng (kg)",
        quantityError: "Nhập khối lượng hợp lệ bằng kg, tối đa 3 chữ số thập phân.",
        example: "Ví dụ 0,535 kg",
        prepareRange: "Nhập khối lượng từ 0,001 đến {max} kg, tối đa 3 chữ số thập phân.",
        supply: "Khối lượng cung ứng (kg)",
        range: "Tối thiểu {min} · Có thể đặt tới {max}",
        belowMinimum: "Còn {available}, dưới mức mua tối thiểu {min}.",
        featureDisabled: "Chưa bật bán theo cân.",
      }
    : {
        saleMode: "Sale mode",
        unit: "By unit",
        weight: "By weight",
        price: "Price per kg",
        minimum: "Minimum order weight (kg)",
        quantity: "Weight (kg)",
        quantityError: "Enter a valid weight in kg with up to 3 decimal places.",
        example: "For example, 0.535 kg",
        prepareRange: "Enter a weight from 0.001 to {max} kg with up to 3 decimal places.",
        supply: "Supply weight (kg)",
        range: "Minimum {min} · Order up to {max}",
        belowMinimum: "{available} available, below the {min} minimum.",
        featureDisabled: "Sales by weight are currently disabled.",
      };
}
