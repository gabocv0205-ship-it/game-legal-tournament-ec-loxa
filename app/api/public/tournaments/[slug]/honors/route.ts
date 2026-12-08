import { NextResponse } from "next/server";
import { loadPublicTournamentHonors } from "@/lib/publicTournamentHonors";

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const honors = await loadPublicTournamentHonors(slug);
    return NextResponse.json({ honors }, { status: honors ? 200 : 404, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "No se pudieron cargar los reconocimientos." }, { status: 503 });
  }
}
