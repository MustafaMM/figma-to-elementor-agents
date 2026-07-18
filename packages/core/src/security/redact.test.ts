import { describe, expect, it } from "vitest";
import { redactSecrets } from "./redact.js";

describe("secret redaction", () => {
  it("redacts secret keys and authorization strings recursively", () => {
    expect(redactSecrets({ token: "abc", nested: { authorization: "Bearer secret", okay: "value" } })).toEqual({
      token: "[REDACTED]",
      nested: { authorization: "[REDACTED]", okay: "value" }
    });
  });
});
