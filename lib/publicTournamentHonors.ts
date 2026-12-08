import { createClient } from "@supabase/supabase-js";
import { calculateTournamentHonors } from "./tournamentHonors";
import { readAllRows } from "./readAllRows";

export async function loadPublicTournamentHonors(slug: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Configuración incompleta");
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: tournament, error: tournamentError } = await admin.from("tournaments").select("id, final_legs").eq("slug", slug).neq("status", "deleted").maybeSingle();
  if (tournamentError) throw new Error("No se pudo consultar el torneo");
  if (!tournament) return null;
  const [teamResult, playerResult, matchResult] = await Promise.all([
    admin.from("teams").select("id, name, shield_url, manager_name").eq("tournament_id", tournament.id),
    readAllRows((from, to) => admin.from("players").select("id, full_name, team_id").eq("tournament_id", tournament.id).order("id").range(from, to)),
    readAllRows((from, to) => admin.from("matches").select("id, home_team_id, away_team_id, stage, status, home_goals, away_goals, resolved_by_penalties, home_penalties, away_penalties").eq("tournament_id", tournament.id).order("id").range(from, to)),
  ]);
  if (teamResult.error || playerResult.error || matchResult.error) throw new Error("No se pudieron consultar las estadísticas");
  const ids = (matchResult.data || []).filter(match => match.status === "finished").map(match => match.id);
  const { data: events, error } = ids.length
    ? await readAllRows((from, to) => admin.from("match_events").select("*").in("match_id", ids).order("id").range(from, to))
    : { data: [], error: null };
  if (error) throw new Error("No se pudieron consultar los eventos");
  return calculateTournamentHonors(teamResult.data || [], playerResult.data || [], matchResult.data || [], events || [], tournament);
}
