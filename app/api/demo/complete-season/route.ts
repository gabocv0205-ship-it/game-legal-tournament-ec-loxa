import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { rejectCrossOriginRequest } from "@/lib/security";
import { buildDemoSeason } from "@/lib/demoSeason";
export const maxDuration = 60;

export async function POST(request: Request) {
  const originError = rejectCrossOriginRequest(request);
  if (originError) return originError;
  const store = await cookies();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !key) return NextResponse.json({ error: "Configuración incompleta." }, { status: 500 });
  const client = createServerClient(url, anon, { cookies: { getAll: () => store.getAll() } });
  const { data: { user } } = await client.auth.getUser();
  if (!user) return NextResponse.json({ error: "Debes iniciar sesión." }, { status: 401 });
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "superadmin") return NextResponse.json({ error: "Solo el superadministrador puede completar la demo." }, { status: 403 });
  try {
    const { data: snapshot, error: readError } = await admin.rpc("showcase_season_snapshot");
    if (readError) return NextResponse.json({ error: "Instala primero supabase/showcase_season_tools.sql en el editor SQL de Supabase." }, { status: 409 });
    if (!snapshot?.tournament) return NextResponse.json({ error: "No se encontró la demostración autorizada." }, { status: 404 });
    const plan = buildDemoSeason(snapshot);
    const { data: summary, error } = await admin.rpc("apply_showcase_season", { p_expected: snapshot, p_plan: plan });
    if (error) {
      console.error("Showcase completion rejected", { code: error.code, message: error.message });
      return NextResponse.json({ error: error.code === "40001" ? "La demo cambió. Recarga y vuelve a intentar." : "No se guardó la simulación: " + error.message }, { status: 409 });
    }
    return NextResponse.json({ summary, message: "Temporada ficticia guardada. No se modificaron torneos de clientes." });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "No se pudo preparar la demo." }, { status: 409 });
  }
}
