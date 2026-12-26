/** Last row starting at or above the offset, or -1 before the first row. */
export function indexAtOffset(
  count: number,
  topAt: (index: number) => number,
  offset: number
): number {
  let lo = 0;
  let hi = count - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (topAt(mid) <= offset) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}
