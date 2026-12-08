import { describe, expect, it } from "vitest";
import { weekDates } from "../public/date-range.js";

describe("weekDates", () => {
  it("uses the seven completed days before today", () => {
    expect(weekDates("2026-10-09", "2026-10-09")).toEqual([
      "2026-10-02",
      "2026-10-03",
      "2026-10-04",
      "2026-10-05",
      "2026-10-06",
      "2026-10-07",
      "2026-10-08"
    ]);
  });

  it("still ends on a historical selected date", () => {
    expect(weekDates("2026-10-08", "2026-10-09")).toEqual([
      "2026-10-02",
      "2026-10-03",
      "2026-10-04",
      "2026-10-05",
      "2026-10-06",
      "2026-10-07",
      "2026-10-08"
    ]);
  });
});
