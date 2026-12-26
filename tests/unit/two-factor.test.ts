import { describe, expect, it } from "vitest";
import { codeAt, newRecoveryCodes, newSecret, recoveryHash, stepOf } from "../../server/core/two-factor.ts";

describe("authenticator codes", () => {
  // The published examples for the standard: the secret is "12345678901234567890" in base32.
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ])("matches RFC 6238 at %i seconds", (at, code) => {
    expect(codeAt(secret, Math.floor(at / 30))).toBe(code);
  });
  it("allows half a minute of clock drift and no more", () => {
    const now = 1_700_000_010_000;
    const step = Math.floor(now / 30_000);
    for (const s of [step - 1, step, step + 1]) expect(stepOf(secret, codeAt(secret, s), now)).toBe(s);
    expect(stepOf(secret, codeAt(secret, step - 3), now)).toBeNull();
  });
  it("makes secrets and recovery codes that don't repeat", () => {
    expect(newSecret()).toMatch(/^[A-Z2-7]{32}$/);
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(8);
    expect(recoveryHash(codes[0]!.toUpperCase().replace("-", " "))).toBe(recoveryHash(codes[0]!)); // typed however people type it
  });
});
