import { Award, Goal, ShieldCheck, Trophy, Users } from "lucide-react";
import type { calculateTournamentHonors } from "@/lib/tournamentHonors";

type Honors = ReturnType<typeof calculateTournamentHonors>;
export function TournamentHonors({ honors, demo = false, theme = "admin" }: { honors: Honors | null; demo?: boolean; theme?: "admin" | "public" }) {
  if (!honors) return null;
  const scorer = honors.scorers[0];
  const keeper = honors.goalkeepers[0];
  const tiedScorers = scorer ? honors.scorers.filter(player => player.goals === scorer.goals) : [];
  const awards = [
    honors.champion && { label: "Campeón", name: honors.champion.name, detail: "Título del torneo", icon: Trophy },
    honors.runnerUp && { label: "Subcampeón", name: honors.runnerUp.name, detail: "Finalista", icon: Award },
    scorer && { label: tiedScorers.length > 1 ? "Goleadores empatados" : "Goleador", name: tiedScorers.map(player => player.name).join(", "), detail: `${scorer.goals} goles · ${scorer.team}${tiedScorers.length > 1 ? " y otros" : ""}`, icon: Goal },
    keeper && { label: "Arquero menos batido", name: keeper.name, detail: `${keeper.team} · ${keeper.conceded} GC / ${keeper.matches} PJ · ${keeper.average.toFixed(2)} GC/PJ`, icon: ShieldCheck },
    honors.championManager && { label: demo ? "Mejor dirigente · Demo" : "Dirigente del campeón", name: honors.championManager.name, detail: `${honors.championManager.team}${demo ? " · Reconocimiento ficticio" : ""}`, icon: Users },
  ].filter(Boolean) as { label: string; name: string; detail: string; icon: typeof Trophy }[];
  if (!awards.length) return null;
  const publicTheme = theme === "public";
  return (
    <section aria-label="Reconocimientos del torneo" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {awards.map(award => (
        <article key={award.label} className={`min-w-0 rounded-lg border p-4 ${publicTheme ? "border-[#343434] bg-[#141414] text-white" : "border-[var(--admin-border)] bg-[var(--admin-surface)] text-[var(--admin-text)]"}`}>
          <div className="mb-3 flex items-center gap-2 text-[#b78916]"><award.icon size={18} aria-hidden="true" /><h3 className="text-xs font-bold uppercase">{award.label}</h3></div>
          <p className="break-words text-lg font-bold leading-snug">{award.name}</p>
          <p className={`mt-2 break-words text-xs leading-relaxed ${publicTheme ? "text-gray-400" : "text-[var(--admin-muted)]"}`}>{award.detail}</p>
        </article>
      ))}
    </section>
  );
}
