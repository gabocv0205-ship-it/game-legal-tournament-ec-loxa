"use client";
import React, { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { supabase } from "@/lib/supabase";
import { calculateStandings, getSuspensionInfoForMatch, isGroupStageMatch, normalizeTournamentConfig } from "@/lib/tournamentEngine";
import { calculateTournamentHonors } from "@/lib/tournamentHonors";
import { TournamentHonors } from "@/components/TournamentHonors";
import { isShowcaseTournament } from "@/lib/demoTournament";
import { readAllRows } from "@/lib/readAllRows";
import { capturePoster, downloadPosterCanvas } from "@/lib/posterExport";
import { clearActiveTournament, getAccessibleTournament } from "@/lib/tenantAccess";

export default function EstadisticasPage() {
  const [torneoId, setTorneoId] = useState<string | null>(null);
  const [tabla, setTabla] = useState<any[]>([]);
  const [goleadores, setGoleadores] = useState<any[]>([]);
  const [estadisticasJugadores, setEstadisticasJugadores] = useState<any[]>([]);
  const [sanciones, setSanciones] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [llaves, setLlaves] = useState<any[]>([]);
  const [honors, setHonors] = useState<ReturnType<typeof calculateTournamentHonors> | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [nombreTorneo, setNombreTorneo] = useState("Torneo Oficial");
  const [fondoPosterUrl, setFondoPosterUrl] = useState("");
  const [anioTorneo, setAnioTorneo] = useState(new Date().getFullYear());
  const posterPosicionesRef = useRef<HTMLDivElement>(null);
  const posterGoleadoresRef = useRef<HTMLDivElement>(null);
  const posterFontFamily = '"Segoe UI", Arial, Helvetica, sans-serif';

  useEffect(() => {
    cargarEstadisticas();
  }, []);

  const cargarEstadisticas = async () => {
    setLoading(true);
    try {
      // 1. AISLAMIENTO SAAS: Identificar el torneo activo
      let activeId = typeof window !== 'undefined' ? localStorage.getItem('activeTournamentId') : null;
      
      if (!activeId) {
        setLoading(false);
        return;
      }

      const tournament = await getAccessibleTournament(supabase, activeId);
      if (!tournament) {
        clearActiveTournament();
        setTorneoId(null);
        setTabla([]);
        setGoleadores([]);
        setEstadisticasJugadores([]);
        setSanciones([]);
        setLlaves([]);
        setLoading(false);
        return;
      }
      
      setTorneoId(activeId);
      setIsDemo(isShowcaseTournament(tournament));
      const rules = normalizeTournamentConfig(tournament || {});
      setNombreTorneo(tournament?.name || "Torneo Oficial");
      setFondoPosterUrl(tournament?.match_poster_background_url || "");
      setAnioTorneo(rules.tournament_year);

      // 2. Obtener Todos los Equipos estrictamente de ESTE torneo
      const { data: teams } = await supabase.from("teams")
        .select("*")
        .eq("tournament_id", activeId);

      // 3. Obtener Partidos Finalizados de ESTE torneo
      const { data: matches } = await supabase.from("matches")
        .select("*, home:home_team_id(id, name, shield_url), away:away_team_id(id, name, shield_url)")
        .eq("tournament_id", activeId)
        .eq("status", "finished");
      const { data: allMatches } = await supabase.from("matches")
        .select("id, tournament_id, home_team_id, away_team_id, matchday, stage, status, match_date")
        .eq("tournament_id", activeId)
        .order("match_date", { ascending: true });
      const { data: knockoutMatches } = await supabase.from("matches")
        .select("*, home:home_team_id(id, name, shield_url), away:away_team_id(id, name, shield_url)")
        .eq("tournament_id", activeId)
        .neq("stage", "Fase de Grupos")
        .order("match_date", { ascending: true });
      setLlaves((knockoutMatches || []).filter(match => !isGroupStageMatch(match)));

      // 4. Obtener Eventos (Goles y Tarjetas)
      const matchIds = matches?.map(m => m.id) || [];
      let events: any[] = [];
      if (matchIds.length > 0) {
        const { data: eventsData, error } = await readAllRows((from, to) => supabase.from("match_events")
          .select("*, players(id, full_name), teams(name)")
          .in("match_id", matchIds).order("id").range(from, to));
        if (error) throw error;
        if (eventsData) events = eventsData;
      }

      // ==========================================
      // CÁLCULO DE LA TABLA DE POSICIONES GENERAL
      // ==========================================
      const stats: Record<string, any> = {};
      
      teams?.forEach(t => {
        stats[t.id] = { id: t.id, name: t.name, shield: t.shield_url, pj: 0, pg: 0, pe: 0, pp: 0, gf: 0, gc: 0, gd: 0, pts: 0 };
      });

      matches?.forEach(m => {
        const homeId = m.home_team_id;
        const awayId = m.away_team_id;
        const hGoals = m.home_goals || 0;
        const aGoals = m.away_goals || 0;

        if (stats[homeId] && stats[awayId]) {
          stats[homeId].pj++; stats[awayId].pj++;
          stats[homeId].gf += hGoals; stats[awayId].gf += aGoals;
          stats[homeId].gc += aGoals; stats[awayId].gc += hGoals;

          if (hGoals > aGoals) {
            stats[homeId].pg++; stats[homeId].pts += 3;
            stats[awayId].pp++;
          } else if (aGoals > hGoals) {
            stats[awayId].pg++; stats[awayId].pts += 3;
            stats[homeId].pp++;
          } else {
            stats[homeId].pe++; stats[homeId].pts += 1;
            stats[awayId].pe++; stats[awayId].pts += 1;
          }
        }
      });

      const { data: roster } = await supabase.from("players").select("id, full_name, team_id").eq("tournament_id", activeId);
      const finishedById = new Map((matches || []).map(match => [match.id, match]));
      setHonors(calculateTournamentHonors(teams || [], roster || [], (allMatches || []).map(match => finishedById.get(match.id) || match), events, rules));
      const groupMatches = (matches || []).filter(isGroupStageMatch);
      const groupMatchIds = new Set(groupMatches.map(match => match.id));
      const groupEvents = events.filter(event => groupMatchIds.has(event.match_id));
      const groups = calculateStandings(teams || [], groupMatches, groupEvents, rules);
      setTabla(Object.values(groups).flat());

      // ==========================================
      // CÁLCULO DE GOLEADORES
      // ==========================================
      const golesObj: Record<string, any> = {};
      events.filter(e => e.event_type === 'gol').forEach(e => {
         const pId = e.player_id;
         if (!golesObj[pId]) {
            golesObj[pId] = { id: pId, name: e.players?.full_name || 'Desconocido', team: e.teams?.name || 'Sin Equipo', goles: 0 };
         }
         golesObj[pId].goles++;
      });
      setGoleadores(Object.values(golesObj).sort((a, b) => b.goles - a.goles).slice(0, 15));

      const jugadoresObj: Record<string, any> = {};
      events.forEach(e => {
        const pId = e.player_id;
        if (!pId) return;
        if (!jugadoresObj[pId]) {
          jugadoresObj[pId] = {
            id: pId,
            name: e.players?.full_name || "Desconocido",
            team: e.teams?.name || "Sin Equipo",
            partidos: new Set<string>(),
            goles: 0,
            amarillas: 0,
            rojas: 0,
          };
        }
        if (["participacion", "gol", "amarilla", "roja", "mvp"].includes(e.event_type)) {
          jugadoresObj[pId].partidos.add(e.match_id);
        }
        if (e.event_type === "gol") jugadoresObj[pId].goles += 1;
        if (e.event_type === "amarilla") jugadoresObj[pId].amarillas += 1;
        if (e.event_type === "roja") jugadoresObj[pId].rojas += 1;
      });
      setEstadisticasJugadores(Object.values(jugadoresObj)
        .map((player: any) => ({ ...player, pj: player.partidos.size, partidos: undefined }))
        .sort((a: any, b: any) => b.pj - a.pj || b.goles - a.goles || a.name.localeCompare(b.name))
      );

      // ==========================================
      // CÁLCULO DE SANCIONES Y SUSPENSIONES
      // ==========================================
      const sancionesObj: Record<string, any> = {};
      events.filter(e => e.event_type === 'amarilla' || e.event_type === 'roja').forEach(e => {
         const pId = e.player_id;
         if (!sancionesObj[pId]) {
            sancionesObj[pId] = { id: pId, name: e.players?.full_name || 'Desconocido', team: e.teams?.name || 'Sin Equipo', amarillas: 0, rojas: 0 };
         }
         if (e.event_type === 'amarilla') sancionesObj[pId].amarillas++;
         if (e.event_type === 'roja') sancionesObj[pId].rojas++;
      });

      const proximosPartidos = [...(allMatches || [])]
        .filter((match: any) => match.status !== "finished")
        .sort((a: any, b: any) => new Date(a.match_date || 0).getTime() - new Date(b.match_date || 0).getTime());
      const siguienteJornada = proximosPartidos.length ? Number(proximosPartidos[0].matchday || 0) : null;
      const partidosSiguienteJornada = siguienteJornada === null
        ? []
        : proximosPartidos.filter((match: any) => Number(match.matchday || 0) === siguienteJornada);
      const suspensionPorJugador = new Map<string, any>();
      partidosSiguienteJornada.forEach((match: any) => {
        getSuspensionInfoForMatch(events, allMatches || [], rules, match).forEach((info, playerId) => {
          const current = suspensionPorJugador.get(playerId);
          if (!current || info.remainingMatches > current.remainingMatches) suspensionPorJugador.set(playerId, info);
        });
      });

      const sancionesArray = Object.values(sancionesObj).map(s => {
         const suspension = suspensionPorJugador.get(s.id);
         s.partidosSuspension = suspension?.remainingMatches || 0;
         s.motivo = suspension?.reason || "";
         s.disponibleJornada = suspension?.availableMatchday || null;
         s.suspendido = Boolean(suspension);
         return s;
      }).sort((a, b) => (b.suspendido === a.suspendido ? b.rojas - a.rojas : b.suspendido ? 1 : -1));

      setSanciones(sancionesArray);

    } catch (error) {
      console.error("Error cargando estadísticas", error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 space-y-4">
        <div className="w-12 h-12 border-4 border-[#D4A017] border-t-transparent rounded-full animate-spin"></div>
        <p className="text-[#D4A017] font-black uppercase tracking-widest text-sm animate-pulse">Calculando Estadísticas Oficiales...</p>
      </div>
    );
  }

  // Filtrar suspendidos para la alerta superior
  const suspendidosActivos = sanciones.filter(s => s.suspendido);
  const posicionesPorGrupo = tabla.reduce<Record<string, any[]>>((groups, team) => {
    (groups[team.group || "General"] ||= []).push(team);
    return groups;
  }, {});
  const gruposOrdenados = Object.entries(posicionesPorGrupo)
    .sort(([a], [b]) => a.localeCompare(b, "es", { numeric: true, sensitivity: "base" }));

  const descargarPosiciones = async () => {
    if (!posterPosicionesRef.current) return;
    setExportando(true);
    const poster = posterPosicionesRef.current;
    const previousStyle = {
      width: poster.style.width,
      minWidth: poster.style.minWidth,
    };
    try {
      poster.style.width = "1080px";
      poster.style.minWidth = "1080px";
      const ancho = poster.scrollWidth;
      const alto = poster.scrollHeight;
      const canvas = await capturePoster(poster, { backgroundColor: "#f4f7f2", colorScheme: "light", scale: 3, width: ancho, height: alto, windowWidth: ancho, windowHeight: alto });
      await downloadPosterCanvas(canvas, `Posiciones-${nombreTorneo}-${anioTorneo}`);
    } catch (error) {
      console.error("Error al generar el póster de posiciones", error);
      alert(`No se pudo generar el póster de posiciones: ${error instanceof Error ? error.message : "intenta nuevamente"}`);
    } finally {
      poster.style.width = previousStyle.width;
      poster.style.minWidth = previousStyle.minWidth;
      setExportando(false);
    }
  };

  const descargarGoleadores = async () => {
    if (!posterGoleadoresRef.current) return;
    setExportando(true);
    const poster = posterGoleadoresRef.current;
    try {
      const canvas = await capturePoster(poster, { backgroundColor: "#f6f8f5", scale: 3, width: 1080, height: 1350, windowWidth: 1080, windowHeight: 1350 });
      await downloadPosterCanvas(canvas, `Goleadores-${nombreTorneo}-${anioTorneo}`);
    } catch (error) {
      console.error("Error al generar el póster de goleadores", error);
      alert(`No se pudo generar el póster de goleadores: ${error instanceof Error ? error.message : "intenta nuevamente"}`);
    } finally {
      setExportando(false);
    }
  };

  return (
    <div className="space-y-8">
      <TournamentHonors honors={honors} demo={isDemo} />
      
      {/* HEADER Y ALERTAS */}
      <div className="border-b border-[#2E2E2E] pb-4">
        <h2 className="text-3xl font-black text-white uppercase tracking-wider">Centro de Estadísticas</h2>
        <p className="text-gray-400 font-bold text-sm mt-1">Clasificación, Goleadores y Tribunal de Disciplina</p>
      </div>

      {suspendidosActivos.length > 0 && (
        <div className="bg-red-900/20 border border-red-600/50 p-4 rounded-xl flex items-start gap-4 shadow-lg shadow-red-900/20">
          <div className="bg-red-600 p-2 rounded-lg text-xl">⚠️</div>
          <div>
            <h4 className="text-red-500 font-black uppercase tracking-widest text-sm">Alerta Disciplinaria</h4>
            <p className="text-gray-300 text-sm mt-1">Hay <span className="font-bold text-white">{suspendidosActivos.length} jugador(es)</span> suspendidos para la siguiente jornada programada. Cuando cumplan la sancion, volveran a estar habilitados automaticamente.</p>
          </div>
        </div>
      )}

      {/* TABLA DE POSICIONES GENERAL */}
      <div className="bg-[#1C1C1C] rounded-2xl border border-[#2E2E2E] overflow-hidden shadow-2xl">
        <div className="bg-[#141414] border-b border-[#2E2E2E] px-6 py-4">
           <h3 className="text-[#D4A017] font-black uppercase tracking-widest text-sm flex items-center gap-2">
             <span>🏆</span> Tabla de Posiciones Oficial
           </h3>
           <button onClick={descargarPosiciones} disabled={exportando || tabla.length === 0} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-blue-500 disabled:opacity-50">
             {exportando ? "Generando..." : "Descargar póster de posiciones"}
           </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-center text-sm text-white whitespace-nowrap">
            <thead className="bg-[#0a0a0a] text-gray-400 uppercase text-[10px] tracking-widest border-b border-[#2E2E2E]">
              <tr>
                <th className="px-4 py-3 text-center w-10">POS</th>
                <th className="px-4 py-3 text-left">Club</th>
                <th className="px-3 py-3" title="Partidos Jugados">PJ</th>
                <th className="px-3 py-3 text-green-500/70" title="Partidos Ganados">PG</th>
                <th className="px-3 py-3 text-yellow-500/70" title="Partidos Empatados">PE</th>
                <th className="px-3 py-3 text-red-500/70" title="Partidos Perdidos">PP</th>
                <th className="px-3 py-3" title="Goles a Favor">GF</th>
                <th className="px-3 py-3" title="Goles en Contra">GC</th>
                <th className="px-3 py-3" title="Gol Diferencia">GD</th>
                <th className="px-3 py-3" title="Puntos Fair Play (menos es mejor)">FP</th>
                <th className="px-4 py-3 font-black text-[#D4A017] text-xs">PTS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2E2E2E]">
              {gruposOrdenados.map(([grupo, equipos]) => (
                <React.Fragment key={grupo}>
                  <tr className="bg-[#0f0f0f]">
                    <td colSpan={11} className="px-4 py-3 text-left text-[#D4A017] font-black uppercase tracking-[0.25em] text-xs">
                      Grupo {grupo}
                    </td>
                  </tr>
                  {equipos.map((s, index) => (
                    <tr key={s.id} className={`hover:bg-[#141414] transition-colors border-l-4 ${s.classificationStatus === 'qualified' ? 'border-l-green-500' : s.classificationStatus === 'repechage' ? 'border-l-yellow-500' : 'border-l-gray-600'}`}>
                      <td className="px-4 py-3 font-black text-gray-500">{index + 1}</td>
                      <td className="px-4 py-3 text-left font-bold flex items-center gap-3">
                        {s.shield ? <Image src={s.shield} alt={`Escudo de ${s.name}`} width={24} height={24} unoptimized className="w-6 h-6 object-contain" /> : <div className="w-6 h-6 bg-[#2e2e2e] rounded-full"></div>}
                        <span className="uppercase tracking-wide">{s.name}</span>
                      </td>
                      <td className="px-3 py-3 font-bold">{s.pj}</td>
                      <td className="px-3 py-3 text-green-400">{s.pg}</td>
                      <td className="px-3 py-3 text-yellow-400">{s.pe}</td>
                      <td className="px-3 py-3 text-red-400">{s.pp}</td>
                      <td className="px-3 py-3 text-gray-300">{s.gf}</td>
                      <td className="px-3 py-3 text-gray-300">{s.gc}</td>
                      <td className="px-3 py-3 font-bold text-white">{s.gd > 0 ? `+${s.gd}` : s.gd}</td>
                      <td className="px-3 py-3 font-bold text-blue-300">{s.fairPlay}</td>
                      <td className="px-4 py-3 font-black text-lg text-[#D4A017] bg-[#D4A017]/5">{s.pts}</td>
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
          <div ref={posterGoleadoresRef} className="fixed -left-[9999px] top-0 w-[1080px] h-[1350px] overflow-hidden bg-[#f6f8f5] p-14 text-[#102016]" style={fondoPosterUrl ? { backgroundImage: `linear-gradient(rgba(246,248,245,.93), rgba(246,248,245,.98)), url("${fondoPosterUrl}")`, backgroundSize: "cover", backgroundPosition: "center", fontFamily: posterFontFamily } : { backgroundImage: "linear-gradient(180deg, #ffffff 0%, #edf4ee 100%)", fontFamily: posterFontFamily }}>
            <div className="absolute inset-8 rounded-[28px] border-[6px] border-[#12311f]" />
            <div className="absolute inset-14 rounded-[20px] border border-[#C99A1A]/55" />
            <div className="relative z-10 border-b-4 border-[#C99A1A] pb-8 text-center">
              <p className="text-[22px] font-black uppercase tracking-[0.35em] text-[#9B7411]">Tabla de goleadores</p>
              <h3 className="mx-auto mt-4 max-w-[860px] text-5xl font-black uppercase leading-tight text-[#102016]">{nombreTorneo}</h3>
              <p className="mt-3 text-lg font-black uppercase tracking-[0.22em] text-[#0b5b37]">Temporada {anioTorneo}</p>
            </div>
            <div className="relative z-10 mt-10 overflow-hidden rounded-[24px] border-2 border-[#12311f] bg-white shadow-[0_24px_55px_rgba(15,23,42,.18)]">
              <div className="grid grid-cols-[72px_1fr_260px_120px] bg-[#12311f] px-6 py-4 text-[14px] font-black uppercase tracking-[0.18em] text-white">
                <span>Pos</span>
                <span>Jugador</span>
                <span>Equipo</span>
                <span className="text-right">Goles</span>
              </div>
              {(goleadores.length ? goleadores : [{ id: "empty", name: "Sin goles registrados", team: "Esperando resultados", goles: 0 }]).slice(0, 10).map((g, index) => (
                <div key={g.id} className={`grid grid-cols-[72px_1fr_260px_120px] items-center gap-4 border-b border-[#d9e4d9] px-6 py-5 last:border-0 ${index === 0 ? "bg-[#fff8df]" : index % 2 ? "bg-[#f8fbf7]" : "bg-white"}`}>
                  <div className={`flex h-12 w-12 items-center justify-center rounded-full border-2 text-xl font-black shadow-[0_8px_18px_rgba(15,23,42,.18)] ${index === 0 ? "border-[#7A5808] bg-[#C99A1A] text-[#08120B]" : "border-[#C99A1A] bg-white text-[#102016]"}`}>{index + 1}</div>
                  <p className="break-words text-[28px] font-black uppercase leading-tight text-[#102016]">{g.name}</p>
                  <p className="break-words text-[20px] font-black uppercase leading-tight text-[#0b5b37]">{g.team}</p>
                  <p className="text-right text-5xl font-black text-[#102016]">{g.goles}</p>
                </div>
              ))}
            </div>
            <div className="absolute bottom-12 left-16 right-16 flex items-center justify-between border-t border-[#C99A1A]/45 pt-6 text-[13px] font-black uppercase tracking-[0.2em] text-[#9B7411]">
              <span>Game Legal Tournament</span>
              <span>Ranking oficial</span>
            </div>
          </div>
        </div>
      </div>

      <div ref={posterPosicionesRef} className="poster-export-light-canvas relative overflow-hidden rounded-2xl border-[10px] border-[#C99A1A] p-10 bg-[#f4f7f2] text-[#111827]" style={fondoPosterUrl ? { backgroundImage: `linear-gradient(rgba(244,247,242,.9), rgba(244,247,242,.96)), url("${fondoPosterUrl}")`, backgroundSize: "cover", backgroundPosition: "center", fontFamily: posterFontFamily } : { backgroundImage: "radial-gradient(circle at 12% 18%, rgba(212,160,23,.2), transparent 24%), radial-gradient(circle at 88% 84%, rgba(5,96,78,.18), transparent 24%), linear-gradient(145deg, #f8fbf7, #dde9e1 55%, #f8fbf7)", fontFamily: posterFontFamily }}>
        <div className="absolute inset-5 rounded-[26px] border-4 border-[#0B1620] pointer-events-none" />
        <div className="relative text-center mb-8">
          <p className="text-[14px] font-black uppercase tracking-[0.35em] text-[#9B7411]">Clasificacion oficial</p>
          <h3 className="text-4xl text-[#111827] font-black uppercase leading-tight mt-3">{nombreTorneo}</h3>
          <p className="text-[#9B7411] font-black uppercase text-base mt-1">Tabla de posiciones - {anioTorneo}</p>
          <div className="mt-5 mx-auto h-px max-w-2xl bg-[#C99A1A]/60" />
        </div>
        <div className="relative grid grid-cols-2 gap-5">
          {gruposOrdenados.map(([grupo, equipos]) => (
            <div key={grupo} className="position-poster-group overflow-hidden rounded-xl border border-[#12311f]/25 bg-white shadow-[0_14px_34px_rgba(15,23,42,.20)]">
              <div className="flex items-center justify-between border-b border-[#D4A017]/50 bg-[#102016] px-4 py-3">
                <span className="position-poster-group-title text-lg font-black uppercase text-white">Grupo {grupo}</span>
                <span className="text-[10px] font-black uppercase tracking-wider text-[#E7C36B]">Clasificacion oficial</span>
              </div>
              <div className="grid grid-cols-[22px_28px_minmax(0,1fr)_24px_22px_22px_22px_25px_25px_29px_27px_34px] items-center gap-1 bg-[#e8efe9] px-3 py-2 text-center text-[8px] font-black uppercase text-[#405348]">
                <span>#</span><span></span><span className="text-left">Equipo</span><span>PJ</span><span>G</span><span>E</span><span>P</span><span>GF</span><span>GC</span><span>DG</span><span>FP</span><span>PTS</span>
              </div>
              <div className="px-3 py-1.5">
                {equipos.map((team, index) => (
                  <div key={team.id} className={`grid grid-cols-[22px_28px_minmax(0,1fr)_24px_22px_22px_22px_25px_25px_29px_27px_34px] items-center gap-1 border-b border-slate-200 border-l-4 py-2 pl-1 pr-0.5 text-center last:border-b-0 ${team.classificationStatus === "qualified" ? "border-l-emerald-500 bg-emerald-50/60" : team.classificationStatus === "repechage" ? "border-l-amber-400 bg-amber-50/60" : "border-l-slate-300"}`}>
                    <span className="text-xs font-black text-slate-500">{index + 1}</span>
                    {team.shield ? <Image src={team.shield} alt={`Escudo de ${team.name}`} width={26} height={26} unoptimized crossOrigin="anonymous" className="h-7 w-7 object-contain" /> : <div className="h-7 w-7 rounded-full bg-slate-200" />}
                    <span className="min-w-0 break-words text-left text-[11px] font-black uppercase leading-tight text-[#111827]">{team.name}</span>
                    <span className="text-[11px] font-black text-slate-700">{team.pj}</span>
                    <span className="text-[11px] font-bold text-emerald-700">{team.pg}</span>
                    <span className="text-[11px] font-bold text-amber-700">{team.pe}</span>
                    <span className="text-[11px] font-bold text-red-700">{team.pp}</span>
                    <span className="text-[11px] font-bold text-slate-700">{team.gf}</span>
                    <span className="text-[11px] font-bold text-slate-700">{team.gc}</span>
                    <span className="text-[11px] font-black text-slate-800">{team.gd > 0 ? `+${team.gd}` : team.gd}</span>
                    <span className="text-[11px] font-bold text-blue-700">{team.fairPlay}</span>
                    <span className="text-sm font-black text-[#7A5808]">{team.pts}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="relative mt-7 pt-4 border-t border-[#C99A1A]/40 flex items-center justify-between text-[11px] font-black uppercase">
          <span className="text-emerald-700">Verde - Clasificado</span>
          <span className="text-amber-600">Amarillo - Repechaje</span>
          <span className="text-slate-500">Gris - Eliminado</span>
          <span className="text-[#9B7411]">Game Legal</span>
        </div>
      </div>

      <div className="bg-[#1C1C1C] rounded-2xl border border-[#2E2E2E] overflow-hidden shadow-2xl">
        <div className="bg-[#141414] border-b border-[#2E2E2E] px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-[#D4A017] font-black uppercase tracking-widest text-sm">Cuadro Eliminatorio Profesional</h3>
          <p className="text-gray-500 text-xs mt-1">Cruces generados según clasificación y formato configurado.</p>
        </div>
        {llaves.length === 0 ? <p className="p-8 text-center text-gray-500">Las llaves aparecerán cuando se genere la fase final.</p> : (
          <div className="p-6 flex gap-6 overflow-x-auto">
            {Array.from(new Set(llaves.map(l => l.stage))).map(stage => (
              <div key={stage} className="min-w-[250px] space-y-3">
                <h4 className="text-xs text-[#D4A017] font-black uppercase tracking-widest">{stage}</h4>
                {llaves.filter(l => l.stage === stage).map(match => (
                  <div key={match.id} className="bg-[#141414] border border-[#2E2E2E] rounded-xl p-3 text-sm text-white">
                    <div className="flex justify-between items-center"><span className="flex items-center gap-2">{match.home?.shield_url && <Image src={match.home.shield_url} alt="" width={20} height={20} unoptimized />}{match.home?.name}</span><b>{match.status === 'finished' ? match.home_goals : '-'}</b></div>
                    <div className="border-t border-[#2E2E2E] my-2" />
                    <div className="flex justify-between items-center"><span className="flex items-center gap-2">{match.away?.shield_url && <Image src={match.away.shield_url} alt="" width={20} height={20} unoptimized />}{match.away?.name}</span><b>{match.status === 'finished' ? match.away_goals : '-'}</b></div>
                    <div className="mt-3 rounded-lg border border-[#2E2E2E] bg-[#0a0a0a] px-3 py-2 text-[10px] font-black uppercase tracking-widest text-gray-400">
                      {match.status === "finished"
                        ? Number(match.home_goals || 0) === Number(match.away_goals || 0)
                          ? "Empate / revisar penales"
                          : `Avanza ${Number(match.home_goals || 0) > Number(match.away_goals || 0) ? match.home?.name : match.away?.name}`
                        : "Pendiente"}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        
        {/* TABLA DE GOLEADORES */}
        <div className="bg-[#1C1C1C] rounded-2xl border border-[#2E2E2E] overflow-hidden shadow-xl h-fit">
          <div className="bg-[#141414] border-b border-[#2E2E2E] px-6 py-4 flex flex-wrap items-center justify-between gap-3">
             <h3 className="text-white font-black uppercase tracking-widest text-sm flex items-center gap-2">
               <span>⚽</span> Máximos Artilleros
             </h3>
             <button type="button" onClick={descargarGoleadores} disabled={exportando || goleadores.length === 0} className="px-4 py-2 rounded-lg bg-[#D4A017] text-black text-[10px] font-black uppercase tracking-widest hover:bg-yellow-400 disabled:opacity-50">
               {exportando ? "Generando..." : "Descargar poster"}
             </button>
          </div>
          <table className="w-full text-left text-sm text-white">
            <thead className="bg-[#0a0a0a] text-gray-400 uppercase text-[10px] tracking-widest">
              <tr>
                <th className="px-6 py-3">Jugador</th>
                <th className="px-6 py-3 text-center w-20">Goles</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2E2E2E]">
              {goleadores.length === 0 ? (
                <tr><td colSpan={2} className="px-6 py-8 text-center text-gray-500 italic">Aún no hay goles registrados.</td></tr>
              ) : (
                goleadores.map((g, index) => (
                  <tr key={g.id} className="hover:bg-[#141414]">
                    <td className="px-6 py-3">
                      <p className="font-bold uppercase tracking-wide">{index + 1}. {g.name}</p>
                      <p className="text-[10px] text-[#D4A017] uppercase tracking-wider mt-0.5">{g.team}</p>
                    </td>
                    <td className="px-6 py-3 text-center font-black text-xl text-white bg-white/5">{g.goles}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* TRIBUNAL DE DISCIPLINA */}
        <div className="bg-[#1C1C1C] rounded-2xl border border-[#2E2E2E] overflow-hidden shadow-xl h-fit">
          <div className="bg-[#141414] border-b border-[#2E2E2E] px-6 py-4 flex justify-between items-center">
             <h3 className="text-white font-black uppercase tracking-widest text-sm flex items-center gap-2">
               <span>⚖️</span> Tribunal Disciplinario
             </h3>
          </div>
          <table className="w-full text-left text-sm text-white">
            <thead className="bg-[#0a0a0a] text-gray-400 uppercase text-[10px] tracking-widest">
              <tr>
                <th className="px-4 py-3">Jugador</th>
                <th className="px-2 py-3 text-center" title="Amarillas">🟨</th>
                <th className="px-2 py-3 text-center" title="Rojas">🟥</th>
                <th className="px-4 py-3 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2E2E2E]">
              {sanciones.length === 0 ? (
                <tr><td colSpan={4} className="px-6 py-8 text-center text-gray-500 italic">Juego limpio. No hay tarjetas registradas.</td></tr>
              ) : (
                sanciones.map(s => (
                  <tr key={s.id} className={`hover:bg-[#141414] ${s.suspendido ? 'bg-red-900/10' : ''}`}>
                    <td className="px-4 py-3">
                      <p className="font-bold uppercase tracking-wide">{s.name}</p>
                      <p className="text-[10px] text-gray-500 uppercase tracking-wider mt-0.5">{s.team}</p>
                    </td>
                    <td className="px-2 py-3 text-center font-bold text-yellow-500">{s.amarillas > 0 ? s.amarillas : '-'}</td>
                    <td className="px-2 py-3 text-center font-bold text-red-500">{s.rojas > 0 ? s.rojas : '-'}</td>
                    <td className="px-4 py-3 text-right">
                      {s.suspendido ? (
                        <span className="inline-block bg-red-600 text-white text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded animate-pulse" title={`${s.motivo}${s.disponibleJornada ? ` - disponible fecha ${s.disponibleJornada}` : ""}`}>
                          Suspendido {s.partidosSuspension} partido(s){s.disponibleJornada ? ` / vuelve fecha ${s.disponibleJornada}` : ""}
                        </span>
                      ) : (
                        <span className="inline-block border border-green-600/50 text-green-500 text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded">Habilitado</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-2 bg-[#1C1C1C] rounded-2xl border border-[#2E2E2E] overflow-hidden shadow-xl">
          <div className="bg-[#141414] border-b border-[#2E2E2E] px-6 py-4">
            <h3 className="text-white font-black uppercase tracking-widest text-sm">Rendimiento individual de jugadores</h3>
            <p className="mt-1 text-xs font-bold text-gray-500">PJ se calcula con los jugadores marcados como participantes en cada partido.</p>
          </div>
          <table className="w-full text-left text-sm text-white">
            <thead className="bg-[#0a0a0a] text-gray-400 uppercase text-[10px] tracking-widest">
              <tr>
                <th className="px-6 py-3">Jugador</th>
                <th className="px-3 py-3 text-center">PJ</th>
                <th className="px-3 py-3 text-center">Goles</th>
                <th className="px-3 py-3 text-center">TA</th>
                <th className="px-3 py-3 text-center">TR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2E2E2E]">
              {estadisticasJugadores.length === 0 ? (
                <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500 italic">Aun no hay participaciones ni eventos registrados.</td></tr>
              ) : estadisticasJugadores.map(player => (
                <tr key={player.id} className="hover:bg-[#141414]">
                  <td className="px-6 py-3">
                    <p className="break-words font-bold uppercase tracking-wide">{player.name}</p>
                    <p className="mt-0.5 break-words text-[10px] uppercase tracking-wider text-[#D4A017]">{player.team}</p>
                  </td>
                  <td className="px-3 py-3 text-center font-black text-white">{player.pj}</td>
                  <td className="px-3 py-3 text-center font-black text-white">{player.goles}</td>
                  <td className="px-3 py-3 text-center font-black text-yellow-500">{player.amarillas}</td>
                  <td className="px-3 py-3 text-center font-black text-red-500">{player.rojas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      </div>
    </div>
  );
}
 
