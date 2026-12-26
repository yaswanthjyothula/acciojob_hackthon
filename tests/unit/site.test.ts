import { describe, expect, it } from "vitest";
import { calendarFile } from "../../shared/ical.ts";
import { parseRoster } from "../../shared/roster.ts";
import { demoSlots, isDemoSlot } from "../../shared/site.ts";

describe("booking a demo", () => {
  const now = Date.parse("2026-12-25T06:10:00Z"); // a Friday, 11:40 in India

  it("offers every half hour that the server would accept, and nothing else", () => {
    const slots = demoSlots(now);
    expect(slots[0]).toBe("2026-12-25T07:30:00.000Z"); // more than an hour away
    expect(slots.every((at) => isDemoSlot(new Date(at), now))).toBe(true);
    expect(slots.filter((at) => at.startsWith("2026-12-28"))).toHaveLength(16); // Monday, 10:00 to 17:30
    expect(slots.some((at) => at.startsWith("2026-12-26") || at.startsWith("2026-12-27"))).toBe(false);
  });

  it("writes a file that calendar apps can read", () => {
    const lines = calendarFile([
      {
        id: "demo-1@krikbuzz",
        title: "Demo, with your teams",
        about: "Line one\nLine two",
        start: "2026-12-28T05:30:00.000Z",
        minutes: 30,
        made: now,
      },
    ]).split("\r\n");
    expect(lines).toContain("DTSTART:20261228T053000Z");
    expect(lines).toContain("DTEND:20261228T060000Z");
    expect(lines).toContain("SUMMARY:Demo\\, with your teams");
    expect(lines).toContain("DESCRIPTION:Line one\\nLine two");
    expect([lines[0], lines.at(-2)]).toEqual(["BEGIN:VCALENDAR", "END:VCALENDAR"]);
    const long = calendarFile([{ id: "2", title: "क्रिकेट ".repeat(20), about: "", start: now, minutes: 30, made: now }]);
    expect(long.split("\r\n").every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
    expect(long.replace(/\r\n /g, "")).toContain("क्रिकेट ".repeat(20));
  });
});

describe("pasting a team sheet", () => {
  it("reads the ways people write a player and a role", () => {
    const sheet =
      "1. Rohan Das (wk)\n2) Arjun Rao, bowler, spin\nOmkar Patil pace bowler\n- Imran Shaikh - all rounder\nVikram Seth: batter\n\nrohan das\nDev Anand";
    expect(parseRoster(sheet)).toEqual([
      { name: "Rohan Das", role: "wk", style: null },
      { name: "Arjun Rao", role: "bowl", style: "spin" },
      { name: "Omkar Patil", role: "bowl", style: "pace" },
      { name: "Imran Shaikh", role: "ar", style: "pace" },
      { name: "Vikram Seth", role: "bat", style: null },
      { name: "Dev Anand", role: "bat", style: null },
    ]); // the second Rohan is the same player
  });
});
