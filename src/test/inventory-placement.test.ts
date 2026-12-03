import { describe, expect, it } from "vitest";
import { computeTimestampPlacement } from "@/lib/inventory";

function applyPlacement(
  items: { id: string; created_at: string }[],
  targetSr: number,
  newId = "new-item",
  editingId?: string,
) {
  const { targetCreatedAt, updates } = computeTimestampPlacement(items, targetSr, editingId);
  const updateMap = new Map(updates.map((u) => [u.id, u.created_at]));
  const base = editingId ? items.filter((i) => i.id !== editingId) : items;
  const next = [
    ...base.map((i) => ({ id: i.id, created_at: updateMap.get(i.id) ?? i.created_at })),
    { id: editingId ?? newId, created_at: targetCreatedAt },
  ];
  return {
    updates,
    ordered: next.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)),
  };
}

describe("computeTimestampPlacement", () => {
  it("handles an empty list", () => {
    const res = computeTimestampPlacement([], 1);
    expect(res.updates).toEqual([]);
    expect(Number.isNaN(Date.parse(res.targetCreatedAt))).toBe(false);
  });

  it("inserts at Sr. No. 1 and shifts existing items forward", () => {
    const items = [
      { id: "a", created_at: "2026-01-01T00:00:10.000Z" },
      { id: "b", created_at: "2026-01-01T00:00:20.000Z" },
    ];
    const { ordered, updates } = applyPlacement(items, 1, "x");
    expect(updates).toEqual([]);
    expect(ordered.map((i) => i.id)).toEqual(["x", "a", "b"]);
  });

  it("inserts at Sr. No. 66 out of 70 and carries forward #66-#70", () => {
    const baseMs = Date.parse("2026-01-01T00:00:00.000Z");
    const items = Array.from({ length: 70 }, (_, idx) => ({
      id: `item-${idx + 1}`,
      created_at: new Date(baseMs + idx * 10_000).toISOString(),
    }));

    const { ordered, updates } = applyPlacement(items, 66, "item-new");
    expect(updates).toEqual([]);
    expect(ordered).toHaveLength(71);
    expect(ordered[64]?.id).toBe("item-65");
    expect(ordered[65]?.id).toBe("item-new");
    expect(ordered[66]?.id).toBe("item-66");
    expect(ordered[70]?.id).toBe("item-70");
  });

  it("cascades minimal updates when adjacent timestamps have no gap", () => {
    const items = [
      { id: "a", created_at: "2026-01-01T00:00:00.000Z" },
      { id: "b", created_at: "2026-01-01T00:00:00.000Z" },
      { id: "c", created_at: "2026-01-01T00:00:00.001Z" },
      { id: "d", created_at: "2026-01-01T00:00:10.000Z" },
    ];

    const { ordered, updates } = applyPlacement(items, 2, "x");
    expect(ordered.map((i) => i.id)).toEqual(["a", "x", "b", "c", "d"]);
    // Only colliding items ('b' and 'c') need bumping; 'd' is already far enough ahead.
    expect(updates.map((u) => u.id)).toEqual(["b", "c"]);
    for (let i = 1; i < ordered.length; i++) {
      const curr = ordered[i];
      const prev = ordered[i - 1];
      if (!curr || !prev) throw new Error("Expected ordered items");
      expect(Date.parse(curr.created_at)).toBeGreaterThan(Date.parse(prev.created_at));
    }
  });

  it("moves an existing item up to an earlier Sr. No.", () => {
    const baseMs = Date.parse("2026-01-01T00:00:00.000Z");
    const items = ["a", "b", "c", "d", "e"].map((id, idx) => ({
      id,
      created_at: new Date(baseMs + idx * 10_000).toISOString(),
    }));

    const { ordered } = applyPlacement(items, 2, undefined, "d");
    expect(ordered.map((i) => i.id)).toEqual(["a", "d", "b", "c", "e"]);
  });

  it("moves an existing item down to a later Sr. No.", () => {
    const baseMs = Date.parse("2026-01-01T00:00:00.000Z");
    const items = ["a", "b", "c", "d", "e"].map((id, idx) => ({
      id,
      created_at: new Date(baseMs + idx * 10_000).toISOString(),
    }));

    const { ordered } = applyPlacement(items, 4, undefined, "b");
    expect(ordered.map((i) => i.id)).toEqual(["a", "c", "d", "b", "e"]);
  });
});
