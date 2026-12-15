const key = "77777777-7777-4777-8777-777777777777";

export const farmId = "11111111-1111-4111-8111-111111111111";
export const productId = "22222222-2222-4222-8222-222222222222";
export const batchId = "33333333-3333-4333-8333-333333333333";
export const product = {
  id: productId,
  sku: "RAU-01",
  name_vi: "Cải ngọt",
  name_en: "Choy sum",
  sale_mode: "unit",
  unit_label_vi: "bó",
  unit_label_en: "bunch",
};
export const farm = { id: farmId, name_vi: "Trang trại A", name_en: "Farm A" };
export const historyEntry = {
  id: `damaged:${key}`,
  type: "damaged",
  occurred_at: "2026-12-04T03:00:00+00:00",
  quantity: -3,
  product,
  farm,
  batch: {
    id: batchId,
    start_date: "2026-12-01",
    end_date: "2026-12-07",
    sale_mode: "unit",
    unit_label_vi: "bó",
    unit_label_en: "bunch",
  },
  order: null,
  reason: "Dập",
  actor: { id: key, name: "Lan" },
};
export const numbers = {
  opening: 0,
  received: 15,
  sold: 4,
  returned: 0,
  expired: 5,
  cancelled: 0,
  damaged: 1,
  lost: 0,
  closing: 5,
};
export const unit = {
  sale_mode: "unit",
  unit_size: "1.000",
  unit_label_vi: "bó",
  unit_label_en: "bunch",
};
export const ledgerRow = {
  unit,
  product,
  ...numbers,
  waste_rate: 0.4,
  reserved: 0,
  sellable: 5,
};
export const summary = { high_waste: 1 };
export const ledgerMeta = { page: 1, page_size: 30, total: 1, high_waste_rate: 0.15, summary };
