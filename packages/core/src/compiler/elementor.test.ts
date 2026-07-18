import { describe, expect, it } from "vitest";
import { compileDesign } from "./elementor.js";
import { makeDesign } from "../test-fixtures.js";

describe("Elementor compiler", () => {
  it("compiles seven sections into allowlisted native operations", () => {
    const result = compileDesign(makeDesign(), {
      runId: "7f1e7cb4-2b51-4d86-bc80-e145b458f5db",
      idempotencyKey: "a".repeat(64),
      targetPostId: null,
      expectedDocumentVersion: 0,
      media: new Map()
    });
    const creates = result.batch.operations.filter((operation) => operation.op === "create_node");
    expect(creates.filter((operation) => operation.nodeType === "container")).toHaveLength(7);
    expect(creates.some((operation) => operation.nodeType === "widget" && operation.widgetType === "heading")).toBe(true);
    expect(creates.some((operation) => operation.nodeType === "widget" && String(operation.widgetType) === "html")).toBe(false);
    expect(new Set(creates.map((operation) => operation.nodeId)).size).toBe(creates.length);
  });

  it("is deterministic for the same source", () => {
    const options = {
      runId: "7f1e7cb4-2b51-4d86-bc80-e145b458f5db",
      idempotencyKey: "b".repeat(64),
      targetPostId: null,
      expectedDocumentVersion: 0,
      media: new Map<string, number>()
    };
    expect(compileDesign(makeDesign(), options).sourceMap).toEqual(compileDesign(makeDesign(), options).sourceMap);
  });

  it("compiles a Figma gradient into native Elementor background controls", () => {
    const design = makeDesign();
    design.sections[0]!.style.background.gradient = {
      type: "linear",
      colorA: "#0b233cff",
      colorB: "#d2b48cff",
      angle: 135,
      position: null
    };
    const result = compileDesign(design, {
      runId: "7f1e7cb4-2b51-4d86-bc80-e145b458f5db",
      idempotencyKey: "c".repeat(64),
      targetPostId: null,
      expectedDocumentVersion: 0,
      media: new Map()
    });
    const backgroundControls = result.batch.operations.filter((operation) =>
      operation.op === "set_control" && operation.control.startsWith("background_")
    );
    expect(backgroundControls).toEqual(expect.arrayContaining([
      expect.objectContaining({ control: "background_background", value: "gradient" }),
      expect.objectContaining({ control: "background_color_b", value: "#d2b48cff" }),
      expect.objectContaining({ control: "background_gradient_type", value: "linear" })
    ]));
  });
});
