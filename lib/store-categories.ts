import type { StoreCategory, StoreTranslation } from "@/lib/types";

export type CategoryTreeRow = { category: StoreCategory; depth: number };

export function categoryTreeRows(categories: StoreCategory[]): CategoryTreeRow[] {
  const ids = new Set(categories.map((item) => item.id));
  const children = new Map<string | null, StoreCategory[]>();
  for (const item of categories) {
    const parent = item.parent_id && ids.has(item.parent_id) ? item.parent_id : null;
    children.set(parent, [...(children.get(parent) ?? []), item]);
  }
  for (const group of children.values()) {
    group.sort(
      (a, b) =>
        a.sort_order - b.sort_order || a.slug.localeCompare(b.slug) || a.id.localeCompare(b.id),
    );
  }
  const rows: CategoryTreeRow[] = [];
  const visited = new Set<string>();
  function visit(parent: string | null, depth: number) {
    for (const category of children.get(parent) ?? []) {
      if (visited.has(category.id)) continue;
      visited.add(category.id);
      const actualDepth = parent === null && category.parent_id ? category.depth : depth;
      rows.push({ category, depth: actualDepth });
      visit(category.id, actualDepth + 1);
    }
  }
  visit(null, 1);
  for (const item of categories) {
    if (!visited.has(item.id)) visit(item.parent_id, 1);
  }
  return rows;
}

export function categoryDescendantIds(categories: StoreCategory[], id: string): Set<string> {
  const descendants = new Set<string>([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of categories) {
      if (item.parent_id && descendants.has(item.parent_id) && !descendants.has(item.id)) {
        descendants.add(item.id);
        changed = true;
      }
    }
  }
  return descendants;
}

/** What a category option needs: the Admin catalog and Farmer Web's public tree both fit. */
export type CategoryLabel = Pick<StoreCategory, "id" | "parent_id" | "slug"> & {
  translations: Pick<StoreTranslation, "locale" | "name">[];
};

export function categoryName(category: CategoryLabel, locale: "vi" | "en") {
  return (
    category.translations.find((item) => item.locale === locale)?.name ||
    category.translations.find((item) => item.locale === "vi")?.name ||
    category.slug
  );
}

export function buildCategoryOptions(categories: CategoryLabel[], locale: "vi" | "en") {
  // Index once for all options; the catalog supports at most three ancestor levels.
  const byId = new Map(categories.map((item) => [item.id, item]));
  return categories.map((category) => {
    const path: string[] = [];
    const visited = new Set<string>();
    let current: CategoryLabel | undefined = category;

    while (current && !visited.has(current.id)) {
      path.push(categoryName(current, locale));
      visited.add(current.id);
      current = current.parent_id ? byId.get(current.parent_id) : undefined;
    }

    return { value: category.id, label: path.reverse().join(" → ") };
  });
}
