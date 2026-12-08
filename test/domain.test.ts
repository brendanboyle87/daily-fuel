import { describe, expect, it } from "vitest";
import { consumedCalories, isLocalDate, validateEntryInput, validateFavoriteInput, validateGoal } from "../src/domain";

describe("consumedCalories", () => {
  it("calculates and rounds the consumed portion", () => {
    expect(consumedCalories(325, 50)).toBe(163);
    expect(consumedCalories(200, 75)).toBe(150);
  });
});

describe("isLocalDate", () => {
  it("accepts real ISO dates and rejects impossible dates", () => {
    expect(isLocalDate("2026-08-29")).toBe(true);
    expect(isLocalDate("2026-02-30")).toBe(false);
    expect(isLocalDate("08/29/2026")).toBe(false);
  });
});

describe("validation", () => {
  it("normalizes a valid entry", () => {
    expect(validateEntryInput({
      local_date: "2026-08-29",
      meal: "snack",
      food_name: "  Peanut   butter toast  ",
      calories_offered: 240,
      consumed_percent: 75,
      notes: "  left the crust "
    })).toMatchObject({
      food_name: "Peanut butter toast",
      calories_offered: 240,
      consumed_percent: 75,
      notes: "left the crust"
    });
  });

  it("rejects invalid goals and inputs", () => {
    expect(() => validateGoal(499)).toThrow();
    expect(() => validateEntryInput({ local_date: "2026-08-29", meal: "snack", food_name: "", calories_offered: 1, consumed_percent: 100 })).toThrow();
  });

  it("normalizes favorite updates", () => {
    expect(validateFavoriteInput({
      name: "  Whole   milk  ",
      calories_offered: "150",
      serving_label: "  one   cup  "
    })).toEqual({
      name: "Whole milk",
      calories_offered: 150,
      serving_label: "one cup"
    });
  });
});
