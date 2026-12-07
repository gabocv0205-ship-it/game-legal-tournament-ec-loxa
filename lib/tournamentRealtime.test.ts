import { describe, expect, it, vi } from "vitest";
import { subscribeToTournamentDashboard } from "./tournamentRealtime";

function createRealtimeFixture() {
  const channels = new Map<string, any>();
  const client = {
    channel: vi.fn((topic: string) => {
      if (channels.has(topic)) return channels.get(topic);
      const channel: any = { topic, joined: false, bindings: [] };
      channel.on = vi.fn((event: string, filter: Record<string, string>, callback: () => void) => {
        if (channel.joined) throw new Error("cannot add postgres_changes callbacks after subscribe()");
        channel.bindings.push({ event, filter, callback });
        return channel;
      });
      channel.subscribe = vi.fn(() => { channel.joined = true; return channel; });
      channels.set(topic, channel);
      return channel;
    }),
    removeChannel: vi.fn(async (_channel: any) => "ok" as const),
  };
  return { client, channels };
}

describe("dashboard realtime subscriptions", () => {
  it("reproduces Supabase's rejection when an already subscribed topic is reused", () => {
    const { client } = createRealtimeFixture();
    subscribeToTournamentDashboard(client, "tournament-a", "same-subscriber", vi.fn());
    expect(() => subscribeToTournamentDashboard(client, "tournament-a", "same-subscriber", vi.fn())).toThrow("after subscribe()");
  });

  it("supports the sidebar and home page observing the same tournament", () => {
    const { client, channels } = createRealtimeFixture();
    const sidebarRefresh = vi.fn();
    const pageRefresh = vi.fn();
    const stopSidebar = subscribeToTournamentDashboard(client, "tournament-a", "sidebar-1", sidebarRefresh);
    const stopPage = subscribeToTournamentDashboard(client, "tournament-a", "page-1", pageRefresh);
    expect(channels.size).toBe(2);
    const [sidebar, page] = Array.from(channels.values());
    sidebar.bindings[0].callback();
    page.bindings[0].callback();
    expect(sidebarRefresh).toHaveBeenCalledTimes(1);
    expect(pageRefresh).toHaveBeenCalledTimes(1);
    stopSidebar();
    expect(client.removeChannel).toHaveBeenCalledExactlyOnceWith(sidebar);
    stopPage();
    expect(client.removeChannel).toHaveBeenLastCalledWith(page);
  });

  it("can switch tournaments and remount while channel cleanup is pending", () => {
    const { client, channels } = createRealtimeFixture();
    const stopFirst = subscribeToTournamentDashboard(client, "tournament-a", "page-1", vi.fn());
    stopFirst();
    const stopSecond = subscribeToTournamentDashboard(client, "tournament-b", "page-2", vi.fn());
    stopSecond();
    expect(() => subscribeToTournamentDashboard(client, "tournament-a", "page-3", vi.fn())).not.toThrow();
    expect(channels.size).toBe(3);
  });

  it("keeps the existing tournament filters and registers listeners before subscribing", () => {
    const { client, channels } = createRealtimeFixture();
    subscribeToTournamentDashboard(client, "tournament-a", "page-1", vi.fn());
    const channel = Array.from(channels.values())[0];
    expect(channel.bindings.map((binding: any) => binding.filter.table)).toEqual(["teams", "players", "matches", "financial_ledger", "match_events"]);
    expect(channel.bindings.slice(0, 4).every((binding: any) => binding.filter.filter === "tournament_id=eq.tournament-a")).toBe(true);
    expect(channel.subscribe).toHaveBeenCalledTimes(1);
    expect(channel.on.mock.invocationCallOrder.every((order: number) => order < channel.subscribe.mock.invocationCallOrder[0])).toBe(true);
  });
});
