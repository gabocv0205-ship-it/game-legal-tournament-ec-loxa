import { createServerClient } from "@supabase/ssr";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { rejectCrossOriginRequest } from "@/lib/security";

export async function POST(request: Request) {
  const originError = rejectCrossOriginRequest(request);
  if (originError) return originError;

  const cookieStore = await cookies();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey) return NextResponse.json({ error: "Configuración incompleta" }, { status: 500 });

  const supabase = createServerClient(url, anonKey, { cookies: { getAll: () => cookieStore.getAll() } });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Mensaje inválido" }, { status: 400 });
  const message = String(body.message || "").slice(0, 1000);
  if (!message) return NextResponse.json({ error: "Mensaje inválido" }, { status: 400 });

  const path = String(body.path || "").slice(0, 300);
  const digest = String(body.digest || "").slice(0, 200) || null;
  console.error("Client runtime error", { message, path, digest });
  if (!serviceKey) return NextResponse.json({ success: true, persisted: false }, { status: 202 });

  const admin = createAdminClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { error } = await admin.from("app_error_log").insert({
    user_id: user.id,
    path,
    message,
    digest,
    metadata: { userAgent: request.headers.get("user-agent") },
  });
  if (error) {
    console.warn("Client incident stored in runtime logs only", { code: error.code });
    return NextResponse.json({ success: true, persisted: false }, { status: 202 });
  }
  return NextResponse.json({ success: true });
}
