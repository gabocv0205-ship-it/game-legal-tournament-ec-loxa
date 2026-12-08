import { NextResponse } from "next/server";
import { loadPublicTournamentHonors } from "@/lib/publicTournamentHonors";

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const honors = await loadPublicTournamentHonors(slug);
    return NextResponse.json({
      scorers: (honors?.scorers || []).slice(0, 10).map(player => ({ id: player.id, name: player.name, team: player.team, goles: player.goals })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "No se pudieron cargar los goleadores.", scorers: [] }, { status: 503 });
  }
}
