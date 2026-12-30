import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.hoisted(() => vi.fn());

vi.mock("../src/lib/db", () => ({
  createDatabase: () => ({ sql: query }),
}));

describe("security activity reconciliation", () => {
  beforeEach(() => {
    query.mockReset();
  });

  it("returns the insert count and keeps a second run idempotent", async () => {
    query
      .mockResolvedValueOnce({ rows: [{ inserted: 3 }] })
      .mockResolvedValueOnce({ rows: [{ inserted: 0 }] });
    const { reconcileSecurityActivity } = await import("../src/lib/security-activity");

    await expect(reconcileSecurityActivity("postgres://example")).resolves.toBe(3);
    await expect(reconcileSecurityActivity("postgres://example")).resolves.toBe(0);

    const sqlText = query.mock.calls.map((call) => String(call[0])).join("\n");
    expect(sqlText).toContain("ON CONFLICT (event_type, source_id) DO NOTHING");
    expect(sqlText).toContain("occurred_at IS NOT NULL");
    expect(sqlText).toContain("NOT EXISTS");
  });
});
