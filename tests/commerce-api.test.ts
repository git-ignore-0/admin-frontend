import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  deleteStoreProductImage,
  getStoreProduct,
  getStoreProductCreation,
  transitionStoreProduct,
  listStoreCategories,
  listStoreProducts,
  saveStoreProduct,
} from "@/lib/commerce-api";
import { fromLegacyPackageItems, toLegacyPackageItems } from "@/lib/membership-catalog-adapter";
import {
  buildCategoryOptions,
  categoryDescendantIds,
  categoryTreeRows,
} from "@/lib/store-categories";
import type { StoreCategory } from "@/lib/types";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => fetchMock.mockReset());

const productId = "24803641-2dce-4cac-8fc4-91e55f03e95f";
const categoryId = "87703641-2dce-4cac-8fc4-91e55f03e95f";
const productResponse = {
  version: 1,
  sale_mode: "unit",
  price_basis_quantity: 1,
  min_order_quantity: 1,
  id: productId,
  category_id: categoryId,
  category_slug: "rau",
  sku: "RAU-1",
  slug: "rau-1",
  status: "draft",
  unit_size: "0.500",
  unit_label_vi: "kg",
  unit_label_en: "kg",
  retail_price_vnd: "9007199254740993",
  csa_quota_group_id: null,
  csa_quota_group: null,
  csa_quota_cost: 0,
  primary_image_id: null,
  primary_image: null,
  created_at: "2026-11-26T00:00:00Z",
  updated_at: "2026-11-26T00:00:00Z",
  translations: [{ locale: "vi", name: "Rau", description: "", short_description: "" }],
};
const capability = { allowed: true, reasons: [] };
const capabilities = { edit_identity: capability, edit_csa: capability, delete: capability };

describe("Product subtitle contract", () => {
  it.each([undefined, "", "Dòng phụ"])(
    "preserves submitted subtitle %# in PATCH",
    async (subtitle) => {
      const translation = {
        ...productResponse.translations[0],
        locale: "vi" as const,
        ...(subtitle === undefined ? {} : { subtitle }),
      };
      fetchMock.mockResolvedValueOnce(
        Response.json({ data: { ...productResponse, capabilities } }),
      );
      await saveStoreProduct({ version: 1, translations: [translation] }, productId);
      const [, init] = fetchMock.mock.calls[0];
      expect(init.method).toBe("PATCH");
      expect(JSON.parse(init.body).translations).toEqual([translation]);
    },
  );

  it.each([undefined, "", "Canh tác tự nhiên", "😀".repeat(150)])(
    "reads valid subtitle %#",
    async (subtitle) => {
      const translation = {
        ...productResponse.translations[0],
        ...(subtitle === undefined ? {} : { subtitle }),
      };
      const detail = { ...productResponse, translations: [translation], capabilities };
      fetchMock.mockResolvedValueOnce(Response.json({ data: detail }));
      await expect(getStoreProduct(productId)).resolves.toEqual(detail);
    },
  );

  it.each([null, 42, {}, "á".repeat(151), "😀".repeat(151)])(
    "rejects invalid subtitle %#",
    async (subtitle) => {
      fetchMock.mockResolvedValueOnce(
        Response.json({
          data: {
            ...productResponse,
            capabilities,
            translations: [{ ...productResponse.translations[0], subtitle }],
          },
        }),
      );
      await expect(getStoreProduct(productId)).rejects.toThrow("invalid_response");
    },
  );
});

describe("Product sale mode contract", () => {
  it("preserves the sale mode conflict code from the existing API envelope", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ errors: [{ code: "product_sale_mode_locked" }] }, { status: 409 }),
    );
    await expect(
      saveStoreProduct(
        { version: 3, sale_mode: "weight", retail_price_vnd: "120000", min_order_quantity: 200 },
        productId,
      ),
    ).rejects.toMatchObject({ message: "product_sale_mode_locked", status: 409 });
  });
  it.each([
    null,
    { allowed: "true", reasons: [] },
    { allowed: true, reasons: null },
    { allowed: false, reasons: [{ code: "unknown" }] },
    { allowed: false, reasons: [{ code: "csa_quota", id: 12 }] },
  ])("rejects malformed edit_sale_mode capability %#", async (edit_sale_mode) => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        data: { ...productResponse, capabilities: { ...capabilities, edit_sale_mode } },
      }),
    );
    await expect(getStoreProduct(productId)).rejects.toThrow("invalid_response");
  });

  it.each([
    "stock_batch",
    "legacy_supply",
    "store_order",
    "csa_hold",
    "csa_history",
    "csa_quota",
    "pending_supply_request",
  ])("accepts the %s sale mode reason", async (code) => {
    const detail = {
      ...productResponse,
      capabilities: {
        ...capabilities,
        edit_sale_mode: { allowed: false, reasons: [{ code, id: categoryId, label: "Reference" }] },
      },
    };
    fetchMock.mockResolvedValueOnce(Response.json({ data: detail }));
    await expect(getStoreProduct(productId)).resolves.toEqual(detail);
  });

  it("keeps details readable when the new capability is missing", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: { ...productResponse, capabilities } }));
    const detail = await getStoreProduct(productId);
    expect(detail.capabilities).not.toHaveProperty("edit_sale_mode");
  });

  it.each(["unit", "weight"] as const)(
    "sends the %s conversion through PATCH with contract v2",
    async (mode) => {
      const configuration =
        mode === "weight"
          ? { sale_mode: mode, min_order_quantity: 200 }
          : { sale_mode: mode, unit_size: "500.000", unit_label_vi: "g", unit_label_en: "g" };
      const payload = { ...configuration, retail_price_vnd: "120000", version: 3 };
      const detail = {
        ...productResponse,
        ...configuration,
        version: 4,
        retail_price_vnd: "120000",
        unit_size: mode === "weight" ? "1.000" : "500.000",
        min_order_quantity: mode === "weight" ? 200 : 1,
        price_basis_quantity: mode === "weight" ? 1000 : 1,
        capabilities: { ...capabilities, edit_sale_mode: capability },
      };
      fetchMock.mockResolvedValueOnce(Response.json({ data: detail }));
      await expect(saveStoreProduct(payload, productId)).resolves.toMatchObject({
        version: 4,
        sale_mode: mode,
      });
      expect(fetchMock.mock.calls[0][0]).toBe(`/api/backend/admin/store-products/${productId}`);
      const init = fetchMock.mock.calls[0][1];
      expect(init.method).toBe("PATCH");
      expect(new Headers(init.headers).get("X-NFV-Commerce-Contract")).toBe("2");
      expect(JSON.parse(init.body)).toEqual(payload);
      if (mode === "unit") expect(JSON.parse(init.body)).not.toHaveProperty("min_order_quantity");
    },
  );

  const quota = { id: categoryId, name: "Rau", translations: [] };
  const unitConversion = {
    version: 3,
    sale_mode: "unit" as const,
    retail_price_vnd: "9007199254740993",
    unit_size: "0.5",
    unit_label_vi: "kg",
    unit_label_en: "kg",
    csa_quota_group_id: quota.id,
    csa_quota_cost: 0.25,
  };
  const convertedUnit = {
    ...productResponse,
    version: 4,
    csa_quota_group_id: quota.id,
    csa_quota_group: quota,
    csa_quota_cost: 0.25,
    capabilities,
  };

  it("confirms a unit conversion with CSA and normalized unit size", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: convertedUnit }));
    await expect(saveStoreProduct(unitConversion, productId)).resolves.toMatchObject(convertedUnit);
  });

  it.each([
    ["version", { version: 5 }],
    ["price", { retail_price_vnd: "9007199254740992" }],
    ["size", { unit_size: "0.750" }],
    ["Vietnamese unit label", { unit_label_vi: "gói" }],
    ["English unit label", { unit_label_en: "pack" }],
    [
      "CSA quota group",
      {
        csa_quota_group_id: productId,
        csa_quota_group: { ...quota, id: productId },
      },
    ],
    ["CSA cost", { csa_quota_cost: 2 }],
  ] as const)("rejects a conversion response with a different %s", async (_field, overrides) => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: { ...convertedUnit, ...overrides } }));
    await expect(saveStoreProduct(unitConversion, productId)).rejects.toThrow("invalid_response");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["sale mode", productResponse],
    [
      "minimum",
      {
        ...productResponse,
        sale_mode: "weight",
        unit_size: "1.000",
        price_basis_quantity: 1000,
        min_order_quantity: 350,
      },
    ],
  ] as const)(
    "rejects a weight conversion response with a different %s",
    async (_field, response) => {
      fetchMock.mockResolvedValueOnce(
        Response.json({ data: { ...response, version: 4, capabilities } }),
      );
      await expect(
        saveStoreProduct(
          {
            version: 3,
            sale_mode: "weight",
            retail_price_vnd: productResponse.retail_price_vnd,
            min_order_quantity: 200,
          },
          productId,
        ),
      ).rejects.toThrow("invalid_response");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );
});

describe("Commerce API and compatibility adapter", () => {
  it("accepts an empty unpaginated category response", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: [] }));
    await expect(listStoreCategories()).resolves.toEqual([]);
  });

  it("rejects an object in place of an unpaginated category list", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: {} }));
    await expect(listStoreCategories()).rejects.toThrow("invalid_response");
  });

  it("rejects a malformed category record in an unpaginated response", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: [null] }));
    await expect(listStoreCategories()).rejects.toThrow("invalid_response");
  });

  it("rejects v2 products missing the sale mode or the current order bounds", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        data: {
          ...productResponse,
          capabilities,
          unit_size: "1.000",
          sale_mode: undefined,
          price_basis_quantity: 1000,
          min_order_quantity: 500,
        },
      }),
    );
    await expect(getStoreProduct(productId)).rejects.toThrow("invalid_response");

    fetchMock.mockResolvedValueOnce(
      Response.json({
        data: [
          {
            ...productResponse,
            status: "active",
            sale_mode: "unit",
            price_basis_quantity: 1,
            min_order_quantity: 1,
          },
        ],
        meta: { page: 1, page_size: 30, total: 1 },
      }),
    );
    await expect(listStoreProducts({ order_kind: "new" })).rejects.toThrow("invalid_response");
  });

  it("rejects a product save without an identifier", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: {} }, { status: 201 }));
    const payload = {
      sku: "RAU-1",
      category_id: "category",
      unit_size: "0.500",
      unit_label_vi: "kg",
      unit_label_en: "kg",
      retail_price_vnd: "1000",
      csa_quota_group_id: null,
      csa_quota_cost: 0,
      primary_image_id: null,
      translations: [],
    };
    await expect(saveStoreProduct(payload)).rejects.toThrow("invalid_response");
  });

  it("recognizes a committed Product creation whose Product was subsequently deleted", async () => {
    const key = "7b4950c1-940f-4279-b0c2-f56b17d9ff0c";
    const envelope = {
      data: null,
      meta: {
        action_receipt: { action: "create_product", resource_id: productId, idempotency_key: key },
      },
    };
    fetchMock
      .mockResolvedValueOnce(Response.json(envelope))
      .mockResolvedValueOnce(Response.json(envelope));
    await expect(saveStoreProduct({ sku: "RAU-1", idempotency_key: key })).resolves.toEqual({
      id: productId,
      removed: true,
    });
    await expect(getStoreProductCreation(key)).resolves.toEqual({ id: productId, removed: true });
    expect(fetchMock.mock.calls[1][0]).toBe(
      `/api/backend/admin/store-products?creation_key=${key}`,
    );
    expect(fetchMock.mock.calls[1][1].method).toBeUndefined();
  });

  it("serializes product filters through the existing same-origin BFF", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ data: [], meta: { page: 2, page_size: 30, total: 0 } }),
    );
    await listStoreProducts({ page: 2, search: "rau", status: "discontinued", csa_eligible: true });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/backend/admin/store-products?page=2&search=rau&status=discontinued&csa_eligible=true",
    );
  });

  it("verifies only the requested products against a complete order catalog response", async () => {
    const query = { order_kind: "new", product_ids: [productId, categoryId] } as const;
    const valid = {
      data: [
        {
          ...productResponse,
          status: "active",
          retail_price_vnd: "10000",
          available_quantity: 0,
          max_order_quantity: 0,
        },
      ],
      meta: { page: 1, page_size: 50, total: 1 },
    };
    fetchMock.mockResolvedValueOnce(Response.json(valid));
    await expect(listStoreProducts(query)).resolves.toEqual(valid);
    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/backend/admin/store-products?page=1&order_kind=new&product_ids=${productId}%2C${categoryId}`,
    );
    fetchMock.mockResolvedValueOnce(Response.json({ ...valid, meta: { ...valid.meta, total: 2 } }));
    await expect(listStoreProducts(query)).rejects.toThrow("invalid_response");
  });

  it("matches verified product UUIDs case-insensitively and rejects unrequested rows", async () => {
    const query = { order_kind: "historical", product_ids: [productId.toUpperCase()] } as const;
    const meta = { page: 1, page_size: 50, total: 1 };
    const row = { ...productResponse, status: "discontinued" };
    fetchMock.mockResolvedValueOnce(Response.json({ data: [row], meta }));
    await expect(listStoreProducts(query)).resolves.toMatchObject({ data: [row] });
    fetchMock.mockResolvedValueOnce(Response.json({ data: [{ ...row, id: categoryId }], meta }));
    await expect(listStoreProducts(query)).rejects.toThrow("invalid_response");
  });

  it("keeps VND as a lossless decimal integer string in product writes", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ data: { ...productResponse, capabilities } }, { status: 201 }),
    );
    await saveStoreProduct({
      sku: "RAU-1",
      slug: "rau-1",
      category_id: "category",
      unit_size: "0.500",
      unit_label_vi: "kg",
      unit_label_en: "kg",
      retail_price_vnd: "9007199254740993",
      csa_quota_group_id: null,
      csa_quota_cost: 0,
      primary_image_id: null,
      translations: [],
    });
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.retail_price_vnd).toBe("9007199254740993");
    expect(payload.csa_quota_group_id).toBeNull();
    expect(payload.csa_quota_cost).toBe(0);
  });

  it("validates list rows and page metadata and forwards the request signal", async () => {
    const controller = new AbortController();
    const meta = { page: 2, page_size: 30, total: 31 };
    fetchMock.mockResolvedValueOnce(Response.json({ data: [productResponse], meta }));
    await expect(listStoreProducts({ page: 2 }, controller.signal)).resolves.toMatchObject({
      meta,
    });
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
    fetchMock.mockResolvedValueOnce(
      Response.json({ data: [productResponse], meta: { ...meta, page: 1 } }),
    );
    await expect(listStoreProducts({ page: 2 })).rejects.toThrow("invalid_response");
    fetchMock.mockResolvedValueOnce(
      Response.json({ data: [{ ...productResponse, status: "published" }], meta }),
    );
    await expect(listStoreProducts({ page: 2 })).rejects.toThrow("invalid_response");
  });

  it.each([
    {},
    { capabilities: { ...capabilities, edit_identity: { allowed: "true", reasons: [] } } },
    { capabilities: { ...capabilities, delete: { allowed: false, reasons: [null] } } },
    { capabilities, id: categoryId },
    { capabilities, retail_price_vnd: 1000 },
    { capabilities, unit_size: "invalid" },
    { capabilities, translations: [{ locale: "fr", name: "Rau" }] },
    { capabilities, csa_quota_cost: "0" },
  ])("rejects malformed or misbound product detail %#", async (patch) => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: { ...productResponse, ...patch } }));
    await expect(getStoreProduct(productId)).rejects.toThrow("invalid_response");
  });

  it("accepts a valid detail with localized reason metadata and rejects incomplete mutations", async () => {
    const detail = {
      ...productResponse,
      capabilities: {
        ...capabilities,
        delete: {
          allowed: false,
          reasons: [
            { code: "farm_link", farm_id: categoryId, farm_name_vi: "Vườn", farm_name_en: "Farm" },
          ],
        },
      },
    };
    fetchMock.mockResolvedValueOnce(Response.json({ data: detail }));
    await expect(getStoreProduct(productId)).resolves.toEqual(detail);
    fetchMock.mockResolvedValueOnce(Response.json({ data: { ...detail, id: categoryId } }));
    await expect(saveStoreProduct({ sku: "RAU-1" }, productId)).rejects.toThrow("invalid_response");
    fetchMock.mockResolvedValueOnce(Response.json({ data: detail }));
    await expect(transitionStoreProduct(productId, "draft", "active", 1)).rejects.toThrow(
      "invalid_response",
    );
    fetchMock.mockResolvedValueOnce(Response.json({ data: { ...detail, status: "active" } }));
    await expect(transitionStoreProduct(productId, "draft", "active", 1)).resolves.toMatchObject({
      status: "active",
    });
  });

  it("keeps orphan-image cleanup alive while leaving the editor", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await deleteStoreProductImage("image-1", { keepalive: true });

    expect(fetchMock.mock.calls[0][0]).toBe("/api/backend/admin/store-products/media/image-1");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: "DELETE",
      keepalive: true,
    });
  });

  it("maps legacy package items in one round-trip boundary", () => {
    const items = [
      {
        product_id: "quota-a",
        quota_units: 3,
        product_name: "Rau",
        short_description: "",
        unit_size: "0.500",
        unit_label_vi: "kg",
        unit_label_en: "kg",
      },
    ];
    const allowances = fromLegacyPackageItems(items);
    expect(allowances).toEqual([{ quotaGroupId: "quota-a", quotaUnits: 3 }]);
    expect(toLegacyPackageItems(allowances)).toEqual([{ product_id: "quota-a", quota_units: 3 }]);
    expect(toLegacyPackageItems([])).toEqual([]);
  });
});

const category = (id: string, parent_id: string | null, sort_order = 0): StoreCategory => ({
  id,
  parent_id,
  sort_order,
  slug: id,
  is_active: true,
  depth: 1,
  has_children: false,
  product_count: 0,
  translations: [],
  created_at: "",
  updated_at: "",
});

describe("category tree", () => {
  it("orders unordered categories by sibling order and handles a missing parent", () => {
    const rows = categoryTreeRows([
      category("leaf", "child"),
      category("orphan", "gone"),
      category("child", "root"),
      category("root", null, 2),
      category("first", null, 1),
    ]);
    expect(rows.map(({ category: item, depth }) => [item.id, depth])).toEqual([
      ["orphan", 1],
      ["first", 1],
      ["root", 1],
      ["child", 2],
      ["leaf", 3],
    ]);
    expect(
      [
        ...categoryDescendantIds(
          [category("root", null), category("child", "root"), category("leaf", "child")],
          "root",
        ),
      ].sort(),
    ).toEqual(["child", "leaf", "root"]);
  });

  it("builds the full path of a selectable category", () => {
    const categories = [
      category("produce", null),
      category("vegetables", "produce"),
      category("leafy", "vegetables"),
    ];
    expect(buildCategoryOptions(categories, "vi")).toEqual([
      { value: "produce", label: "produce" },
      { value: "vegetables", label: "produce → vegetables" },
      { value: "leafy", label: "produce → vegetables → leafy" },
    ]);
  });

  it("preserves option order and localizes ancestor labels with Vietnamese and slug fallbacks", () => {
    const categories: StoreCategory[] = [
      category("leafy", "vegetables"),
      {
        ...category("produce", null),
        translations: [
          { locale: "vi", name: "Nông sản", description: "" },
          { locale: "en", name: "Produce", description: "" },
        ],
      },
      {
        ...category("vegetables", "produce"),
        translations: [{ locale: "vi", name: "Rau", description: "" }],
      },
    ];
    expect(buildCategoryOptions(categories, "en")).toEqual([
      { value: "leafy", label: "Produce → Rau → leafy" },
      { value: "produce", label: "Produce" },
      { value: "vegetables", label: "Produce → Rau" },
    ]);
    expect(buildCategoryOptions(categories, "vi")[0].label).toBe("Nông sản → Rau → leafy");
  });

  it("stops at missing parents and cycles", () => {
    expect(
      buildCategoryOptions(
        [
          category("orphan", "missing"),
          category("a", "b"),
          category("b", "a"),
          category("self", "self"),
        ],
        "vi",
      ),
    ).toEqual([
      { value: "orphan", label: "orphan" },
      { value: "a", label: "b → a" },
      { value: "b", label: "a → b" },
      { value: "self", label: "self" },
    ]);
  });

  it("indexes the catalog once for options across the supported three category levels", () => {
    let idReads = 0;
    const categories = Array.from({ length: 300 }, (_, index): StoreCategory => {
      const id = String(index);
      return {
        ...category(id, index % 3 === 0 ? null : String(index - 1)),
        get id() {
          idReads += 1;
          return id;
        },
      };
    });
    expect(buildCategoryOptions(categories, "vi")).toHaveLength(categories.length);
    expect(idReads).toBeLessThanOrEqual(categories.length * 8);
  });
});
