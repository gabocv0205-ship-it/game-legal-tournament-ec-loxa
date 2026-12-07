import { describe, expect, it } from "vitest";
import { getTournamentRulesUrl } from "./demoTournament";

describe("showcase tournament rules", () => {
  it("provides the example only for the existing demonstration", () => {
    expect(getTournamentRulesUrl({ slug: "torneo-a113a3" })).toBe("/demo/reglamento-champions-loxa-2026.pdf");
    expect(getTournamentRulesUrl({ slug: "another-tournament" })).toBe("");
    expect(getTournamentRulesUrl(null)).toBe("");
  });
  it("never replaces rules uploaded by the organizer", () => {
    expect(getTournamentRulesUrl({ slug: "torneo-a113a3", rules_url: "https://example.test/rules.pdf" })).toBe("https://example.test/rules.pdf");
  });
});
