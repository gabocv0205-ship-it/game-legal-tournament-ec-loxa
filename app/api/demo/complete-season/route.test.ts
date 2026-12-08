import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), profile: vi.fn(), rpc: vi.fn(), plan: vi.fn(), reject: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser: mocks.getUser } }) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }) }), rpc: mocks.rpc }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [] }) }));
vi.mock("@/lib/security", () => ({ rejectCrossOriginRequest: mocks.reject }));
vi.mock("@/lib/demoSeason", () => ({ buildDemoSeason: mocks.plan }));
import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co"); vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public-test"); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-test");
  mocks.getUser.mockResolvedValue({ data: { user: { id: "owner" } } });
  mocks.profile.mockResolvedValue({ data: { role: "superadmin" } });
  mocks.reject.mockReturnValue(null);
});
const request = () => new Request("https://example.test/api/demo/complete-season", { method: "POST" });
describe("showcase completion authorization", () => {
  it("blocks anonymous requests", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } }); expect((await POST(request())).status).toBe(401); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("blocks a normal organizer, including an owner of another tournament", async () => {
    mocks.profile.mockResolvedValue({ data: { role: "organizer" } }); expect((await POST(request())).status).toBe(403); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("reports a missing installation without writing anything", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } }); expect((await POST(request())).status).toBe(409); expect(mocks.plan).not.toHaveBeenCalled(); expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it("passes the unchanged snapshot to the atomic database operation", async () => {
    const snapshot = { tournament: { id: "the-authorized-demo" } }; const plan = { summary: { champion: "Club" } };
    mocks.rpc.mockResolvedValueOnce({ data: snapshot, error: null }).mockResolvedValueOnce({ data: plan.summary, error: null }); mocks.plan.mockReturnValue(plan);
    expect((await POST(request())).status).toBe(200); expect(mocks.rpc).toHaveBeenLastCalledWith("apply_showcase_season", { p_expected: snapshot, p_plan: plan });
  });
});
