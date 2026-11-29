/** Last element of an array (for tests): throws on an empty array so the test fails clearly. */
export function last<T>(items: readonly T[]): T {
  if (!items.length) throw new Error("mảng rỗng");
  return items[items.length - 1];
}
