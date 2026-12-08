import type { jsPDF } from "jspdf";
import type { TeamPlayerCardsReport } from "./exportUtils";

type PreparedImage = { data: string; width: number; height: number };
type CardAssets = Map<string, PreparedImage>;
const html = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]!));

export async function preparePlayerCardAssets(report: TeamPlayerCardsReport): Promise<CardAssets> {
  const assets: CardAssets = new Map();
  const urls = [...new Set([report.teamShieldUrl, ...(report.options?.photo === false ? [] : report.rows.map(row => row.photoUrl))].filter((url): url is string => Boolean(url)))];
  await Promise.all(urls.map(async url => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    let objectUrl: string | undefined;
    try {
      if (!/^(https?:|data:image\/)/i.test(url)) return;
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return;
      const bitmap = new Image();
      const loaded = new Promise<void>((resolve, reject) => {
        bitmap.onload = () => resolve(); bitmap.onerror = () => reject(new Error("Imagen no disponible"));
        controller.signal.addEventListener("abort", () => reject(new Error("Tiempo de carga agotado")), { once: true });
      });
      objectUrl = URL.createObjectURL(await response.blob());
      bitmap.src = objectUrl;
      await loaded;
      const scale = Math.min(1, 320 / Math.max(bitmap.naturalWidth, bitmap.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(bitmap.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) return;
      context.fillStyle = "#ffffff"; context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      assets.set(url, { data: canvas.toDataURL("image/jpeg", 0.9), width: canvas.width, height: canvas.height });
    } catch { /* Missing photos must not prevent issuing the other cards. */ }
    finally { clearTimeout(timeout); if (objectUrl) URL.revokeObjectURL(objectUrl); }
  }));
  return assets;
}

export function fittedPdfText(doc: jsPDF, value: string, width: number, maxLines: number, startSize: number) {
  let size = startSize;
  let lines: string[] = [];
  do {
    doc.setFontSize(size);
    lines = doc.splitTextToSize(String(value), width) as string[];
    if (lines.length <= maxLines || size <= 5) break;
    size -= 0.25;
  } while (size >= 5);
  return { lines, size };
}

export async function createPlayerCardsPdf(report: TeamPlayerCardsReport, assets: CardAssets = new Map()): Promise<jsPDF> {
  if (!report.rows.length) throw new Error("El equipo no tiene jugadores para emitir carnets.");
  const { jsPDF: Pdf } = await import("jspdf");
  const doc = new Pdf({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  doc.setProperties({ title: `Carnets - ${report.teamName}`, subject: report.tournamentName, author: "Game Legal Tournament" });
  const width = 85.6;
  const height = 54;
  const options = { photo: true, identification: true, jerseyNumber: true, status: true, ...report.options };
  const drawImage = (url: string | undefined, x: number, y: number, w: number, h: number) => {
    const image = url ? assets.get(url) : null;
    if (!image) return false;
    const scale = Math.min(w / image.width, h / image.height);
    const imageWidth = image.width * scale;
    const imageHeight = image.height * scale;
    doc.addImage(image.data, "JPEG", x + (w - imageWidth) / 2, y + (h - imageHeight) / 2, imageWidth, imageHeight);
    return true;
  };
  report.rows.forEach((row, index) => {
    const slot = index % 8;
    if (index && slot === 0) doc.addPage();
    if (slot === 0) {
      doc.setTextColor("#17573c"); doc.setFont("helvetica", "bold");
      const heading = fittedPdfText(doc, report.tournamentName, 180, 2, 12);
      doc.text(heading.lines, 14, 15);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor("#56675e");
      doc.text(`${report.teamName}  |  Carnets de jugadores`, 14, 25, { maxWidth: 180 });
      doc.setFontSize(7); doc.text(`Emisión: ${report.generatedAt}  |  ${Math.floor(index / 8) + 1}/${Math.ceil(report.rows.length / 8)}`, 14, 286);
    }
    const x = 14 + (slot % 2) * 96;
    const y = 33 + Math.floor(slot / 2) * 60;
    doc.setFillColor("#ffffff"); doc.setDrawColor("#afbeb4"); doc.setLineWidth(0.25);
    doc.roundedRect(x, y, width, height, 2, 2, "FD");
    doc.setFillColor("#155537"); doc.roundedRect(x, y, width, 11, 2, 2, "F"); doc.rect(x, y + 7, width, 4, "F");
    doc.setFillColor("#d5ad39"); doc.rect(x, y + 11, width, 0.8, "F");
    doc.setFont("helvetica", "bold"); doc.setTextColor("#ffffff");
    const title = fittedPdfText(doc, report.tournamentName, width - 16, 2, 8);
    doc.text(title.lines, x + 4, y + 4.4, { lineHeightFactor: 1.1 });
    doc.setFontSize(5.8); doc.text("CREDENCIAL DE JUGADOR", x + 4, y + 9.6);
    const hasPhoto = options.photo && drawImage(row.photoUrl, x + 4, y + 15, 20, 26);
    if (!hasPhoto) {
      doc.setFillColor("#eff3f0"); doc.rect(x + 4, y + 15, 20, 26, "F");
      doc.setTextColor("#697c70"); doc.setFontSize(6); doc.text(options.photo ? "SIN FOTOGRAFÍA" : "JUGADOR", x + 14, y + 28, { align: "center" });
    }
    doc.setFont("helvetica", "bold"); doc.setTextColor("#152b20");
    const name = fittedPdfText(doc, row.fullName, 53, 3, 10);
    doc.text(name.lines, x + 28, y + 18, { lineHeightFactor: 1.1 });
    let lineY = y + 19 + name.lines.length * name.size * 0.39;
    doc.setFont("helvetica", "normal");
    if (options.identification) {
      doc.setFontSize(6); doc.setTextColor("#607368"); doc.text("IDENTIFICACIÓN", x + 28, lineY);
      const identification = fittedPdfText(doc, row.identification, 44, 2, 8);
      doc.setTextColor("#152b20"); doc.text(identification.lines, x + 28, lineY + 3.3);
      lineY += 6.5;
    }
    if (options.status) {
      const active = row.status === "Activo";
      doc.setFillColor(active ? "#e6f1e9" : "#fbe7e3");
      doc.roundedRect(x + 28, y + 37.5, 43, 5, 1, 1, "F");
      doc.setTextColor(active ? "#155537" : "#9c3027"); doc.setFontSize(6.5); doc.setFont("helvetica", "bold");
      doc.text(row.status.toUpperCase(), x + 30, y + 41, { maxWidth: 39 });
    }
    if (options.jerseyNumber) {
      doc.setTextColor("#155537"); doc.setFont("helvetica", "bold"); doc.setFontSize(16);
      doc.text(row.jerseyNumber, x + width - 4, y + 41.5, { align: "right", maxWidth: 9 });
    }
    doc.setDrawColor("#d9e2dc"); doc.line(x + 4, y + 45, x + width - 4, y + 45);
    const hasShield = drawImage(report.teamShieldUrl, x + 4, y + 46.3, 6, 6);
    doc.setTextColor("#374e41"); doc.setFont("helvetica", "bold");
    const team = fittedPdfText(doc, report.teamName, width - (hasShield ? 18 : 8), 2, 7.5);
    doc.text(team.lines, x + (hasShield ? 12 : 4), y + 49.5, { lineHeightFactor: 1.05 });
  });
  return doc;
}

export function playerCardsPreviewHtml(report: TeamPlayerCardsReport, assets: CardAssets = new Map()): string {
  const options = { photo: true, identification: true, jerseyNumber: true, status: true, ...report.options };
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Carnets - ${html(report.teamName)}</title><style>
  @page{size:A4;margin:12mm}*{box-sizing:border-box}body{margin:0;font-family:Arial,Helvetica,sans-serif;background:#f0f4f1;color:#152b20}main{max-width:760px;margin:auto;padding:20px;background:white}h1{font-size:19px;margin:0}header>p{font-size:12px;color:#56675e}.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}.card{height:204px;border:1px solid #afbeb4;border-radius:7px;overflow:hidden;break-inside:avoid;background:#fff}.top{height:45px;background:#155537;color:white;border-bottom:3px solid #d5ad39;padding:7px 12px}.top strong{display:block;font-size:11px;line-height:1.1;overflow-wrap:anywhere}.top small{font-size:8px}.body{display:flex;gap:13px;padding:11px 12px 7px;min-height:121px}.photo{width:75px;height:98px;flex:0 0 75px;object-fit:contain;background:#eff3f0;display:grid;place-items:center;color:#697c70;font-size:8px}.copy{min-width:0;flex:1}.copy h2{font-size:14px;line-height:1.12;margin:0 0 8px;overflow-wrap:anywhere}.copy p{font-size:10px;margin:4px 0;overflow-wrap:anywhere}.status{font-size:9px;font-weight:bold;background:#e6f1e9;color:#155537;padding:4px 6px;display:inline-block}.status.restricted{background:#fbe7e3;color:#9c3027}.bottom{margin:0 12px;padding-top:5px;border-top:1px solid #d9e2dc;display:flex;align-items:center;gap:7px;font-size:10px;font-weight:bold}.shield{width:22px;height:22px;object-fit:contain}.bottom span{overflow-wrap:anywhere}footer{margin-top:16px;font-size:10px;color:#56675e}@media(max-width:560px){.cards{grid-template-columns:1fr}.card{max-width:350px;width:100%}}@media print{body{background:white}main{padding:0}.card{height:54mm}.cards{gap:6mm 10mm;grid-template-columns:repeat(2,85.6mm)}}
  </style></head><body><main><header><h1>${html(report.tournamentName)}</h1><p>${html(report.teamName)}</p></header><section class="cards">${report.rows.map(row => `<article class="card"><div class="top"><strong>${html(report.tournamentName)}</strong><small>CREDENCIAL DE JUGADOR</small></div><div class="body">${options.photo && assets.has(row.photoUrl || "") ? `<img class="photo" src="${assets.get(row.photoUrl!)!.data}" alt="Fotografía">` : '<div class="photo">SIN FOTOGRAFÍA</div>'}<div class="copy"><h2>${html(row.fullName)}</h2>${options.identification ? `<p>IDENTIFICACIÓN<br><strong>${html(row.identification)}</strong></p>` : ""}${options.jerseyNumber ? `<p>DORSAL <strong>${html(row.jerseyNumber)}</strong></p>` : ""}${options.status ? `<span class="status ${row.status === "Activo" ? "" : "restricted"}">${html(row.status)}</span>` : ""}</div></div><div class="bottom">${report.teamShieldUrl && assets.has(report.teamShieldUrl) ? `<img class="shield" src="${assets.get(report.teamShieldUrl)!.data}" alt="Escudo">` : ""}<span>${html(report.teamName)}</span></div></article>`).join("")}</section><footer>Emisión: ${html(report.generatedAt)} · Game Legal Tournament</footer></main></body></html>`;
}
