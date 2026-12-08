import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

it("leaves new goals unset and preserves the goal of an existing installation", () => {
  const db = new DatabaseSync(":memory:");
  const schema = readFileSync(new URL("../migrations/0001_initial.sql", import.meta.url), "utf8");
  try {
    db.exec(schema);
    const readGoal = db.prepare("SELECT value FROM settings WHERE key = 'daily_goal'");
    expect(readGoal.get()).toBeUndefined();

    db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('daily_goal', ?, ?)")
      .run("2000", "2026-01-01");
    db.exec(schema);
    expect(readGoal.get()?.value).toBe("2000");
  } finally {
    db.close();
  }
});
