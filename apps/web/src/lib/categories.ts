type Nested<T> = { subcategories?: T[] };

/** The category tree as one list, each parent followed by what is under it. */
export function flattenCategories<T extends Nested<T>>(
  items: T[],
  depth = 0,
): Array<T & { depth: number }> {
  return items.flatMap((item) => [
    { ...item, depth },
    ...flattenCategories(item.subcategories ?? [], depth + 1),
  ]);
}
