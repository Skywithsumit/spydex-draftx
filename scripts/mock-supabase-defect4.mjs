// Minimal mock Supabase for the defect-4 Supabase-mode E2E
// (scripts/e2e-defect-fixes-solo-supabase.mjs). NOT a Supabase
// replacement — it implements only the endpoints the Solo Role Draft
// page touches in Supabase mode, so the level-up detection can be tested
// without live SQL or live writes:
//
//   GET  /auth/v1/user                         -> the user for the Bearer token
//   POST /auth/v1/token?grant_type=refresh_token -> re-issued mock session
//   GET  /rest/v1/profiles?...                -> the profile object (or empty body)
//   GET  /rest/v1/player_statistics?...       -> { xp } (single object, maybeSingle)
//   POST /rest/v1/rpc/award_role_draft_xp     -> { ok, already_awarded } (migration 0016 semantics)
//   POST /__mock__/reset  { xp, staleBudget } -> reset state between legs
//   GET  /__mock__/state                      -> current state (debugging)
//
// The stale-read simulation is the point: after a successful award RPC,
// the NEXT player_statistics read returns the PRE-award value once
// (staleBudget decrements per RPC), mimicking the stale read that
// swallowed the level-up modal live (Test 2, 2026-12-08: XP 50 -> 125,
// Level 1 -> Level 2, no modal). A page that trusts that re-fetch alone
// never shows the modal; a page that floors the new total at
// before + xp does.
//
// Run:  node scripts/mock-supabase-defect4.mjs   (port 54321 by default)
// Env:  MOCK_SB_PORT, MOCK_SB_INITIAL_XP (default 75), MOCK_SB_STALE_BUDGET (default 1)
import http from "node:http";

const PORT = Number(process.env.MOCK_SB_PORT || 54321);
const LOGGED_IN_ID = "11111111-1111-4111-8111-111111111111";
const GUEST_ID = "22222222-2222-4222-8222-222222222222";

const users = {
  "mock-logged-in-token": {
    id: LOGGED_IN_ID, email: "mockdrafter@sdx.gg", aud: "authenticated",
    role: "authenticated", created_at: "2026-12-01T10:00:00.000Z",
    user_metadata: { username: "MockDrafter" },
    app_metadata: { provider: "email", providers: ["email"] },
  },
  "mock-guest-token": {
    id: GUEST_ID, email: "", aud: "authenticated", role: "authenticated",
    is_anonymous: true, created_at: "2026-12-01T10:00:00.000Z",
    user_metadata: { username: "Guest-mock" },
    app_metadata: { provider: "anonymous", providers: ["anonymous"] },
  },
};

let xpByUser = { [LOGGED_IN_ID]: Number(process.env.MOCK_SB_INITIAL_XP || 75), [GUEST_ID]: 0 };
let awardedDrafts = new Set();
let staleBudget = Number(process.env.MOCK_SB_STALE_BUDGET || 1);
let stalePending = false;
let lastAwardedXp = 0;

function bearer(req) {
  const h = req.headers.authorization || "";
  return h.startsWith("Bearer ") ? h.slice(7) : "";
}
function userFor(req) {
  return users[bearer(req)] || null;
}
function json(res, code, body) {
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(text),
    // Real Supabase answers cross-origin with a broad allow-list; the
    // mock must too. In particular postgrest-js sends a custom Accept
    // (application/vnd.pgrst.object+json for maybeSingle) — a narrow
    // allow-list fails that preflight and the browser never sends the
    // real request.
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(text);
}
function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  console.log(`[mock-sb] ${req.method} ${url.pathname}${url.search}`);
  if (req.method === "OPTIONS") return json(res, 204, undefined);
  if (req.method === "POST" && url.pathname === "/__mock__/reset") {
    const body = await readBody(req);
    xpByUser = { [LOGGED_IN_ID]: Number(body.xp ?? 75), [GUEST_ID]: 0 };
    awardedDrafts = new Set();
    staleBudget = Number(body.staleBudget ?? 1);
    stalePending = false;
    return json(res, 200, { ok: true, xp: xpByUser[LOGGED_IN_ID], staleBudget });
  }
  if (req.method === "GET" && url.pathname === "/__mock__/state") {
    return json(res, 200, { xpByUser, awardedDrafts: [...awardedDrafts], staleBudget, stalePending });
  }
  if (url.pathname === "/auth/v1/user") {
    const u = userFor(req);
    return u ? json(res, 200, u) : json(res, 401, { error: "invalid token" });
  }
  if (url.pathname === "/auth/v1/token") {
    const u = userFor(req);
    if (!u) return json(res, 401, { error: "invalid token" });
    return json(res, 200, {
      access_token: bearer(req), token_type: "bearer", expires_in: 86400,
      refresh_token: bearer(req), user: u,
    });
  }
  if (url.pathname === "/rest/v1/profiles") {
    const idEq = url.searchParams.get("id") || "";
    const id = idEq.replace(/^eq\./, "");
    const u = users[bearer(req)];
    // maybeSingle expects a single object (or an empty body = no row).
    if (u && id === u.id) {
      return json(res, 200, {
        id: u.id, username: u.user_metadata?.username || "Player", avatar_url: null,
        avatar_color: "#8B5CF6", favourite_anime: null, is_admin: false,
        created_at: "2026-12-01T10:00:00.000Z", updated_at: "2026-12-01T10:00:00.000Z",
      });
    }
    return json(res, 200, undefined); // no profile row
  }
  if (url.pathname === "/rest/v1/player_statistics") {
    const userEq = url.searchParams.get("user_id") || "";
    const id = userEq.replace(/^eq\./, "");
    const current = xpByUser[id] ?? 0;
    // Stale-read simulation: the first read after an award returns the
    // pre-award value, then the value settles to the current one.
    if (stalePending) {
      stalePending = false;
      console.log(`[mock-sb] player_statistics STALE read for ${id}: returning ${lastAwardedXp} (current ${current})`);
      return json(res, 200, { xp: lastAwardedXp });
    }
    return json(res, 200, { xp: current });
  }
  if (req.method === "POST" && url.pathname === "/rest/v1/rpc/award_role_draft_xp") {
    const body = await readBody(req);
    const u = userFor(req);
    if (!u) return json(res, 200, { ok: false, error: "not-logged-in" });
    if (u.is_anonymous) return json(res, 200, { ok: false, error: "guest-mode" });
    if (awardedDrafts.has(body.p_draft_id)) return json(res, 200, { ok: true, already_awarded: true });
    awardedDrafts.add(body.p_draft_id);
    lastAwardedXp = xpByUser[u.id] ?? 0;
    xpByUser[u.id] = lastAwardedXp + (Number(body.p_xp) || 0);
    if (staleBudget > 0) { stalePending = true; staleBudget--; }
    console.log(`[mock-sb] award ${body.p_xp} XP to ${u.id}: ${lastAwardedXp} -> ${xpByUser[u.id]} (stalePending=${stalePending})`);
    return json(res, 200, { ok: true, already_awarded: false });
  }
  // Permissive defaults for anything else the app asks for on this page.
  if (req.method === "GET" && url.pathname.startsWith("/rest/v1/")) return json(res, 200, []);
  return json(res, 200, {});
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[mock-sb] listening on http://127.0.0.1:${PORT} (initial XP ${xpByUser[LOGGED_IN_ID]}, staleBudget ${staleBudget})`);
});
