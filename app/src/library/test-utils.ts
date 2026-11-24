/** Phần tử cuối của mảng (test): ném lỗi khi mảng rỗng để test báo rõ. */
export function last<T>(items: readonly T[]): T {
  if (!items.length) throw new Error("mảng rỗng");
  return items[items.length - 1];
}
