export const MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Meal = (typeof MEALS)[number];

export interface EntryInput {
  local_date: string;
  occurred_at?: string;
  meal: Meal;
  food_name: string;
  calories_offered: number;
  consumed_percent: number;
  notes?: string;
}

export interface FavoriteInput {
  name: string;
  calories_offered: number;
  serving_label?: string;
}

export function consumedCalories(caloriesOffered: number, consumedPercent: number): number {
  return Math.round(caloriesOffered * (consumedPercent / 100));
}

export function isLocalDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, maxLength);
}

function integerInRange(value: unknown, min: number, max: number): number | null {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number) || number < min || number > max) return null;
  return number;
}

export function validateEntryInput(value: unknown): EntryInput {
  if (!value || typeof value !== "object") throw new Error("Entry data is required.");
  const input = value as Record<string, unknown>;
  const foodName = cleanText(input.food_name, 100);
  const notes = cleanText(input.notes, 500);
  const caloriesOffered = integerInRange(input.calories_offered, 1, 5000);
  const consumedPercent = integerInRange(input.consumed_percent, 1, 100);

  if (!isLocalDate(input.local_date)) throw new Error("Choose a valid date.");
  if (!MEALS.includes(input.meal as Meal)) throw new Error("Choose a valid meal.");
  if (!foodName) throw new Error("Enter a food or drink.");
  if (caloriesOffered === null) throw new Error("Calories must be a whole number between 1 and 5,000.");
  if (consumedPercent === null) throw new Error("Amount consumed must be between 1% and 100%.");

  const occurredAt = typeof input.occurred_at === "string" && !Number.isNaN(Date.parse(input.occurred_at))
    ? new Date(input.occurred_at).toISOString()
    : undefined;

  return {
    local_date: input.local_date,
    meal: input.meal as Meal,
    food_name: foodName,
    calories_offered: caloriesOffered,
    consumed_percent: consumedPercent,
    notes,
    occurred_at: occurredAt
  };
}

export function validateFavoriteInput(value: unknown): FavoriteInput {
  if (!value || typeof value !== "object") throw new Error("Favorite data is required.");
  const input = value as Record<string, unknown>;
  const name = cleanText(input.name, 100);
  const servingLabel = cleanText(input.serving_label, 80);
  const caloriesOffered = integerInRange(input.calories_offered, 1, 5000);

  if (!name) throw new Error("Enter a favorite name.");
  if (caloriesOffered === null) throw new Error("Calories must be a whole number between 1 and 5,000.");
  return { name, calories_offered: caloriesOffered, serving_label: servingLabel };
}

export function validateGoal(value: unknown): number {
  const goal = integerInRange(value, 500, 5000);
  if (goal === null) throw new Error("The daily goal must be between 500 and 5,000 calories.");
  return goal;
}
