export const THREAD_SIDEBAR_WIDTH_STORAGE_KEY = "chat_thread_sidebar_width";
export const THREAD_SIDEBAR_RAIL_WIDTH_STORAGE_KEY = "chat_thread_sidebar_width_rail";
// The project rail (3.5rem) sits beside the thread column, which keeps its own width.
const PROJECT_RAIL_WIDTH_REM = 3.5;
const THREAD_SIDEBAR_DEFAULT_WIDTH_REM = 16;
const THREAD_SIDEBAR_MIN_WIDTH_REM = 13;
const THREAD_SIDEBAR_MIN_WIDTH = THREAD_SIDEBAR_MIN_WIDTH_REM * 16;
export const THREAD_MAIN_CONTENT_MIN_WIDTH = 40 * 16;

export function threadSidebarWidthStorageKey(hasProjectRail: boolean): string {
  return hasProjectRail ? THREAD_SIDEBAR_RAIL_WIDTH_STORAGE_KEY : THREAD_SIDEBAR_WIDTH_STORAGE_KEY;
}

// The sidebar's rows and footer are sized in rem, so a larger interface font needs a wider minimum.
export function resolveThreadSidebarMinimumWidth(
  brandWidth: number,
  interfaceFontSize: number,
  hasProjectRail = false,
): number {
  const minWidthRem = THREAD_SIDEBAR_MIN_WIDTH_REM + (hasProjectRail ? PROJECT_RAIL_WIDTH_REM : 0);
  return Math.max(minWidthRem * 16, minWidthRem * interfaceFontSize, Math.ceil(brandWidth));
}

export function resolveThreadSidebarMaximumWidth(
  viewportWidth: number,
  minimumWidth = THREAD_SIDEBAR_MIN_WIDTH,
): number {
  return Math.max(minimumWidth, Math.floor(viewportWidth) - THREAD_MAIN_CONTENT_MIN_WIDTH);
}

export function clampThreadSidebarWidth(
  width: number,
  minimumWidth: number,
  maximumWidth: number,
): number {
  return Math.min(maximumWidth, Math.max(minimumWidth, width));
}

export function resolveInitialThreadSidebarWidth(
  storedWidth: number | null,
  hasProjectRail = false,
): number {
  const railRem = hasProjectRail ? PROJECT_RAIL_WIDTH_REM : 0;
  return storedWidth === null
    ? (THREAD_SIDEBAR_DEFAULT_WIDTH_REM + railRem) * 16
    : Math.max((THREAD_SIDEBAR_MIN_WIDTH_REM + railRem) * 16, storedWidth);
}

export function resolveThreadColumnPreviewWidth(
  storedWidth: number | null,
  hasProjectRail = false,
  interfaceFontSize = 16,
): number {
  if (storedWidth === null) {
    return THREAD_SIDEBAR_DEFAULT_WIDTH_REM * 16;
  }
  const railWidth = hasProjectRail ? PROJECT_RAIL_WIDTH_REM * interfaceFontSize : 0;
  return Math.max(THREAD_SIDEBAR_MIN_WIDTH, storedWidth - railWidth);
}
