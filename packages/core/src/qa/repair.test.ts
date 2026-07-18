import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, type QaReport } from "@fte/contracts";
import { isMonotonicImprovement } from "./repair.js";

function report(score: number, overflow = false): QaReport {
  return {
    protocolVersion: PROTOCOL_VERSION,
    runId: "7f1e7cb4-2b51-4d86-bc80-e145b458f5db",
    postId: 123,
    previewUrl: "https://example.com/?page_id=123",
    passed: false,
    score,
    viewports: [{ width: 1440, height: 900, screenshotPath: "x.png", ssim: score, medianEdgeError: 10, p95EdgeError: 20, horizontalOverflow: overflow, brokenImages: [], undersizedTargets: [], mappedElementCount: 10, geometryMismatches: [], notes: [] }],
    deferredCapabilities: [],
    generatedAt: new Date(0).toISOString()
  };
}

describe("repair guard", () => {
  it("accepts a measurable improvement", () => expect(isMonotonicImprovement(report(0.8), report(0.85))).toBe(true));
  it("rejects regressions and new overflow", () => {
    expect(isMonotonicImprovement(report(0.8), report(0.79))).toBe(false);
    expect(isMonotonicImprovement(report(0.8), report(0.85, true))).toBe(false);
  });
});
