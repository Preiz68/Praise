import { describe, it, expect } from "vitest";
import { toCsv } from "@/lib/utils/csv";
import { checkRateLimit } from "@/lib/rate-limit";

describe("CSV Serialization & Rate Limiter", () => {
  it("neutralizes spreadsheet formula injection and escapes quotes", () => {
    const csv = toCsv(
      ["Name", "Note"],
      [
        ["=CMD('calc')", 'He said "hi", ok'],
        ["+123", "Normal"],
      ]
    );
    expect(csv).toContain("'=CMD('calc')");
    expect(csv).toContain("'+123");
    expect(csv).toContain('"He said ""hi"", ok"');
  });

  it("enforces sliding window rate limits per key", () => {
    const key = `test-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(false);
  });
});
