import { createHash } from "node:crypto";
import { SHOWCASE_ID } from "./demoTournament";
import { calculateStandings, createMatchdayFixtures, createGroupSequenceKnockoutFixtures, createKnockoutFixtures, getQualifiedTeams, getStageWinners, getSuspendedPlayerIdsForMatch, isGroupStageComplete, normalizeTournamentConfig, scheduleFixtures, validateManualMatch } from "./tournamentEngine";
import { calculateTournamentHonors } from "./tournamentHonors";
import { playerEligibilityLabel } from "./playerEligibility";

export type DemoSnapshot = { tournament: any; teams: any[]; players: any[]; matches: any[]; events: any[] };
export type DemoSeasonPlan = { players: any[]; matches: any[]; events: any[]; roleUpdates: any[]; managers: any[]; summary: any };
const normalized = (value: unknown) => String(value || "").trim().toLowerCase();
const baseStage = (stage: string) => String(stage).replace(/\s+\(Vuelta\)$/i, "");
const numberFor = (key: string) => Number.parseInt(createHash("sha256").update(key).digest("hex").slice(0, 8), 16);
const stableId = (key: string) => {
  const hash = createHash("sha256").update(`gamelegal-showcase-v1:${key}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
};

export function buildDemoSeason(snapshot: DemoSnapshot): DemoSeasonPlan {
  const { tournament } = snapshot;
  const teams = snapshot.teams.map(team => ({ ...team }));
  if (tournament?.id !== SHOWCASE_ID || normalized(tournament.name) !== "champions loxa 2026" || ["deleted", "archived"].includes(tournament.status)) throw new Error("Esta operación solo admite la demostración CHAMPIONS LOXA 2026.");
  const rules = normalizeTournamentConfig(tournament);
  if (teams.length !== rules.group_count * rules.teams_per_group || rules.teams_per_group < 2) throw new Error("La cantidad de equipos no coincide con los grupos configurados.");
  if (teams.some(team => team.competition_status && team.competition_status !== "active")) throw new Error("La demo tiene equipos suspendidos o eliminados; revisa su estado antes de simular.");
  const grouped = calculateStandings(teams, [], [], rules);
  if (Object.keys(grouped).length !== rules.group_count || Object.values(grouped).some(group => group.length !== rules.teams_per_group)) throw new Error("Los grupos deben estar completos antes de continuar la demo.");
  const identifiers = new Set<string>();
  const jerseys = new Set<string>();
  const players = snapshot.players.map(player => ({ ...player }));
  players.forEach(player => {
    const document = normalized(player.cedula);
    if (!document || identifiers.has(document)) throw new Error("Hay identificaciones vacías o repetidas. No se modificó ningún jugador.");
    identifiers.add(document);
    if (!teams.some(team => team.id === player.team_id)) throw new Error("Un jugador pertenece a un equipo ajeno a la demo.");
    if (player.jersey_number != null) {
      const key = `${player.team_id}:${player.jersey_number}`;
      if (jerseys.has(key)) throw new Error("Hay dorsales repetidos en un equipo.");
      jerseys.add(key);
    }
  });
  const events = snapshot.events.map(event => ({ ...event }));
  const matches = snapshot.matches.map(match => ({ ...match }));
  const plan: DemoSeasonPlan = { players: [], matches: [], events: [], roleUpdates: [], managers: [], summary: {} };
  const goalkeeper = new Map<string, string>();
  [...teams].sort((a, b) => a.id.localeCompare(b.id)).forEach((team, index) => {
    const roster = players.filter(player => player.team_id === team.id);
    let keeper = roster.find(player => normalized(player.cedula).startsWith("demo-gk-"))
      || roster.find(player => normalized(player.full_name) === "edwin van der sar")
      || roster.find(player => events.some(event => event.player_id === player.id && event.player_role === "goalkeeper"));
    if (!keeper) {
      if (roster.length >= rules.max_players_per_team) throw new Error(`No hay cupo para el arquero ficticio de ${team.name}.`);
      const firstNames = ["Mateo", "Andrés", "Diego", "Samuel", "Nicolás", "Joaquín", "Esteban", "Martín"];
      const lastNames = ["Rivera", "Mendoza", "Salazar", "Cabrera"];
      const shirt = Array.from({ length: 99 }, (_, i) => i + 1).find(number => !roster.some(player => Number(player.jersey_number) === number));
      if (!shirt) throw new Error(`No hay un dorsal libre en ${team.name}.`);
      keeper = { id: stableId(`goalkeeper:${team.id}`), tournament_id: SHOWCASE_ID, team_id: team.id, full_name: `${firstNames[index % 8]} ${lastNames[Math.floor(index / 8) % 4]}`, cedula: `DEMO-GK-${String(index + 1).padStart(3, "0")}`, jersey_number: shirt, eligibility_status: "active" };
      if (identifiers.has(normalized(keeper.cedula))) throw new Error("La identificación del arquero demo ya pertenece a otro jugador.");
      identifiers.add(normalized(keeper.cedula));
      players.push(keeper); plan.players.push(keeper);
    }
    goalkeeper.set(team.id, keeper.id);
    if (!String(team.manager_name || "").trim()) {
      const name = `${["Carlos", "Javier", "Pablo", "Mauricio", "Fernando", "Gonzalo", "Ricardo", "Hugo"][index % 8]} ${["Andrade", "Vega", "Torres", "Cueva"][Math.floor(index / 8) % 4]}`;
      team.manager_name = name;
      plan.managers.push({ id: team.id, manager_name: name });
    }
  });

  const first = matches.filter(match => baseStage(match.stage) === "Fase de Grupos" && match.match_date).sort((a, b) => String(a.match_date).localeCompare(String(b.match_date)))[0];
  if (!first) throw new Error("La demo debe tener una primera jornada con fecha para conservar su secuencia semanal.");
  const dayParts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(first.match_date));
  const part = (type: string) => dayParts.find(item => item.type === type)?.value;
  const firstDay = `${part("year")}-${part("month")}-${part("day")}`;
  const groupLegs = ["sudamericana", "libertadores", "champions", "europa_league"].includes(rules.format) ? 2 : 1;
  const groupRounds = (rules.teams_per_group - (rules.teams_per_group % 2 === 0 ? 1 : 0)) * groupLegs;
  for (let round = 1; round <= groupRounds; round++) {
    createMatchdayFixtures(teams, matches, SHOWCASE_ID, round, "Fase de Grupos", { legs: groupLegs }).forEach(fixture => matches.push({ ...fixture, id: stableId(`match:${fixture.stage}:${fixture.home_team_id}:${fixture.away_team_id}`), status: "scheduled" }));
  }
  const strength = (id: string) => normalized(teams.find(team => team.id === id)?.name) === "manchester united" ? 120 : 40 + numberFor(id) % 60;
  const addEvent = (event: any) => { events.push(event); plan.events.push(event); };
  const finishRound = (fixtures: any[], round: number) => {
    const day = new Date(`${firstDay}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + (round - 1) * 7);
    const scheduled = scheduleFixtures([...fixtures].sort((a, b) => a.id.localeCompare(b.id)), day.toISOString().slice(0, 10), "09:00", rules);
    scheduled.forEach(scheduledMatch => {
      const match = matches.find(item => item.id === scheduledMatch.id)!;
      const wasFinished = match.status === "finished";
      if (!wasFinished) {
        Object.assign(match, { match_date: scheduledMatch.match_date, court: scheduledMatch.court, matchday: round });
        const difference = strength(match.home_team_id) - strength(match.away_team_id);
        const strongHome = difference > 0 || (difference === 0 && match.home_team_id.localeCompare(match.away_team_id) < 0);
        const high = 2 + numberFor(match.id) % 3;
        const low = numberFor(`${match.id}:away`) % 2;
        match.home_goals = strongHome ? high : low;
        match.away_goals = strongHome ? low : high;
        match.notes = [match.notes, "DEMO: resultado ficticio de temporada completa"].filter(Boolean).join(" | ");
      }
      const conflicts = validateManualMatch(match, matches, rules.match_duration_minutes, { maxLegs: baseStage(match.stage) === "Fase de Grupos" ? groupLegs : baseStage(match.stage) === "Final" ? rules.final_legs : rules.knockout_legs, ignoreMatchId: match.id });
      if (conflicts) throw new Error(`Conflicto en jornada ${round}: ${conflicts}`);
      const suspended = getSuspendedPlayerIdsForMatch(events, matches, rules, match);
      for (const teamId of [match.home_team_id, match.away_team_id]) {
        const roster = players.filter(player => player.team_id === teamId && playerEligibilityLabel(player) === "Activo" && !suspended.has(player.id));
        const keeperId = goalkeeper.get(teamId)!;
        const keeper = roster.find(player => player.id === keeperId);
        if (!keeper) throw new Error("El arquero de la demo no está habilitado para un partido.");
        const scorers = roster.filter(player => player.id !== keeperId).sort((a, b) => Number(normalized(b.full_name) === "cristiano ronaldo") - Number(normalized(a.full_name) === "cristiano ronaldo") || a.full_name.localeCompare(b.full_name));
        const total = Number(match.home_team_id === teamId ? match.home_goals : match.away_goals);
        const goals = events.filter(event => event.match_id === match.id && event.team_id === teamId && event.event_type === "gol");
        if (goals.length > total) throw new Error("Un marcador no coincide con los goles ya registrados. Se requiere revisión manual.");
        if (!scorers.length) throw new Error("No hay jugadores habilitados para registrar goles.");
        for (let goal = goals.length; goal < total; goal++) {
          const player = scorers[goal % 3 === 2 && scorers.length > 1 ? 1 : 0];
          addEvent({ id: stableId(`goal:${match.id}:${teamId}:${goal}`), match_id: match.id, player_id: player.id, team_id: teamId, event_type: "gol", minute: null, player_role: null });
        }
        const required = new Set(events.filter(event => event.match_id === match.id && event.team_id === teamId && event.player_id).map(event => event.player_id));
        if ([...required].some(id => !roster.some(player => player.id === id))) throw new Error("Hay un evento de un jugador no habilitado en un partido existente.");
        required.add(keeperId);
        const cap = Math.min(rules.max_players_per_team, rules.football_modality + rules.substitutes_count);
        if (required.size > cap || roster.length < rules.football_modality) throw new Error("La convocatoria no cumple los cupos configurados.");
        for (const player of scorers) { if (required.size >= Math.min(cap, roster.length)) break; required.add(player.id); }
        for (const playerId of required) {
          const role = playerId === keeperId ? "goalkeeper" : "outfield";
          const existing = events.find(event => event.match_id === match.id && event.player_id === playerId && event.event_type === "participacion");
          if (existing) {
            if (existing.player_role == null) { existing.player_role = role; plan.roleUpdates.push({ id: existing.id, player_role: role }); }
          } else addEvent({ id: stableId(`participation:${match.id}:${playerId}`), match_id: match.id, player_id: playerId, team_id: teamId, event_type: "participacion", minute: null, player_role: role });
        }
        const incident = numberFor(`${match.id}:${teamId}:card`) % 24;
        if (!wasFinished && incident < 6) {
          const playerId = [...required].filter(id => id !== keeperId).pop()!;
          const type = incident === 0 ? "roja" : "amarilla";
          for (let card = 0; card < (incident === 1 ? 2 : 1); card++) {
            addEvent({ id: stableId(`card:${match.id}:${teamId}:${type}:${card}`), match_id: match.id, player_id: playerId, team_id: teamId, event_type: type, minute: null, player_role: null });
          }
        }
      }
      match.status = "finished";
      plan.matches.push({ id: match.id, tournament_id: SHOWCASE_ID, home_team_id: match.home_team_id, away_team_id: match.away_team_id, matchday: match.matchday, stage: match.stage, match_date: match.match_date, court: match.court, home_goals: match.home_goals, away_goals: match.away_goals, notes: match.notes || null, status: "finished", resolved_by_penalties: Boolean(match.resolved_by_penalties), home_penalties: match.home_penalties ?? null, away_penalties: match.away_penalties ?? null });
    });
  };
  for (let round = 1; round <= groupRounds; round++) finishRound(matches.filter(match => baseStage(match.stage) === "Fase de Grupos" && Number(match.matchday) === round), round);
  if (!isGroupStageComplete(teams, matches, groupLegs)) throw new Error("No están completos todos los cruces de grupos.");
  const groups = calculateStandings(teams, matches.filter(match => baseStage(match.stage) === "Fase de Grupos"), events, rules);
  let advancing = getQualifiedTeams(groups);
  if (advancing.length < 2 || (advancing.length & (advancing.length - 1)) !== 0) throw new Error("La cantidad de clasificados debe permitir un cuadro eliminatorio completo.");
  let round = groupRounds + 1;
  let firstStage = true;
  while (advancing.length >= 2) {
    const stage = advancing.length === 2 ? "Final" : advancing.length === 4 ? "Semifinal" : advancing.length === 8 ? "Cuartos de Final" : "Octavos de Final";
    const legs = stage === "Final" ? rules.final_legs : rules.knockout_legs;
    const fixtures = firstStage && rules.knockout_pairing_mode === "group_cross"
      ? createGroupSequenceKnockoutFixtures(groups, SHOWCASE_ID, stage, round, legs)
      : createKnockoutFixtures(advancing, SHOWCASE_ID, stage, round, legs);
    firstStage = false;
    for (const fixture of fixtures) {
      const existing = matches.find(match => match.stage === fixture.stage && match.home_team_id === fixture.home_team_id && match.away_team_id === fixture.away_team_id);
      if (existing) { if (Number(existing.matchday) !== fixture.matchday) throw new Error("Un cruce eliminatorio existente usa otra jornada. No se sobrescribió."); }
      else matches.push({ ...fixture, id: stableId(`match:${fixture.stage}:${fixture.home_team_id}:${fixture.away_team_id}`), status: "scheduled" });
    }
    for (let leg = 0; leg < legs; leg++) finishRound(matches.filter(match => baseStage(match.stage) === stage && Number(match.matchday) === round + leg), round + leg);
    const bracketOrder = new Map<string, number>();
    fixtures.filter(fixture => fixture.stage === stage).forEach((fixture, index) => {
      bracketOrder.set(fixture.home_team_id, index); bracketOrder.set(fixture.away_team_id, index);
    });
    advancing = getStageWinners(matches, teams, stage).sort((a, b) => (bracketOrder.get(a.id) ?? 999) - (bracketOrder.get(b.id) ?? 999));
    if (advancing.length !== fixtures.length / legs) throw new Error("Una eliminatoria no tiene ganador inequívoco.");
    round += legs;
    if (stage === "Final") break;
  }
  if (plan.matches.length !== matches.length || new Set(plan.matches.map(match => match.id)).size !== matches.length) throw new Error("Hay partidos fuera de la secuencia o duplicados; se requiere revisión.");
  const honors = calculateTournamentHonors(teams, players, matches, events, rules);
  if (!honors.champion) throw new Error("No se pudo determinar el campeón.");
  plan.summary = { matches: matches.length, newPlayers: plan.players.length, newEvents: plan.events.length, matchdays: round - 1, champion: honors.champion.name, topScorer: honors.scorers[0]?.name || null, goalkeeper: honors.goalkeepers[0]?.name || null };
  return plan;
}
