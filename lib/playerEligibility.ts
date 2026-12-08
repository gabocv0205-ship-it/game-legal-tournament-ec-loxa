export function playerEligibilityLabel(player: any): string {
  const status = String(player.eligibility_status || player.status || player.estado || "active").toLowerCase();
  if (status === "expelled" || player.expelled || player.is_expelled || status.includes("expuls")) return "Expulsado del torneo";
  if (status === "ineligible" || status.includes("no habil") || status.includes("inhabil") || ["inactive", "inactivo"].includes(status)) return "No habilitado";
  if (status === "suspended" || player.suspended || player.is_suspended || status.includes("suspend")) return "Suspendido";
  return "Activo";
}
