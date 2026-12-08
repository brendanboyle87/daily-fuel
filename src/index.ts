import { createRemoteJWKSet, jwtVerify } from "jose";
import { STATIC_ASSETS } from "./generated-assets";
import {
  consumedCalories,
  isLocalDate,
  validateEntryInput,
  validateFavoriteInput,
  validateGoal
} from "./domain";

type DailyFuelEnv = Omit<Env, "ENVIRONMENT"> & {
  ENVIRONMENT?: string;
  DEV_USER_EMAIL?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  ALLOWED_EMAILS?: string;
};

interface EntryRow {
  id: string;
  local_date: string;
  occurred_at: string;
  meal: string;
  food_name: string;
  calories_offered: number;
  consumed_percent: number;
  calories_consumed: number;
  notes: string;
  logged_by: string;
  created_at: string;
  updated_at: string;
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY"
};

function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) headers.set(key, value);
  return new Response(JSON.stringify(data), { status, headers });
}

function normalizeTeamDomain(value: string): string {
  return value.startsWith("https://") ? value.replace(/\/$/, "") : `https://${value.replace(/\/$/, "")}`;
}

async function authenticate(request: Request, env: DailyFuelEnv): Promise<string> {
  if (env.ENVIRONMENT === "development") {
    return (request.headers.get("X-Dev-User-Email") || env.DEV_USER_EMAIL || "parent@example.com").toLowerCase();
  }

  if (!env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) {
    throw new Response("Authentication is not configured.", { status: 503 });
  }

  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) throw new Response("Authentication required.", { status: 401 });

  const teamDomain = normalizeTeamDomain(env.CF_ACCESS_TEAM_DOMAIN);
  let jwks = jwksCache.get(teamDomain);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
    jwksCache.set(teamDomain, jwks);
  }

  let payload;
  try {
    ({ payload } = await jwtVerify(token, jwks, {
      issuer: teamDomain,
      audience: env.CF_ACCESS_AUD
    }));
  } catch {
    throw new Response("Authentication failed.", { status: 401 });
  }
  if (typeof payload.email !== "string") throw new Response("Authenticated email missing.", { status: 401 });

  const email = payload.email.toLowerCase();
  const allowed = (env.ALLOWED_EMAILS || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0 || !allowed.includes(email)) throw new Response("This account is not authorized.", { status: 403 });
  return email;
}

function assertSameOriginMutation(request: Request): void {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  const origin = request.headers.get("Origin");
  const expected = new URL(request.url).origin;
  const marker = request.headers.get("X-Daily-Fuel-Request");
  if (origin !== expected || marker !== "1") throw new Response("Invalid request origin.", { status: 403 });
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) {
    throw new Response("JSON is required.", { status: 415 });
  }
}

async function bodyJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new Error("The request body is not valid JSON.");
  }
}

async function audit(env: DailyFuelEnv, actor: string, action: string, entityType: string, entityId: string, snapshot: unknown): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO audit_events (id, action, entity_type, entity_id, actor, snapshot_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(crypto.randomUUID(), action, entityType, entityId, actor, JSON.stringify(snapshot), new Date().toISOString()).run();
}

async function getGoal(env: DailyFuelEnv): Promise<number | null> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'daily_goal'").first<{ value: string }>();
  return row ? Number(row.value) : null;
}

async function listEntries(env: DailyFuelEnv, from: string, to: string): Promise<EntryRow[]> {
  const result = await env.DB.prepare(
    "SELECT * FROM entries WHERE local_date BETWEEN ? AND ? ORDER BY local_date DESC, occurred_at DESC"
  ).bind(from, to).all<EntryRow>();
  return result.results || [];
}

async function handleApi(request: Request, env: DailyFuelEnv): Promise<Response> {
  assertSameOriginMutation(request);
  const actor = await authenticate(request, env);
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === "GET" && path === "/api/bootstrap") {
    const date = url.searchParams.get("date");
    const from = url.searchParams.get("from") || date;
    if (!isLocalDate(date) || !isLocalDate(from)) return json({ error: "Invalid date range." }, 400);
    const [goal, entries, favoritesResult] = await Promise.all([
      getGoal(env),
      listEntries(env, from, date),
      env.DB.prepare("SELECT * FROM favorites ORDER BY name COLLATE NOCASE").all()
    ]);
    return json({
      session: { email: actor },
      goal,
      entries,
      favorites: favoritesResult.results || []
    });
  }

  if (request.method === "POST" && path === "/api/entries") {
    const input = validateEntryInput(await bodyJson(request));
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const occurredAt = input.occurred_at || now;
    const calories = consumedCalories(input.calories_offered, input.consumed_percent);
    const entry = { id, ...input, occurred_at: occurredAt, calories_consumed: calories, logged_by: actor, created_at: now, updated_at: now };
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO entries (id, local_date, occurred_at, meal, food_name, calories_offered, consumed_percent, calories_consumed, notes, logged_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(id, input.local_date, occurredAt, input.meal, input.food_name, input.calories_offered, input.consumed_percent, calories, input.notes || "", actor, now, now),
      env.DB.prepare(
        "INSERT INTO audit_events (id, action, entity_type, entity_id, actor, snapshot_json, created_at) VALUES (?, 'create', 'entry', ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), id, actor, JSON.stringify(entry), now)
    ]);
    return json({ entry }, 201);
  }

  const entryMatch = path.match(/^\/api\/entries\/([0-9a-f-]+)$/i);
  if (entryMatch && request.method === "PUT") {
    const id = entryMatch[1];
    const existing = await env.DB.prepare("SELECT * FROM entries WHERE id = ?").bind(id).first<EntryRow>();
    if (!existing) return json({ error: "Entry not found." }, 404);
    const input = validateEntryInput(await bodyJson(request));
    const now = new Date().toISOString();
    const calories = consumedCalories(input.calories_offered, input.consumed_percent);
    const occurredAt = input.occurred_at || existing.occurred_at;
    await env.DB.prepare(
      "UPDATE entries SET local_date = ?, occurred_at = ?, meal = ?, food_name = ?, calories_offered = ?, consumed_percent = ?, calories_consumed = ?, notes = ?, logged_by = ?, updated_at = ? WHERE id = ?"
    ).bind(input.local_date, occurredAt, input.meal, input.food_name, input.calories_offered, input.consumed_percent, calories, input.notes || "", actor, now, id).run();
    await audit(env, actor, "update", "entry", id, { before: existing, after: input });
    return json({ ok: true });
  }

  if (entryMatch && request.method === "DELETE") {
    const id = entryMatch[1];
    const existing = await env.DB.prepare("SELECT * FROM entries WHERE id = ?").bind(id).first<EntryRow>();
    if (!existing) return json({ error: "Entry not found." }, 404);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(id),
      env.DB.prepare(
        "INSERT INTO audit_events (id, action, entity_type, entity_id, actor, snapshot_json, created_at) VALUES (?, 'delete', 'entry', ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), id, actor, JSON.stringify(existing), new Date().toISOString())
    ]);
    return json({ ok: true });
  }

  if (request.method === "POST" && path === "/api/favorites") {
    const input = validateFavoriteInput(await bodyJson(request));
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO favorites (id, name, calories_offered, serving_label, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(id, input.name, input.calories_offered, input.serving_label || "", actor, now).run();
    await audit(env, actor, "create", "favorite", id, input);
    return json({ favorite: { id, ...input, created_by: actor, created_at: now } }, 201);
  }

  const favoriteMatch = path.match(/^\/api\/favorites\/([0-9a-f-]+)$/i);
  if (favoriteMatch && request.method === "PUT") {
    const id = favoriteMatch[1];
    const existing = await env.DB.prepare("SELECT * FROM favorites WHERE id = ?").bind(id).first();
    if (!existing) return json({ error: "Favorite not found." }, 404);
    const input = validateFavoriteInput(await bodyJson(request));
    await env.DB.prepare(
      "UPDATE favorites SET name = ?, calories_offered = ?, serving_label = ? WHERE id = ?"
    ).bind(input.name, input.calories_offered, input.serving_label || "", id).run();
    await audit(env, actor, "update", "favorite", id, { before: existing, after: input });
    return json({ favorite: { ...existing, ...input } });
  }

  if (favoriteMatch && request.method === "DELETE") {
    const id = favoriteMatch[1];
    const existing = await env.DB.prepare("SELECT * FROM favorites WHERE id = ?").bind(id).first();
    if (!existing) return json({ error: "Favorite not found." }, 404);
    await env.DB.prepare("DELETE FROM favorites WHERE id = ?").bind(id).run();
    await audit(env, actor, "delete", "favorite", id, existing);
    return json({ ok: true });
  }

  if (request.method === "PUT" && path === "/api/settings/goal") {
    const input = await bodyJson(request) as Record<string, unknown>;
    const goal = validateGoal(input.goal);
    const before = await getGoal(env);
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES ('daily_goal', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
    ).bind(String(goal), now).run();
    await audit(env, actor, "update", "setting", "daily_goal", { before, after: goal });
    return json({ goal });
  }

  if (request.method === "GET" && path === "/api/export") {
    const [goal, entries, favorites, auditEvents] = await Promise.all([
      getGoal(env),
      env.DB.prepare("SELECT * FROM entries ORDER BY local_date, occurred_at").all(),
      env.DB.prepare("SELECT * FROM favorites ORDER BY name COLLATE NOCASE").all(),
      env.DB.prepare("SELECT * FROM audit_events ORDER BY created_at").all()
    ]);
    const exportedAt = new Date().toISOString();
    return json({ version: 1, exported_at: exportedAt, goal, entries: entries.results, favorites: favorites.results, audit_events: auditEvents.results }, 200, {
      "Content-Disposition": `attachment; filename="daily-fuel-${exportedAt.slice(0, 10)}.json"`
    });
  }

  return json({ error: "Not found." }, 404);
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) headers.set(key, value);
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", response.status >= 400 ? "no-store" : "public, max-age=300");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function serveStaticAsset(request: Request): Response {
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response("Method not allowed.", {
      status: 405,
      headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" }
    });
  }

  const url = new URL(request.url);
  const requestedPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const asset = STATIC_ASSETS[requestedPath] || STATIC_ASSETS["/index.html"];
  const cacheControl = ["/index.html", "/service-worker.js", "/manifest.webmanifest"].includes(requestedPath)
    ? "public, max-age=0, must-revalidate"
    : "public, max-age=300";
  return new Response(request.method === "HEAD" ? null : asset.body, {
    status: 200,
    headers: {
      "Content-Type": asset.contentType,
      "Cache-Control": cacheControl
    }
  });
}

export default {
  async fetch(request: Request, env: DailyFuelEnv): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/")) return await handleApi(request, env);
      return withSecurityHeaders(serveStaticAsset(request));
    } catch (error) {
      if (error instanceof Response) return withSecurityHeaders(error);
      const message = error instanceof Error ? error.message : "Unexpected error.";
      console.error("Daily Fuel request failed", error);
      const clientMessage = error instanceof Error && [
        "Entry data is required.", "Choose a valid date.", "Choose a valid meal.", "Enter a food or drink.",
        "Calories must be a whole number between 1 and 5,000.", "Amount consumed must be between 1% and 100%.",
        "Favorite data is required.", "Enter a favorite name.", "The daily goal must be between 500 and 5,000 calories.",
        "The request body is not valid JSON."
      ].includes(message) ? message : "Something went wrong. Please try again.";
      return json({ error: clientMessage }, error instanceof Error && clientMessage === message ? 400 : 500);
    }
  }
} satisfies ExportedHandler<DailyFuelEnv>;
