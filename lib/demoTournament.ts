export const SHOWCASE_ID = "a113a386-c04d-4670-a5fd-102746d5dc8e";
const SHOWCASE_SLUG = "torneo-a113a3";

export function isShowcaseTournament(tournament: { id?: string; slug?: string } | null | undefined) {
  return tournament?.id === SHOWCASE_ID || tournament?.slug === SHOWCASE_SLUG;
}

export function getTournamentRulesUrl(tournament: { id?: string; slug?: string; rules_url?: string | null } | null | undefined): string {
  if (tournament?.rules_url?.trim()) return tournament.rules_url;
  return isShowcaseTournament(tournament) ? "/demo/reglamento-champions-loxa-2026.pdf" : "";
}
