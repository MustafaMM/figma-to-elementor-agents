import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, type QaReport } from "@fte/contracts";
import { makeDesign } from "../test-fixtures.js";
import { planLocalRepair } from "./local-repair.js";

describe("planLocalRepair", () => {
  it("changes only dimensions on failing mapped nodes", () => {
    const design = makeDesign();
    const report: QaReport = {
      protocolVersion: PROTOCOL_VERSION,
      runId: "11111111-1111-4111-8111-111111111111",
      postId: 10,
      previewUrl: "https://example.com/?p=10",
      passed: false,
      score: 0.8,
      deferredCapabilities: [],
      generatedAt: "2026-01-01T00:00:00.000Z",
      viewports: [{
        width: 1440,
        height: 900,
        screenshotPath: "render.png",
        ssim: 0.8,
        medianEdgeError: 10,
        p95EdgeError: 20,
        horizontalOverflow: false,
        brokenImages: [],
        undersizedTargets: [],
        mappedElementCount: 1,
        notes: [],
        geometryMismatches: [{
          sourceNodeId: "3:3",
          elementorNodeId: "abcd1234",
          expected: { x: 0, y: 0, width: 1440, height: 900 },
          actual: { x: 0, y: 0, width: 1300, height: 760 },
          edgeErrors: { left: 0, top: 0, right: 140, bottom: 140 },
          maxEdgeError: 140,
          passing: false
        }]
      }]
    };

    const plan = planLocalRepair(report, design);
    expect(plan.changes.map((change) => change.property)).toEqual(["width", "minHeight"]);
    expect(plan.changes.every((change) => change.nodeId === "section-1")).toBe(true);
  });
});
