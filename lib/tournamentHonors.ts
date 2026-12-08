import { getStageWinners } from "./tournamentEngine";

export function calculateTournamentHonors(teams: any[], players: any[], matches: any[], events: any[], config: { final_legs?: number } = {}) {
  const completed = matches.filter(match => match.status === "finished");
  const completedById = new Map(completed.map(match => [match.id, match]));
  const playerById = new Map(players.map(player => [player.id, player]));
  const teamById = new Map(teams.map(team => [team.id, team]));
  const goals = new Map<string, number>();
  const keeperGames = new Map<string, Map<string, number>>();
  const discipline = new Map<string, number>();
  const keepersPerSide = new Map<string, Set<string>>();
  events.filter(event => event.event_type === "participacion" && event.player_role === "goalkeeper").forEach(event => {
    const key = `${event.match_id}:${event.team_id}`;
    const ids = keepersPerSide.get(key) || new Set<string>();
    ids.add(event.player_id);
    keepersPerSide.set(key, ids);
  });
  events.forEach(event => {
    const match = completedById.get(event.match_id);
    const player = playerById.get(event.player_id);
    if (!match || !player || player.team_id !== event.team_id || ![match.home_team_id, match.away_team_id].includes(event.team_id)) return;
    if (event.event_type === "gol") goals.set(player.id, (goals.get(player.id) || 0) + 1);
    if (event.event_type === "amarilla" || event.event_type === "roja") discipline.set(event.team_id, (discipline.get(event.team_id) || 0) + (event.event_type === "roja" ? 3 : 1));
    if (event.event_type === "participacion" && event.player_role === "goalkeeper" && keepersPerSide.get(`${event.match_id}:${event.team_id}`)?.size === 1) {
      const games = keeperGames.get(player.id) || new Map<string, number>();
      games.set(match.id, Number(match.home_team_id === event.team_id ? match.away_goals : match.home_goals) || 0);
      keeperGames.set(player.id, games);
    }
  });
  const scoring = [...goals.entries()].map(([id, total]) => ({ id, name: playerById.get(id)?.full_name || "Jugador", team: teamById.get(playerById.get(id)?.team_id)?.name || "Equipo", goals: total }))
    .sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name));
  const maxKeeperGames = Math.max(0, ...[...keeperGames.values()].map(games => games.size));
  const minimumKeeperGames = Math.max(1, Math.ceil(maxKeeperGames / 2));
  const goalkeepers = [...keeperGames.entries()]
    .filter(([, games]) => games.size >= minimumKeeperGames)
    .map(([id, games]) => {
      const conceded = [...games.values()].reduce((total, goals) => total + goals, 0);
      return { id, name: playerById.get(id)?.full_name || "Arquero", team: teamById.get(playerById.get(id)?.team_id)?.name || "Equipo", matches: games.size, conceded, average: conceded / games.size, cleanSheets: [...games.values()].filter(goals => goals === 0).length };
    }).sort((a, b) => a.average - b.average || b.cleanSheets - a.cleanSheets || b.matches - a.matches || a.name.localeCompare(b.name));
  const finals = matches.filter(match => match.stage === "Final" || match.stage === "Final (Vuelta)");
  const finalComplete = finals.length === Math.max(1, Number(config.final_legs || 1)) && finals.every(match => match.status === "finished");
  const champion = finalComplete ? getStageWinners(matches, teams, "Final")[0] || null : null;
  const finalists = matches.filter(match => match.stage === "Final").flatMap(match => [match.home_team_id, match.away_team_id]);
  const runnerUp = champion ? teamById.get(finalists.find(id => id !== champion.id)) || null : null;
  const fairPlay = teams.filter(team => completed.some(match => [match.home_team_id, match.away_team_id].includes(team.id)))
    .map(team => ({ id: team.id, name: team.name, points: discipline.get(team.id) || 0 }))
    .sort((a, b) => a.points - b.points || a.name.localeCompare(b.name));
  return {
    champion: champion ? { id: champion.id, name: champion.name, shield_url: champion.shield_url || null } : null,
    runnerUp: runnerUp ? { id: runnerUp.id, name: runnerUp.name } : null,
    scorers: scoring,
    goalkeepers,
    fairPlay,
    championManager: champion?.manager_name ? { name: champion.manager_name, team: champion.name } : null,
    minimumKeeperGames,
  };
}
