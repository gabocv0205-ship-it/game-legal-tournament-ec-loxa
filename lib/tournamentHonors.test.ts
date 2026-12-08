import { describe, expect, it } from "vitest";
import { calculateTournamentHonors } from "./tournamentHonors";
import { playerEligibilityLabel } from "./playerEligibility";

const teams = [{ id: "a", name: "Club A", manager_name: "Dirigente A" }, { id: "b", name: "Club B" }];
const players = [{ id: "p", team_id: "a", full_name: "Goleador A" }, { id: "g", team_id: "a", full_name: "Arquero A" }, { id: "other", team_id: "b", full_name: "Arquero B" }];
const final = { id: "m", home_team_id: "a", away_team_id: "b", stage: "Final", status: "finished", home_goals: 1, away_goals: 0 };
const events = [
  { match_id: "m", team_id: "a", player_id: "p", event_type: "gol" },
  { match_id: "m", team_id: "a", player_id: "g", event_type: "participacion", player_role: "goalkeeper" },
];
describe("tournament recognition", () => {
  it("uses completed events and confirmed goalkeepers, not shirt numbers", () => {
    const honors = calculateTournamentHonors(teams, players, [final], events);
    expect(honors.scorers[0]).toMatchObject({ name: "Goleador A", goals: 1, team: "Club A" });
    expect(honors.goalkeepers[0]).toMatchObject({ name: "Arquero A", conceded: 0, matches: 1, cleanSheets: 1 });
    expect(honors.champion?.name).toBe("Club A"); expect(honors.championManager?.name).toBe("Dirigente A");
    expect(calculateTournamentHonors(teams, players, [{ ...final, status: "scheduled" }], events).scorers).toHaveLength(0);
  });
  it("does not attribute a full game's goals to two different goalkeepers", () => {
    const honors = calculateTournamentHonors(teams, [...players, { id: "g2", team_id: "a", full_name: "Segundo arquero" }], [final], [...events, { match_id: "m", team_id: "a", player_id: "g2", event_type: "participacion", player_role: "goalkeeper" }]);
    expect(honors.goalkeepers).toHaveLength(0);
  });
  it("does not award a two-leg final after only the first game", () => {
    expect(calculateTournamentHonors(teams, players, [final], events, { final_legs: 2 }).champion).toBeNull();
  });
  it("ignores events assigned to another player's team", () => {
    expect(calculateTournamentHonors(teams, players, [final], [{ ...events[0], team_id: "b" }]).scorers).toHaveLength(0);
  });
  it("prints the actual eligibility status on a player card", () => {
    expect(playerEligibilityLabel({ eligibility_status: "expelled" })).toBe("Expulsado del torneo");
    expect(playerEligibilityLabel({ eligibility_status: "ineligible" })).toBe("No habilitado");
    expect(playerEligibilityLabel({ eligibility_status: "suspended" })).toBe("Suspendido");
  });
});
