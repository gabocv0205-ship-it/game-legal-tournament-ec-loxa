import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(), from: vi.fn(), admin: vi.fn(), rejectOrigin: vi.fn(),
}));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser: mocks.getUser } }) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.admin }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [] }) }));
vi.mock("@/lib/security", () => ({ rejectCrossOriginRequest: mocks.rejectOrigin }));

import { PATCH } from "./route";

const tournament = { id: "test-tournament", name: "Torneo", user_id: "owner", status: "active" };
let tournamentResult: unknown;
let profile: { role: string };
let updates: Array<{ data: unknown; error: unknown }>;
let update: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
  mocks.getUser.mockResolvedValue({ data: { user: { id: "owner" } } });
  mocks.rejectOrigin.mockReturnValue(null);
  tournamentResult = tournament;
  profile = { role: "organizer" };
  updates = [{ data: { ...tournament, status: "deleted" }, error: null }];
  update = vi.fn(() => ({ eq: () => ({ select: () => ({ single: async () => updates.shift() }) }) }));
  mocks.from.mockImplementation(table => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "tournaments" ? tournamentResult : profile, error: null }) }) }),
    update,
  }));
  mocks.admin.mockReturnValue({ from: mocks.from });
});

function archive() {
  return PATCH(new Request("https://example.test/api/tournaments/test-tournament/archive", { method: "PATCH" }), { params: Promise.resolve({ id: tournament.id }) });
}

describe("tournament archive", () => {
  it("requires a verified session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    expect((await archive()).status).toBe(401);
    expect(mocks.admin).not.toHaveBeenCalled();
  });

  it("rejects another organizer's tournament", async () => {
    tournamentResult = { ...tournament, user_id: "another-owner" };
    expect((await archive()).status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  it("allows the owner to soft-delete without deleting history", async () => {
    const response = await archive();
    expect(response.status).toBe(200);
    expect((await response.json()).tournament.status).toBe("deleted");
    expect(update).toHaveBeenCalledExactlyOnceWith({ status: "deleted" });
  });

  it("allows a superadmin to archive another owner's tournament", async () => {
    profile = { role: "superadmin" };
    tournamentResult = { ...tournament, user_id: "another-owner" };
    expect((await archive()).status).toBe(200);
  });

  it("uses the supported archive status on older databases", async () => {
    updates = [
      { data: null, error: { code: "23514", message: 'violates check constraint "tournaments_status_check"' } },
      { data: { ...tournament, status: "archived" }, error: null },
    ];
    const response = await archive();
    expect(response.status).toBe(200);
    expect((await response.json()).tournament.status).toBe("archived");
    expect(update.mock.calls).toEqual([[{ status: "deleted" }], [{ status: "archived" }]]);
  });

  it("does not mask permission errors or unrelated constraints", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    updates = [{ data: null, error: { code: "42501", message: "permission denied" } }];
    expect((await archive()).status).toBe(500);
    expect(update).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("reports the required migration when both archive states are rejected", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = { code: "23514", message: 'violates check constraint "tournaments_status_check"' };
    updates = [{ data: null, error }, { data: null, error }];
    const response = await archive();
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("TOURNAMENT_STATUS_MIGRATION_REQUIRED");
    expect(update.mock.calls).toEqual([[{ status: "deleted" }], [{ status: "archived" }]]);
    spy.mockRestore();
  });

  it("does not write to missing or already deleted tournaments", async () => {
    tournamentResult = null;
    expect((await archive()).status).toBe(404);
    tournamentResult = { ...tournament, status: "deleted" };
    expect((await archive()).status).toBe(409);
    expect(update).not.toHaveBeenCalled();
  });
});
