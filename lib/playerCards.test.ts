import { describe, expect, it } from "vitest";
import { createPlayerCardsPdf, playerCardsPreviewHtml } from "./playerCards";
import type { TeamPlayerCardsReport } from "./exportUtils";

const report: TeamPlayerCardsReport = {
  tournamentName: "CHAMPIONS LOXA 2026", teamName: "Manchester United", generatedAt: "07/12/2026",
  rows: Array.from({ length: 17 }, (_, i) => ({ index: i + 1, fullName: i === 0 ? "María José Fernanda de los Ángeles Rivadeneira Montenegro" : `Jugador ${i + 1}`, identification: `DEMO-TEST-${i + 1}`, jerseyNumber: String(i + 1), status: i === 1 ? "Suspendido" : "Activo", goals: 0, matchesPlayed: 0, yellowCards: 0, redCards: 0 })),
};
describe("professional player cards", () => {
  it("generates a real vector PDF with eight complete cards per A4 page", async () => {
    const pdf = await createPlayerCardsPdf(report);
    expect(pdf.getNumberOfPages()).toBe(3);
    expect(pdf.output().startsWith("%PDF-")).toBe(true);
    const pages = (pdf.internal as unknown as { pages: string[][] }).pages;
    expect(pages.flat().join("\n")).toContain("DEMO-TEST-17");
  });
  it("does not issue empty card sheets", async () => {
    await expect(createPlayerCardsPdf({ ...report, rows: [] })).rejects.toThrow("no tiene jugadores");
  });
  it("escapes names, contains no initials as a logo, and respects optional fields", () => {
    const preview = playerCardsPreviewHtml({ ...report, teamName: '<script>alert("x")</script>', options: { identification: false } });
    expect(preview).not.toContain('<script>'); expect(preview).toContain('&lt;script&gt;');
    expect(preview).not.toContain('DEMO-TEST-1'); expect(preview).not.toContain('>GL<');
    expect(preview).toContain("María José Fernanda de los Ángeles Rivadeneira Montenegro");
  });
});
