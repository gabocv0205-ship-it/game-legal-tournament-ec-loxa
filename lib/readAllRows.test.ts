import { describe, expect, it, vi } from "vitest";
import { readAllRows } from "./readAllRows";

describe("complete tournament queries", () => {
  it("loads seasons with more than 1,000 events without repeating rows", async () => {
    const rows = Array.from({ length: 3976 }, (_, id) => ({ id }));
    const page = vi.fn(async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }));
    const result = await readAllRows(page);
    expect(result.data).toEqual(rows);
    expect(page).toHaveBeenLastCalledWith(3976, 4475);
  });

  it("also works when the backend imposes a smaller row limit", async () => {
    const rows = Array.from({ length: 1205 }, (_, id) => ({ id }));
    const result = await readAllRows(async (from, to) => ({ data: rows.slice(from, Math.min(to + 1, from + 100)), error: null }));
    expect(result.data).toEqual(rows);
  });

  it("never returns a partial season after a failed page", async () => {
    const error = { message: "Connection interrupted" };
    const result = await readAllRows(async from => from ? { data: null, error } : { data: [{ id: 1 }], error: null });
    expect(result).toEqual({ data: null, error });
  });
});
