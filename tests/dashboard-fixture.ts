export function snapshot() {
  const round = {
    id: "beb63ea3-b053-4f90-83e5-7a7e03906385",
    name: "Harvest",
    status: "open",
    opens_at: "2026-01-02T09:00:00+07:00",
    closes_at: "2026-01-10T18:00:00+07:00",
    delivery_date: "2026-01-11",
    progress: null,
  };
  return {
    as_of: "2026-01-06T18:00:00Z",
    today: "2026-01-07",
    orders: {
      today_count: 18,
      pending_review: 5,
      preparing: 4,
      pending_delivery: 3,
      shipping: 6,
      delivered_unconfirmed: 2,
      overdue: 1,
    },
    receipts: {
      today_total_vnd: "9007199254740993",
      days: Array.from({ length: 7 }, (_, i) => ({
        date: "2026-01-0" + (i + 1),
        store_vnd: i === 6 ? "9007199254740992" : "10",
        csa_vnd: "1",
        store_refund_vnd: "0",
      })),
    },
    csa: { active: 32, scheduled: 2, frozen: 1, purchase_pending_approval: 3, rounds: [round] },
    users: { total: 101 },
    stock: {
      pending_supply_requests: 3,
      out_of_stock_products: [
        {
          product_id: "236228ae-25e1-4b72-87e1-cd326885d132",
          name: "Ginger",
          sale_mode: "weight",
          unit_label: "kg",
          sellable: 0,
        },
      ],
    },
  };
}
