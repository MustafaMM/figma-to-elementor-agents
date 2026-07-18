import type { QaReport } from "@fte/contracts";

export function isMonotonicImprovement(before: QaReport, after: QaReport): boolean {
  if (after.score <= before.score + 0.002) {
    return false;
  }
  for (const previousViewport of before.viewports) {
    const nextViewport = after.viewports.find((viewport) => viewport.width === previousViewport.width);
    if (!nextViewport) return false;
    const previousHealthy = !previousViewport.horizontalOverflow && previousViewport.brokenImages.length === 0;
    const nextHealthy = !nextViewport.horizontalOverflow && nextViewport.brokenImages.length === 0;
    if (previousHealthy && !nextHealthy) return false;
    if (previousViewport.ssim !== null && nextViewport.ssim !== null && nextViewport.ssim + 0.002 < previousViewport.ssim) return false;
  }
  return true;
}
