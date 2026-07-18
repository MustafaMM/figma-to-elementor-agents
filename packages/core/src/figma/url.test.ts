import { describe, expect, it } from "vitest";
import { normalizeFigmaNodeId, parseFigmaUrl } from "./url.js";

describe("Figma URL parsing", () => {
  it("parses design URLs and normalizes hyphen node ids", () => {
    expect(parseFigmaUrl("https://www.figma.com/design/ABC123/Test?node-id=3-2")).toEqual({ fileKey: "ABC123", nodeId: "3:2" });
  });

  it("accepts colon node ids", () => {
    expect(normalizeFigmaNodeId("12%3A34")).toBe("12:34");
  });

  it("rejects non-Figma hosts", () => {
    expect(() => parseFigmaUrl("https://example.com/design/ABC/Test?node-id=1-2")).toThrow(/figma\.com/i);
  });
});
