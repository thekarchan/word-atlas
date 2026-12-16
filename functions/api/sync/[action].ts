import {
  isBaseline,
  isObj,
  isReview,
  MAX_BODY,
  MAX_BATCH,
  PAGE_SIZE,
} from "../../../web/src/store/syncWire";

type Env = {
  WORD_ATLAS_SYNC?: D1Database;
  SYNC_RATE_SECRET?: string;
  CF_PAGES_BRANCH?: string;
};
type Device = {
  id: string;
  profile_id: string;
  label: string;
  created_at: number;
};
const COOKIE = "__Host-word-atlas-sync";
const json = (data: unknown, status = 200, token?: string) => {
  const headers = new Headers({
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  });
  if (token !== undefined)
    headers.set(
      "set-cookie",
      `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${token ? 31536000 : 0}`,
    );
  return Response.json(data, { status, headers });
};
const secret = (size: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(size)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
const hash = async (text: string) =>
  [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
  ]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
const normalizeCode = (str: string) => str.replace(/[-\s]/g, "").toLowerCase();

async function requestBody(req: Request): Promise<unknown> {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    throw new Error("request");
  const reader = req.body?.getReader();
  if (!reader) throw new Error("request");
  let size = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw new Error("size");
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

function namedDevice(value: unknown) {
  return typeof value === "string"
    ? value.trim().slice(0, 42) || "浏览器"
    : "浏览器";
}

export const onRequest: PagesFunction<Env> = async ({
  request,
  env,
  params,
}) => {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return json({ error: "origin" }, 403);
  const db = env.WORD_ATLAS_SYNC;
  if (!db) return json({ error: "disabled" }, 503);
  if (env.CF_PAGES_BRANCH === "main" && !env.SYNC_RATE_SECRET)
    return json({ error: "disabled" }, 503);
  let body: unknown;
  try {
    body = await requestBody(request);
  } catch {
    return json({ error: "invalid" }, 400);
  }
  if (!isObj(body)) return json({ error: "invalid" }, 400);
  const action = params.action;
  try {
    const cookie = request.headers
      .get("cookie")
      ?.match(/(?:^|;\s*)__Host-word-atlas-sync=([0-9a-f]{64})(?:;|$)/)?.[1];
    const self = cookie
      ? await db
          .prepare(
            "SELECT id, profile_id, label, created_at FROM sync_devices WHERE secret_hash=?",
          )
          .bind(await hash(cookie))
          .first<Device>()
      : null;
    const now = Date.now();
    if (env.SYNC_RATE_SECRET && (action === "create" || action === "join")) {
      // Short-lived pseudonymous rate buckets; never persist the IP itself.
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const bucket = Math.floor(now / 600_000);
      const key = await hash(
        JSON.stringify([env.SYNC_RATE_SECRET, bucket, action, ip]),
      );
      const limit = action === "create" ? 8 : 20;
      const allowed = await db
        .prepare(
          "INSERT INTO sync_rate_limits(key,bucket,n) VALUES (?,?,1) ON CONFLICT(key,bucket) DO UPDATE SET n=n+1 WHERE n<? RETURNING n",
        )
        .bind(key, bucket, limit)
        .first<{ n: number }>();
      if (!allowed) return json({ error: "rate" }, 429);
      await db
        .prepare("DELETE FROM sync_rate_limits WHERE bucket<?")
        .bind(bucket - 6)
        .run();
    }

    if (action === "create" || action === "join") {
      if (self) return json({ error: "connected" }, 409);
      if (!isBaseline(body.baseline)) return json({ error: "invalid" }, 400);
      const payload = JSON.stringify(body.baseline);
      let profile: string;
      let recovery: string | undefined;
      const statements: D1PreparedStatement[] = [];
      if (action === "create") {
        profile = crypto.randomUUID();
        recovery = secret(24);
        statements.push(
          db
            .prepare("INSERT INTO sync_profiles VALUES (?,?,?)")
            .bind(profile, await hash(recovery), now),
        );
      } else {
        const code =
          typeof body.code === "string" ? normalizeCode(body.code) : "";
        if (!/^(?:[0-9a-f]{20}|[0-9a-f]{48})$/.test(code))
          return json({ error: "code" }, 400);
        const codeHash = await hash(code);
        if (code.length === 20) {
          const used = await db
            .prepare(
              "DELETE FROM sync_codes WHERE code_hash=? AND expires>=? RETURNING profile_id",
            )
            .bind(codeHash, now)
            .first<{ profile_id: string }>();
          if (!used) return json({ error: "code" }, 404);
          profile = used.profile_id;
        } else {
          const found = await db
            .prepare("SELECT id FROM sync_profiles WHERE recovery_hash=?")
            .bind(codeHash)
            .first<{ id: string }>();
          if (!found) return json({ error: "code" }, 404);
          profile = found.id;
        }
      }
      const id = crypto.randomUUID(),
        token = secret(32);
      statements.push(
        db
          .prepare("INSERT INTO sync_devices VALUES (?,?,?,?,?)")
          .bind(id, profile, await hash(token), namedDevice(body.label), now),
      );
      // A browser can leave and reconnect; importing the same history twice must be harmless.
      if (
        (Object.keys(body.baseline.cards).length ||
          Object.keys(body.baseline.days).length) &&
        body.previousProfile !== profile
      ) {
        statements.push(
          db
            .prepare("INSERT OR IGNORE INTO sync_baselines VALUES (?,?,?)")
            .bind(await hash(profile + payload), profile, payload),
        );
      }
      await db.batch(statements);
      return json({ deviceId: id, profileId: profile, recovery }, 200, token);
    }
    if (!self) return json({ error: "disconnected" }, 401);
    const p = self.profile_id;
    if (action === "pair") {
      const code = secret(10);
      await db.batch([
        db
          .prepare("DELETE FROM sync_codes WHERE expires<? OR profile_id=?")
          .bind(now, p),
        db
          .prepare("INSERT INTO sync_codes VALUES (?,?,?)")
          .bind(await hash(code), p, now + 5 * 60_000),
      ]);
      return json({ code });
    }
    if (action === "recovery") {
      const recovery = secret(24);
      await db
        .prepare("UPDATE sync_profiles SET recovery_hash=? WHERE id=?")
        .bind(await hash(recovery), p)
        .run();
      return json({ recovery });
    }
    if (action === "devices") {
      const { results } = await db
        .prepare(
          "SELECT id,label,created_at FROM sync_devices WHERE profile_id=? ORDER BY created_at",
        )
        .bind(p)
        .all();
      return json({ deviceId: self.id, devices: results });
    }
    if (action === "leave" || action === "revoke") {
      const target = action === "leave" ? self.id : body.deviceId;
      if (typeof target !== "string" || !/^[a-f0-9-]{36}$/.test(target))
        return json({ error: "invalid" }, 400);
      await db
        .prepare("DELETE FROM sync_devices WHERE profile_id=? AND id=?")
        .bind(p, target)
        .run();
      return json({ ok: true }, 200, target === self.id ? "" : undefined);
    }
    if (action === "delete") {
      await db.prepare("DELETE FROM sync_profiles WHERE id=?").bind(p).run();
      return json({ ok: true }, 200, "");
    }
    if (action === "events") {
      const events = body.events;
      if (
        !Array.isArray(events) ||
        events.length > MAX_BATCH ||
        !events.every((e) => isReview(e, now))
      )
        return json({ error: "invalid" }, 400);
      if (events.length)
        await db.batch(
          events.map((e) =>
            db
              .prepare(
                "INSERT OR IGNORE INTO sync_reviews(profile_id,event_id,payload) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM sync_devices WHERE profile_id=? AND id=?)",
              )
              .bind(p, e.id, JSON.stringify(e), p, self.id),
          ),
        );
      return json({ accepted: events.map((e) => e.id) });
    }
    if (action === "pull") {
      const cursor = body.cursor;
      if (
        typeof cursor !== "number" ||
        !Number.isSafeInteger(cursor) ||
        cursor < 0
      )
        return json({ error: "invalid" }, 400);
      if (body.baselines === true) {
        const { results } = await db
          .prepare(
            "SELECT payload FROM sync_baselines WHERE profile_id=? ORDER BY id",
          )
          .bind(p)
          .all<{ payload: string }>();
        return json({ baselines: results.map((r) => JSON.parse(r.payload)) });
      }
      const { results } = await db
        .prepare(
          "SELECT seq,payload FROM sync_reviews WHERE profile_id=? AND seq>? ORDER BY seq LIMIT ?",
        )
        .bind(p, cursor, PAGE_SIZE)
        .all<{ seq: number; payload: string }>();
      return json({
        events: results.map((r) => JSON.parse(r.payload)),
        cursor: results.at(-1)?.seq ?? cursor,
        more: results.length === PAGE_SIZE,
      });
    }
    return json({ error: "unknown" }, 404);
  } catch {
    // Do not log request bodies, device credentials, or recovery / pairing secrets.
    return json({ error: "unavailable", retryMs: 60_000 }, 503);
  }
};
