/** Breathing room retained after the device's bottom safe area. */
export const BOTTOM_SAFE_AREA_GAP = 12;

/** Adds a consistent visual gap below UI that sits at the device bottom edge. */
export function getBottomSafeAreaPadding(
  bottomInset: number,
  gap = BOTTOM_SAFE_AREA_GAP,
): number {
  return Math.max(0, bottomInset) + Math.max(0, gap);
}

/** Scrollable content needs both the device inset and space after its last item. */
export function getBottomContentPadding(
  bottomInset: number,
  gap = 24,
  minimum = 32,
): number {
  return Math.max(minimum, getBottomSafeAreaPadding(bottomInset, gap));
}
