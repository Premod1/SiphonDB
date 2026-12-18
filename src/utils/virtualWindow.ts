export interface VirtualWindow {
  startIndex: number;
  endIndex: number;
  topPadding: number;
  bottomPadding: number;
}

/**
 * Computes the visible slice [startIndex, endIndex) and top/bottom spacer heights
 * for fixed-height row virtualization (#10).
 */
export function computeVirtualWindow(
  totalCount: number,
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  overscan = 10
): VirtualWindow {
  if (totalCount <= 0 || rowHeight <= 0) {
    return { startIndex: 0, endIndex: 0, topPadding: 0, bottomPadding: 0 };
  }

  const effectiveViewport = Math.max(viewportHeight, rowHeight);
  const clampedScrollTop = Math.max(0, scrollTop);

  const visibleStart = Math.floor(clampedScrollTop / rowHeight);
  const visibleCount = Math.ceil(effectiveViewport / rowHeight);

  const startIndex = Math.max(0, visibleStart - overscan);
  const endIndex = Math.min(totalCount, visibleStart + visibleCount + overscan);

  return {
    startIndex,
    endIndex,
    topPadding: startIndex * rowHeight,
    bottomPadding: (totalCount - endIndex) * rowHeight,
  };
}
