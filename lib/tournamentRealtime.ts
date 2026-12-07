import type { SupabaseClient } from "@supabase/supabase-js";

export function subscribeToTournamentDashboard(
  client: Pick<SupabaseClient, "channel" | "removeChannel">,
  tournamentId: string,
  subscriberId: string,
  onChange: () => void,
) {
  const channel = client.channel(`tournament-dashboard-${tournamentId}-${subscriberId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `tournament_id=eq.${tournamentId}` }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "players", filter: `tournament_id=eq.${tournamentId}` }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `tournament_id=eq.${tournamentId}` }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "financial_ledger", filter: `tournament_id=eq.${tournamentId}` }, onChange)
    // Events reference matches; their existing RLS policies enforce tenant access.
    .on("postgres_changes", { event: "*", schema: "public", table: "match_events" }, onChange)
    .subscribe();

  return () => { void client.removeChannel(channel); };
}
