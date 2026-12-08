"use client";
import React, { useState, useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { supabase } from "@/lib/supabase";
import { AnimatedPage, EmptyState, LoadingState, PremiumCard } from "@/components/premium-ui";
import { isShowcaseTournament } from "@/lib/demoTournament";

const Icon = ({ path, size = 20, className = "" }: any) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}><path d={path} /></svg>
);

const Icons = {
  plus: "M12 5v14M5 12h14",
  trophy: "M8 21h8M12 17v4M7 4h10l1 7c0 3-3 6-6 6s-6-3-6-6l1-7z",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.09a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
  eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  check: "M5 13l4 4L19 7",
  trash: "M3 6h18 M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
};

function crearSlugSeguro(nombre: string) {
  return nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    || "torneo";
}

export default function GestorTorneos() {
  const router = useRouter();
  const [torneos, setTorneos] = useState<any[]>([]);
  const [perfil, setPerfil] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [mostrarArchivados, setMostrarArchivados] = useState(false);
  const [completandoDemo, setCompletandoDemo] = useState(false);

  // Estados del Modal de Creación
  const [mostrarModal, setMostrarModal] = useState(false);
  const [nombreTorneo, setNombreTorneo] = useState("");
  const [procesando, setProcesando] = useState(false);

  useEffect(() => {
    cargarDatos();
  }, []);

  const cargarDatos = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      // Cargar Perfil (Para ver el límite de torneos)
      const { data: profile } = await supabase.from('profiles').select('*').eq('id', session.user.id).single();
      setPerfil(profile);

      // Cargar torneos dentro del alcance del usuario actual.
      // El superadmin ve todo; cada cliente solo ve sus propios torneos.
      const query = supabase.from('tournaments').select('*').order('created_at', { ascending: false });
      const { data: tourneys, error: torneosError } = profile?.role === 'superadmin'
        ? await query
        : await query.eq('user_id', session.user.id);
      if (torneosError) throw torneosError;
      
      // Filtrar torneos que no estén marcados como eliminados lógicamente
      const torneosActivos = (tourneys || []).filter((t: any) => t.status !== 'deleted');
      setTorneos(torneosActivos);

    } catch (error) {
      console.error("Error al cargar el gestor:", error);
    } finally {
      setLoading(false);
    }
  };

  const manejarCreacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreTorneo.trim()) return;

    setProcesando(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user.id) throw new Error("No hay una sesion activa.");

      const baseSlug = crearSlugSeguro(nombreTorneo);
      const randomID = Math.random().toString(36).substring(2, 7);
      const slugUnico = `${baseSlug}-${randomID}`;

      const { data: createdRaw, error: rpcError } = await supabase.rpc('create_owned_tournament', {
        p_name: nombreTorneo.trim(),
        p_slug: slugUnico,
        p_registration_fee: 150.00,
      }).single();

      let created = createdRaw as { id: string; name: string } | null;

      if (rpcError) {
        const canFallbackToDirectInsert = String(rpcError.message || "").toLowerCase().includes("function")
          || String(rpcError.message || "").toLowerCase().includes("schema cache")
          || String(rpcError.code || "") === "PGRST202";

        if (!canFallbackToDirectInsert) throw rpcError;

        const { data: inserted, error: insertError } = await supabase
          .from("tournaments")
          .insert([{
            name: nombreTorneo.trim(),
            slug: slugUnico,
            user_id: session.user.id,
            registration_fee: 150.00,
            status: "active",
            configuration_completed: false,
          }])
          .select("id, name")
          .single();

        if (insertError) throw insertError;
        created = inserted as { id: string; name: string } | null;

        if (created?.id) {
          await supabase
            .from("tournament_members")
            .upsert({ tournament_id: created.id, user_id: session.user.id, role: "owner" }, { onConflict: "tournament_id,user_id" });
        }
      }

      if (created) {
        localStorage.setItem('activeTournamentId', created.id);
        localStorage.setItem('activeTournamentName', created.name);
      }
      setMostrarModal(false);
      setNombreTorneo("");
      cargarDatos();
      alert("Torneo creado. Completa su configuracion inicial antes de continuar.");
      router.push('/dashboard/configuracion');
    } catch (error: any) {
      alert("Error al crear el torneo: " + error.message);
    } finally {
      setProcesando(false);
    }
  };

  // NUEVA FUNCIÓN: Clausura Deportiva
  const finalizarTorneo = async (id: string, nombre: string) => {
    if (!window.confirm(`¿Estás seguro de FINALIZAR el torneo "${nombre}"?\n\nEsta acción conservará el historial, pero iniciará el proceso automatizado de cierre de temporada.`)) return;
    setLoading(true);
    try {
      const { error } = await supabase.from('tournaments').update({ status: 'finished' }).eq('id', id);
      if (error) throw error;
      cargarDatos();
    } catch (err: any) {
      alert('Error al finalizar: ' + err.message);
      setLoading(false);
    }
  };

  // NUEVA FUNCIÓN: Soft Delete (Borrado Lógico)
  const eliminarTorneo = async (id: string, nombre: string) => {
    if (!window.confirm(`¿Deseas archivar el torneo "${nombre}"?\n\nSe ocultará de la lista principal. Sus equipos, resultados y movimientos financieros se conservarán en el historial.`)) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/tournaments/${encodeURIComponent(id)}/archive`, {
        method: "PATCH",
        credentials: "include",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "No se pudo archivar el torneo.");
      setTorneos(current => result.tournament?.status === "archived"
        ? current.map(torneo => torneo.id === id ? { ...torneo, status: "archived" } : torneo)
        : current.filter(torneo => torneo.id !== id));
      if (localStorage.getItem("activeTournamentId") === id) {
        localStorage.removeItem("activeTournamentId");
        localStorage.removeItem("activeTournamentName");
        window.dispatchEvent(new Event("tournamentChanged"));
      }
      alert(result.message || "Torneo archivado correctamente.");
    } catch (err: any) {
      alert('No se pudo archivar el torneo: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const administrarTorneo = async (torneo: any) => {
    const torneoId = torneo.id;
    const torneoNombre = torneo.name;
    const configurado = Boolean(torneo.configuration_completed);
    try {
      localStorage.setItem('activeTournamentId', torneoId);
      localStorage.setItem('activeTournamentName', torneoNombre);
      window.dispatchEvent(new Event('tournamentChanged'));
      router.push(configurado ? '/dashboard' : '/dashboard/configuracion');
    } catch (error: any) {
      alert(`No se pudo abrir el torneo de demostracion: ${error.message || 'verifica sus permisos.'}`);
    }
  };

  const completarDemo = async () => {
    if (!window.confirm("¿Completar CHAMPIONS LOXA 2026 con resultados ficticios hasta la final? Se conservarán los resultados cerrados y no se modificarán torneos de clientes.")) return;
    setCompletandoDemo(true);
    try {
      const response = await fetch("/api/demo/complete-season", { method: "POST", credentials: "include" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "No se pudo completar la demo.");
      alert(`Demo guardada: ${result.summary.matches} partidos, ${result.summary.matchdays} jornadas. Campeón: ${result.summary.champion}. Goleador: ${result.summary.topScorer}.`);
      await cargarDatos();
      window.dispatchEvent(new Event("tournamentChanged"));
    } catch (error) { alert(error instanceof Error ? error.message : "No se pudo completar la demo."); }
    finally { setCompletandoDemo(false); }
  };

  const verPortalPublico = (slug: string) => {
    window.open(`/torneo/${slug}`, '_blank');
  };

  if (loading) {
    return <LoadingState label="Sincronizando Gestor SaaS..." />;
  }

  // El límite ahora evalúa solo los torneos que no han sido eliminados lógicamente
  const limiteAlcanzado = perfil?.role !== 'superadmin' && torneos.length >= (perfil?.max_tournaments || 1);
  const torneosVisibles = torneos.filter(torneo => mostrarArchivados || torneo.status !== "archived");

  return (
    <AnimatedPage className="space-y-8 max-w-7xl mx-auto">
      
      <PremiumCard className="p-6 flex flex-col md:flex-row justify-between items-start md:items-end gap-4" hover={false}>
        <div>
          <h2 className="text-3xl md:text-5xl font-black text-white uppercase tracking-tight">Mis Torneos</h2>
          <p className="text-gray-400 font-bold text-sm mt-1">
            {perfil?.role === 'superadmin' ? 'Visión global de todos los clientes' : `Límite de plan: ${torneos.length} / ${perfil?.max_tournaments || 1}`}
          </p>
        </div>
        
        <motion.button
          onClick={() => setMostrarModal(true)}
          disabled={limiteAlcanzado}
          className={`flex items-center gap-2 px-6 py-3 rounded-xl font-black uppercase tracking-widest transition-all ${limiteAlcanzado ? 'bg-[#2E2E2E] text-gray-500 cursor-not-allowed' : 'bg-[#D4A017] text-black shadow-[0_0_20px_rgba(212,160,23,0.3)] hover:scale-105 hover:bg-yellow-500'}`}
          whileHover={!limiteAlcanzado ? { y: -2, scale: 1.02 } : undefined}
          whileTap={!limiteAlcanzado ? { scale: 0.97 } : undefined}
        >
          <Icon path={Icons.plus} size={18} /> 
          {limiteAlcanzado ? 'Límite Alcanzado' : 'Nuevo Torneo'}
        </motion.button>
      </PremiumCard>

      {torneos.some(torneo => torneo.status === "archived") && (
        <label className="flex items-center gap-2 text-sm text-[var(--admin-muted)]">
          <input type="checkbox" checked={mostrarArchivados} onChange={event => setMostrarArchivados(event.target.checked)} className="h-4 w-4 accent-[#D4A017]" />
          Mostrar torneos archivados
        </label>
      )}

      {torneosVisibles.length === 0 ? (
        <EmptyState icon={<Icon path={Icons.trophy} size={34} />} title={torneos.length ? "No hay torneos en la lista principal." : "Aún no tienes torneos creados."} description={torneos.length ? "Activa Mostrar torneos archivados para consultar su historial." : "Haz clic en Nuevo Torneo para empezar tu gestión."} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {torneosVisibles.map(t => {
            // Evaluador de Insignias Dinámicas
            const isFinished = t.status === 'finished';
            const isArchived = t.status === 'archived';
            const isActive = !isFinished && !isArchived;
            const isDemo = esTorneoDemo(t);

            return (
              <PremiumCard key={t.id} className="p-6 group hover:border-[#D4A017]/60 transition-all duration-300 flex flex-col h-full">
                <div className="absolute -right-6 -top-6 w-32 h-32 bg-[#D4A017]/10 rounded-full blur-2xl group-hover:bg-[#D4A017]/25 transition-all"></div>
                
                {/* Controles de Gestión Rápida Supriores */}
                <div className="absolute top-4 right-4 flex gap-2 z-20">
                  {isActive && !isDemo && (
                    <button 
                      onClick={() => finalizarTorneo(t.id, t.name)} 
                      title="Finalizar Torneo" 
                      className="w-8 h-8 bg-[#1C1C1C] border border-[#2E2E2E] rounded-full flex items-center justify-center text-green-500 hover:bg-green-500 hover:text-white transition-all shadow-lg"
                    >
                      <Icon path={Icons.check} size={14} />
                    </button>
                  )}
                  {!isDemo && <button
                    onClick={() => eliminarTorneo(t.id, t.name)} 
                    title="Archivar Torneo"
                    className="w-8 h-8 bg-[#1C1C1C] border border-[#2E2E2E] rounded-full flex items-center justify-center text-red-500 hover:bg-red-500 hover:text-white transition-all shadow-lg"
                  >
                    <Icon path={Icons.trash} size={14} />
                  </button>}
                </div>

                <div className="relative z-10 flex-1 mt-2">
                  <div className="mb-4 h-36 overflow-hidden rounded-2xl border border-[#2E2E2E] bg-[#0a0a0a]">
                    {t.poster_url || t.banner_url ? (
                      <Image src={t.poster_url || t.banner_url} alt={`Poster de ${t.name}`} width={420} height={240} unoptimized className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                    ) : (
                      <div className="flex h-full items-center justify-center bg-gradient-to-br from-[#082017] via-[#141414] to-[#2b2108] text-4xl font-black text-[#D4A017]">
                        <Icon path={Icons.trophy} size={42} />
                      </div>
                    )}
                  </div>
                  <div className="flex items-start justify-between mb-4 pr-16">
                    <div className="w-12 h-12 bg-[#1C1C1C] border border-[#D4A017]/30 rounded-full flex items-center justify-center text-[#D4A017] shadow-inner">
                      <Icon path={Icons.trophy} size={24} />
                    </div>
                  </div>
                  
                  <h3 className="text-xl font-black text-white uppercase tracking-wide mb-1 truncate pr-2" title={t.name}>{t.name || 'Torneo Sin Nombre'}</h3>
                  <p className="text-[10px] text-gray-500 font-mono mb-4 truncate">ID: {t.slug}</p>

                  {/* Insignias de Estado del Torneo */}
                  <div className="flex gap-2 mb-4">
                    {perfil?.role === 'superadmin' && (
                      <span className="bg-red-900/30 text-red-500 border border-red-900/50 text-[9px] font-black uppercase px-2 py-1 rounded">Soporte Admin</span>
                    )}
                    {isDemo && <span className="bg-blue-900/30 text-blue-300 border border-blue-500/40 text-[9px] font-black uppercase px-2 py-1 rounded">Demo editable</span>}
                    {isFinished && <span className="bg-green-900/30 text-green-500 border border-green-900/50 text-[9px] font-black uppercase px-2 py-1 rounded">Finalizado</span>}
                    {isArchived && <span className="bg-gray-800 text-gray-400 border border-gray-600 text-[9px] font-black uppercase px-2 py-1 rounded">Archivado Histórico</span>}
                    {isActive && <span className="bg-[#D4A017]/10 text-[#D4A017] border border-[#D4A017]/30 text-[9px] font-black uppercase px-2 py-1 rounded">Activo</span>}
                  </div>
                </div>

                {perfil?.role === "superadmin" && isShowcaseTournament(t) && (
                  <button type="button" onClick={completarDemo} disabled={completandoDemo} className="relative z-10 mb-3 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-600 disabled:opacity-50">
                    <Icon path={Icons.check} size={16} />{completandoDemo ? "Completando temporada..." : "Completar demo"}
                  </button>
                )}
                <div className="relative z-10 flex gap-3 mt-auto pt-4 border-t border-[#2E2E2E]">
                  <button 
                    onClick={() => void administrarTorneo(t)}
                    className="flex-1 bg-white/5 hover:bg-[#D4A017] hover:text-black text-white border border-[#D4A017]/15 hover:border-transparent py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2"
                  >
                    <Icon path={Icons.settings} size={14} /> Gestionar
                  </button>
                  <button 
                    onClick={() => verPortalPublico(t.slug)}
                    title="Ver página pública de este torneo"
                    className="w-10 h-10 bg-[#1C1C1C] hover:bg-[#2A2A2A] text-gray-400 hover:text-white border border-[#2E2E2E] rounded-lg flex items-center justify-center transition-all"
                  >
                    <Icon path={Icons.eye} size={16} />
                  </button>
                </div>
              </PremiumCard>
            );
          })}
        </div>
      )}

      {/* MODAL DE CREACIÓN */}
      <AnimatePresence>
      {mostrarModal && (
        <motion.div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
          <motion.div className="admin-premium-card w-full max-w-md rounded-3xl overflow-hidden" initial={{ opacity: 0, y: 20, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }} transition={{ duration: 0.22, ease: "easeOut" }}>
            <div className="p-6 border-b border-[#2E2E2E] flex justify-between items-center">
              <h3 className="text-xl font-black text-white uppercase tracking-wider">Crear Nuevo Torneo</h3>
              <button onClick={() => setMostrarModal(false)} className="text-gray-500 hover:text-white">✖</button>
            </div>
            <form onSubmit={manejarCreacion} className="p-6 space-y-5">
              <div>
                <label className="text-xs font-bold text-[#D4A017] uppercase tracking-widest">Nombre de la Competición</label>
                <input 
                  type="text" 
                  value={nombreTorneo} 
                  onChange={(e) => setNombreTorneo(e.target.value)}
                  className="w-full mt-2 bg-[#0a0a0a] border border-[#2E2E2E] text-white font-bold p-3 rounded-xl focus:outline-none focus:border-[#D4A017] transition-colors"
                  placeholder="Ej. Copa de Campeones 2026"
                  required
                />
              </div>
              <button type="submit" disabled={procesando} className="w-full py-4 bg-gradient-to-r from-[#D4A017] to-yellow-600 text-black font-black uppercase tracking-widest rounded-xl shadow-lg hover:scale-[1.02] transition-transform">
                {procesando ? "Configurando Servidor..." : "Generar Torneo"}
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

    </AnimatedPage>
  );
}

function esTorneoDemo(torneo: any) {
  return Boolean(torneo?.is_demo)
    || String(torneo?.name || "").toLocaleLowerCase().includes("champions loxa 2026");
}
