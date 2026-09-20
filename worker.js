const ALLOWED_ORIGINS = new Set([
  "https://5041cybears.github.io"
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    try {
      if (url.pathname === "/health" && request.method === "GET") {
        const result = await env.DB.prepare("SELECT 1 AS connected").first();
        return json({ ok: true, database: "5041-hours", connected: result?.connected === 1 }, 200, origin);
      }

      if (url.pathname === "/users" && request.method === "GET") {
        const result = await env.DB.prepare("SELECT id, name FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE").all();
        const labels = makePublicLabelMap(result.results || []);
        return json({ ok: true, users: (result.results || []).map(row => ({ id: row.id, displayName: labels.get(Number(row.id)) })) }, 200, origin);
      }

      if (url.pathname === "/activities" && request.method === "GET") {
        const result = await env.DB.prepare("SELECT id, name FROM activity_types WHERE active = 1 ORDER BY sort_order, name COLLATE NOCASE").all();
        return json({ ok: true, activities: result.results || [] }, 200, origin);
      }

      if (url.pathname === "/hours" && request.method === "POST") {
        const body = await request.json();
        const userId = Number(body.userId);
        const activityId = Number(body.activityId);
        const pin = String(body.pin || "").trim();
        const workDate = clean(body.date, 10);
        const startTime = clean(body.startTime, 5);
        const endTime = clean(body.endTime, 5);
        const notes = clean(body.notes, 1000);

        if (!Number.isInteger(userId) || !Number.isInteger(activityId) || !pin || !isDate(workDate) || !isTime(startTime) || !isTime(endTime)) {
          return json({ ok: false, error: "Missing or invalid submission data." }, 400, origin);
        }

        const user = await env.DB.prepare("SELECT id, name, pin_hash FROM users WHERE id = ?1 AND active = 1 LIMIT 1").bind(userId).first();
        if (!user) return json({ ok: false, error: "User not approved." }, 403, origin);

        const submittedHash = await hashPin(pin, env.PIN_SECRET);
        if (!constantTimeEqual(submittedHash, user.pin_hash)) return json({ ok: false, error: "Incorrect PIN." }, 403, origin);

        const activity = await env.DB.prepare("SELECT id, name FROM activity_types WHERE id = ?1 AND active = 1 LIMIT 1").bind(activityId).first();
        if (!activity) return json({ ok: false, error: "That activity is not available." }, 400, origin);

        const startMinutes = timeToMinutes(startTime);
        const endMinutes = timeToMinutes(endTime);
        if (endMinutes === startMinutes) return json({ ok: false, error: "Start time and end time cannot be the same." }, 400, origin);
        const adjustedEndMinutes = endMinutes < startMinutes ? endMinutes + 1440 : endMinutes;
        const totalHours = Math.round(((adjustedEndMinutes - startMinutes) / 60) * 100) / 100;

        await env.DB.prepare(`
          INSERT INTO hours_entries (user_id, name, work_date, start_time, end_time, task, notes, total_hours)
          VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        `).bind(user.id, user.name, workDate, startTime, endTime, activity.name, notes, totalHours).run();

        return json({ ok: true, message: "Hours recorded.", totalHours }, 200, origin);
      }

      if (url.pathname === "/public/stats" && request.method === "GET") {
        const range = getDateRange(url);
        if (!range.ok) return json({ ok: false, error: range.error }, 400, origin);

        const [usersResult, leaderboardResult, categoryResult, totalResult] = await Promise.all([
          env.DB.prepare("SELECT id, name FROM users ORDER BY name COLLATE NOCASE").all(),
          env.DB.prepare(`
            SELECT u.id, u.name, ROUND(SUM(h.total_hours), 2) AS totalHours
            FROM hours_entries h
            JOIN users u ON u.id = h.user_id
            LEFT JOIN public_leaderboard_settings p ON p.user_id = u.id
            WHERE h.work_date BETWEEN ?1 AND ?2
              AND COALESCE(p.visible, 1) = 1
            GROUP BY u.id, u.name
            HAVING SUM(h.total_hours) > 0
            ORDER BY totalHours DESC, u.name COLLATE NOCASE
          `).bind(range.start, range.end).all(),
          env.DB.prepare(`
            SELECT COALESCE(NULLIF(task, ''), 'Other') AS activity,
                   ROUND(SUM(total_hours), 2) AS totalHours
            FROM hours_entries
            WHERE work_date BETWEEN ?1 AND ?2
            GROUP BY COALESCE(NULLIF(task, ''), 'Other')
            ORDER BY totalHours DESC, activity COLLATE NOCASE
          `).bind(range.start, range.end).all(),
          env.DB.prepare(`
            SELECT COUNT(*) AS totalEntries,
                   ROUND(COALESCE(SUM(total_hours), 0), 2) AS totalHours
            FROM hours_entries
            WHERE work_date BETWEEN ?1 AND ?2
          `).bind(range.start, range.end).first()
        ]);

        const labels = makePublicLabelMap(usersResult.results || []);
        const leaderboard = (leaderboardResult.results || []).map(row => ({ displayName: labels.get(Number(row.id)), totalHours: Number(row.totalHours || 0) }));
        return json({ ok: true, start: range.start, end: range.end, totalEntries: Number(totalResult?.totalEntries || 0), totalHours: Number(totalResult?.totalHours || 0), leaderboard, categoryTotals: categoryResult.results || [] }, 200, origin);
      }

      if (url.pathname === "/admin/login" && request.method === "POST") {
        const body = await request.json();
        const password = String(body.password || "");
        if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET) return json({ ok: false, error: "Admin login is not configured." }, 500, origin);
        if (!constantTimeEqual(password, env.ADMIN_PASSWORD)) return json({ ok: false, error: "Incorrect administrator password." }, 401, origin);
        const token = await createAdminToken(env.ADMIN_SESSION_SECRET);
        return json({ ok: true, token, expiresInHours: 8 }, 200, origin);
      }

      if (url.pathname.startsWith("/admin/")) {
        const auth = await verifyAdminRequest(request, env.ADMIN_SESSION_SECRET);
        if (!auth) return json({ ok: false, error: "Administrator authentication required." }, 401, origin);

        if (url.pathname === "/admin/summary" && request.method === "GET") {
          const range = getDateRange(url);
          if (!range.ok) return json({ ok: false, error: range.error }, 400, origin);

          const [studentsResult, breakdownResult, entriesResult] = await Promise.all([
            env.DB.prepare(`
              SELECT u.id, u.name, u.active,
                     COUNT(h.id) AS entries,
                     ROUND(COALESCE(SUM(h.total_hours), 0), 2) AS totalHours,
                     MAX(h.work_date) AS latestDate
              FROM users u
              LEFT JOIN hours_entries h
                ON h.user_id = u.id
               AND h.work_date BETWEEN ?1 AND ?2
              GROUP BY u.id, u.name, u.active
              ORDER BY u.name COLLATE NOCASE
            `).bind(range.start, range.end).all(),
            env.DB.prepare(`
              SELECT h.user_id AS userId,
                     COALESCE(NULLIF(h.task, ''), 'Other') AS activity,
                     COUNT(*) AS entries,
                     ROUND(SUM(h.total_hours), 2) AS totalHours
              FROM hours_entries h
              WHERE h.work_date BETWEEN ?1 AND ?2
              GROUP BY h.user_id, COALESCE(NULLIF(h.task, ''), 'Other')
              ORDER BY h.user_id, totalHours DESC
            `).bind(range.start, range.end).all(),
            env.DB.prepare(`
              SELECT id, user_id AS userId, name,
                     work_date AS date, start_time AS startTime,
                     end_time AS endTime, task AS activity,
                     notes, total_hours AS totalHours, created_at AS createdAt
              FROM hours_entries
              WHERE work_date BETWEEN ?1 AND ?2
              ORDER BY work_date DESC, start_time DESC, id DESC
            `).bind(range.start, range.end).all()
          ]);

          return json({ ok: true, start: range.start, end: range.end, students: studentsResult.results || [], activityBreakdown: breakdownResult.results || [], entries: entriesResult.results || [] }, 200, origin);
        }

        if (url.pathname === "/admin/activities" && request.method === "GET") {
          const result = await env.DB.prepare("SELECT id, name, sort_order AS sortOrder, active FROM activity_types ORDER BY sort_order, name COLLATE NOCASE").all();
          return json({ ok: true, activities: (result.results || []).map(r => ({ ...r, active: Boolean(r.active) })) }, 200, origin);
        }

        if (url.pathname === "/admin/activities" && request.method === "POST") {
          const body = await request.json();
          const name = clean(body.name, 100);
          if (!name) return json({ ok: false, error: "Activity name is required." }, 400, origin);
          const maxRow = await env.DB.prepare("SELECT COALESCE(MAX(sort_order), 0) AS maxSort FROM activity_types").first();
          try {
            const result = await env.DB.prepare("INSERT INTO activity_types (name, sort_order, active) VALUES (?1, ?2, 1)").bind(name, Number(maxRow?.maxSort || 0) + 10).run();
            return json({ ok: true, id: result.meta?.last_row_id, name }, 201, origin);
          } catch (error) {
            return json({ ok: false, error: "That activity already exists." }, 409, origin);
          }
        }

        const activityMatch = url.pathname.match(/^\/admin\/activities\/(\d+)$/);
        if (activityMatch && request.method === "PATCH") {
          const id = Number(activityMatch[1]);
          const current = await env.DB.prepare("SELECT id, name, sort_order AS sortOrder, active FROM activity_types WHERE id = ?1").bind(id).first();
          if (!current) return json({ ok: false, error: "Activity not found." }, 404, origin);
          const body = await request.json();
          const name = body.name !== undefined ? clean(body.name, 100) : current.name;
          const active = typeof body.active === "boolean" ? (body.active ? 1 : 0) : Number(current.active);
          const sortOrder = Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : Number(current.sortOrder);
          await env.DB.prepare("UPDATE activity_types SET name = ?1, active = ?2, sort_order = ?3 WHERE id = ?4").bind(name, active, sortOrder, id).run();
          return json({ ok: true }, 200, origin);
        }

        if (url.pathname === "/admin/users" && request.method === "GET") {
          const result = await env.DB.prepare(`
            SELECT u.id, u.name, u.active, COALESCE(p.visible, 1) AS showOnLeaderboard
            FROM users u
            LEFT JOIN public_leaderboard_settings p ON p.user_id = u.id
            ORDER BY u.name COLLATE NOCASE
          `).all();
          return json({ ok: true, users: (result.results || []).map(r => ({ ...r, active: Boolean(r.active), showOnLeaderboard: Boolean(r.showOnLeaderboard) })) }, 200, origin);
        }

        if (url.pathname === "/admin/users" && request.method === "POST") {
          const body = await request.json();
          const name = clean(body.name, 100);
          const pin = String(body.pin || "").trim();
          const visible = body.showOnLeaderboard === false ? 0 : 1;
          if (!name || !pin) return json({ ok: false, error: "Name and PIN are required." }, 400, origin);
          const pinHash = await hashPin(pin, env.PIN_SECRET);
          try {
            const result = await env.DB.prepare("INSERT INTO users (name, pin_hash, active) VALUES (?1, ?2, 1)").bind(name, pinHash).run();
            const id = Number(result.meta?.last_row_id);
            await env.DB.prepare("INSERT INTO public_leaderboard_settings (user_id, visible) VALUES (?1, ?2) ON CONFLICT(user_id) DO UPDATE SET visible = excluded.visible, updated_at = CURRENT_TIMESTAMP").bind(id, visible).run();
            return json({ ok: true, id, name }, 201, origin);
          } catch (error) {
            return json({ ok: false, error: "A user with that name already exists." }, 409, origin);
          }
        }

        const resetPinMatch = url.pathname.match(/^\/admin\/users\/(\d+)\/reset-pin$/);
        if (resetPinMatch && request.method === "POST") {
          const id = Number(resetPinMatch[1]);
          const body = await request.json();
          const pin = String(body.pin || "").trim();
          if (!pin) return json({ ok: false, error: "New PIN is required." }, 400, origin);
          const pinHash = await hashPin(pin, env.PIN_SECRET);
          const result = await env.DB.prepare("UPDATE users SET pin_hash = ?1 WHERE id = ?2").bind(pinHash, id).run();
          if (!result.meta?.changes) return json({ ok: false, error: "User not found." }, 404, origin);
          return json({ ok: true }, 200, origin);
        }

        const userMatch = url.pathname.match(/^\/admin\/users\/(\d+)$/);
        if (userMatch && request.method === "PATCH") {
          const id = Number(userMatch[1]);
          const current = await env.DB.prepare(`
            SELECT u.id, u.name, u.active, COALESCE(p.visible, 1) AS visible
            FROM users u LEFT JOIN public_leaderboard_settings p ON p.user_id = u.id
            WHERE u.id = ?1
          `).bind(id).first();
          if (!current) return json({ ok: false, error: "User not found." }, 404, origin);
          const body = await request.json();
          const name = body.name !== undefined ? clean(body.name, 100) : current.name;
          const active = typeof body.active === "boolean" ? (body.active ? 1 : 0) : Number(current.active);
          const visible = typeof body.showOnLeaderboard === "boolean" ? (body.showOnLeaderboard ? 1 : 0) : Number(current.visible);
          if (!name) return json({ ok: false, error: "Name cannot be blank." }, 400, origin);
          await env.DB.prepare("UPDATE users SET name = ?1, active = ?2 WHERE id = ?3").bind(name, active, id).run();
          await env.DB.prepare("UPDATE hours_entries SET name = ?1 WHERE user_id = ?2").bind(name, id).run();
          await env.DB.prepare("INSERT INTO public_leaderboard_settings (user_id, visible) VALUES (?1, ?2) ON CONFLICT(user_id) DO UPDATE SET visible = excluded.visible, updated_at = CURRENT_TIMESTAMP").bind(id, visible).run();
          return json({ ok: true }, 200, origin);
        }
      }

      return json({ ok: false, error: "Endpoint not found." }, 404, origin);
    } catch (error) {
      console.error(error);
      return json({ ok: false, error: "Server error." }, 500, origin);
    }
  }
};

function getDateRange(url) {
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  if (!isDate(start) || !isDate(end)) return { ok: false, error: "A valid start and end date are required." };
  if (start > end) return { ok: false, error: "Start date must be before end date." };
  return { ok: true, start, end };
}

function makePublicLabelMap(rows) {
  const bases = rows.map(row => ({ id: Number(row.id), base: publicName(row.name) }));
  const counts = new Map();
  for (const row of bases) counts.set(row.base, (counts.get(row.base) || 0) + 1);
  const seen = new Map();
  const map = new Map();
  for (const row of bases) {
    if ((counts.get(row.base) || 0) <= 1) map.set(row.id, row.base);
    else {
      const n = (seen.get(row.base) || 0) + 1;
      seen.set(row.base, n);
      map.set(row.id, `${row.base} ${n}`);
    }
  }
  return map;
}

function publicName(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Student";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

async function createAdminToken(secret) {
  const payload = { role: "admin", exp: Date.now() + 8 * 60 * 60 * 1000 };
  const encoded = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacHex(encoded, secret);
  return `${encoded}.${signature}`;
}

async function verifyAdminRequest(request, secret) {
  if (!secret) return false;
  const header = request.headers.get("Authorization") || "";
  if (!header.startsWith("Bearer ")) return false;
  const token = header.slice(7).trim();
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return false;
  const expected = await hmacHex(encoded, secret);
  if (!constantTimeEqual(signature, expected)) return false;
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(encoded)));
    return payload.role === "admin" && Number(payload.exp) > Date.now();
  } catch { return false; }
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}
function base64UrlDecode(value) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function hmacHex(value, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return [...new Uint8Array(signature)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function hashPin(pin, secret) {
  if (!secret) throw new Error("PIN_SECRET is not configured.");
  return hmacHex(pin, secret);
}
function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function clean(value, maxLength) { return value == null ? "" : String(value).trim().slice(0, maxLength); }
function isDate(value) { return /^\d{4}-\d{2}-\d{2}$/.test(value || ""); }
function isTime(value) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(value || ""); }
function timeToMinutes(value) { const [h, m] = value.split(":").map(Number); return h * 60 + m; }
function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400"
  };
  if (ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=UTF-8", "Cache-Control": "no-store", ...corsHeaders(origin) } });
}
