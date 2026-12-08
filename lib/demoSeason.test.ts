import { describe, expect, it } from "vitest";
import { buildDemoSeason, type DemoSnapshot } from "./demoSeason";
import { SHOWCASE_ID } from "./demoTournament";
import { calculateStandings, createMatchdayFixtures, getStageWinners, normalizeTournamentConfig, scheduleFixtures } from "./tournamentEngine";
import { calculateTournamentHonors } from "./tournamentHonors";

export function demoFixture(legs = 2): DemoSnapshot {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const tournament = { id: SHOWCASE_ID, name: "CHAMPIONS LOXA 2026", status: "active", format: legs === 2 ? "champions" : "grupos_eliminatoria", group_count: 8, teams_per_group: 4, qualifiers_per_group: 2, football_modality: 9, substitutes_count: 5, max_players_per_team: 25, court_count: 2, match_duration_minutes: 50, break_between_matches_minutes: 10, knockout_legs: legs, final_legs: 1, knockout_pairing_mode: "group_cross" };
  const teams = Array.from({ length: 32 }, (_, i) => ({ id: id(i + 1), tournament_id: SHOWCASE_ID, name: i === 0 ? "Manchester United" : `Club ${String(i + 1).padStart(2, "0")}`, group_name: String.fromCharCode(65 + Math.floor(i / 4)), competition_status: "active", manager_name: null }));
  const players = teams.flatMap((team, i) => Array.from({ length: 15 }, (_, j) => ({ id: id(1000 + i * 100 + j), tournament_id: SHOWCASE_ID, team_id: team.id, full_name: i === 0 && j === 6 ? "Cristiano Ronaldo" : `Jugador ${i + 1} ${j + 1}`, cedula: `DEMO-${i}-${j}`, jersey_number: j + 1, eligibility_status: "active" })));
  const matches: any[] = [];
  for (let round = 1; round <= 3; round++) {
    const fixtures = createMatchdayFixtures(teams, matches, SHOWCASE_ID, round, "Fase de Grupos", { legs });
    matches.push(...scheduleFixtures(fixtures, `2026-08-${round === 1 ? "08" : round === 2 ? "15" : "22"}`, "09:00", normalizeTournamentConfig(tournament)).map((match, index) => ({ ...match, id: id(10000 + round * 100 + index), status: round === 1 ? "finished" : "scheduled", home_goals: round === 1 ? 2 : 0, away_goals: round === 1 ? 1 : 0, notes: "Demostración" })));
  }
  return { tournament, teams, players, matches, events: [] };
}

function apply(snapshot: DemoSnapshot, plan: ReturnType<typeof buildDemoSeason>): DemoSnapshot {
  const updates = new Map(plan.roleUpdates.map(event => [event.id, event.player_role]));
  return { tournament: { ...snapshot.tournament, status: "finished" }, teams: snapshot.teams.map(team => ({ ...team, manager_name: plan.managers.find(manager => manager.id === team.id)?.manager_name || team.manager_name })), players: [...snapshot.players, ...plan.players], matches: plan.matches, events: [...snapshot.events.map(event => ({ ...event, player_role: updates.get(event.id) || event.player_role })), ...plan.events] };
}

describe("complete showcase season", () => {
  it("completes weekly groups and home-away knockout rounds without changing the source", () => {
    const snapshot = demoFixture();
    const before = JSON.stringify(snapshot);
    const plan = buildDemoSeason(snapshot);
    expect(JSON.stringify(snapshot)).toBe(before);
    expect(plan.matches).toHaveLength(125);
    expect(plan.summary.matchdays).toBe(13);
    expect(new Set(plan.matches.map(match => `${match.stage}:${match.home_team_id}:${match.away_team_id}`)).size).toBe(125);
    expect(plan.matches.every(match => match.status === "finished")).toBe(true);
    const merged = apply(snapshot, plan);
    const groups = calculateStandings(merged.teams, merged.matches.filter(match => match.stage.startsWith("Fase de Grupos")), merged.events, snapshot.tournament);
    expect(Object.values(groups).flat().every(team => team.pj === 6)).toBe(true);
    expect(getStageWinners(merged.matches, merged.teams, "Final")).toHaveLength(1);
    for (const match of snapshot.matches.filter(match => match.status === "finished")) expect(plan.matches.find(item => item.id === match.id)).toMatchObject({ home_goals: match.home_goals, away_goals: match.away_goals, match_date: match.match_date });
    for (const match of plan.matches) {
      const expectedDay = new Date("2026-08-08T14:00:00Z"); expectedDay.setUTCDate(expectedDay.getUTCDate() + (match.matchday - 1) * 7);
      expect(match.match_date.slice(0, 10)).toBe(expectedDay.toISOString().slice(0, 10));
    }
  });

  it("matches every score with goals and every participant with one club", () => {
    const source = demoFixture(1); const plan = buildDemoSeason(source); const merged = apply(source, plan);
    expect(plan.matches).toHaveLength(63);
    for (const match of plan.matches) for (const teamId of [match.home_team_id, match.away_team_id]) {
      const events = merged.events.filter(event => event.match_id === match.id && event.team_id === teamId);
      expect(events.filter(event => event.event_type === "gol").length).toBe(teamId === match.home_team_id ? match.home_goals : match.away_goals);
      const participants = events.filter(event => event.event_type === "participacion");
      expect(participants.length).toBeGreaterThanOrEqual(9); expect(participants.length).toBeLessThanOrEqual(14);
      expect(participants.filter(event => event.player_role === "goalkeeper")).toHaveLength(1);
      expect(events.every(event => merged.players.find(player => player.id === event.player_id)?.team_id === teamId)).toBe(true);
    }
    const honors = calculateTournamentHonors(merged.teams, merged.players, merged.matches, merged.events);
    expect(honors.scorers[0]?.goals).toBeGreaterThan(0); expect(honors.goalkeepers.length).toBeGreaterThan(0); expect(honors.championManager?.name).toBeTruthy();
  });

  it("can be executed again without repeating players, matches or events", () => {
    const source = demoFixture(); const first = buildDemoSeason(source); const second = buildDemoSeason(apply(source, first));
    expect(second.players).toHaveLength(0); expect(second.events).toHaveLength(0); expect(second.roleUpdates).toHaveLength(0);
    expect(second.matches).toEqual(first.matches); expect(second.summary.champion).toBe(first.summary.champion);
  });

  it("refuses non-demo tournaments and players with duplicate identification", () => {
    const source = demoFixture(); source.tournament.id = "another-id";
    expect(() => buildDemoSeason(source)).toThrow("solo admite");
    const duplicate = demoFixture(); duplicate.players[1].cedula = ` ${duplicate.players[0].cedula.toUpperCase()} `;
    expect(() => buildDemoSeason(duplicate)).toThrow("repetidas");
  });
});
