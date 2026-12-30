import { createFileRoute } from "@tanstack/react-router";
import {
  BACKUP_PROJECT_REF,
  fetchFunctionWithFallback,
} from "@/lib/functions-fallback";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept, Origin",
  "Access-Control-Max-Age": "86400",
};

type CheckStatus = "ok" | "degraded" | "down";

interface Check {
  id: string;
  group: "gtfs-rt" | "gtfs-static" | "api" | "actiosae";
  name: string;
  url: string;
  status: CheckStatus;
  http_status: number | null;
  latency_ms: number;
  entities?: number;
  age_seconds?: number | null;
  note?: string;
}

function backendConfig() {
  return {
    url: process.env["SUPABASE_URL"] ?? "https://enzeyiwpoomhlxmcjivn.supabase.co",
    key: process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_ANON_KEY"] ?? "",
  };
}

const TIMEOUT_MS = 8000;

async function singleFetch(url: string, init?: RequestInit) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    return { res, latency: Date.now() - started, error: null as string | null };
  } catch (err) {
    return {
      res: null,
      latency: Date.now() - started,
      error: err instanceof Error ? err.message : "fetch error",
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch with one retry on network errors or 5xx, to absorb transient blips / cold starts. */
async function timedFetch(url: string, init?: RequestInit) {
  const first = await singleFetch(url, init);
  if (first.res && first.res.status < 500) return first;
  await new Promise((r) => setTimeout(r, 400));
  const second = await singleFetch(url, init);
  return second.res ? second : first;
}

/** GTFS-RT feed: parsed via its ?format=json debug view. */
async function checkRealtime(
  id: string,
  name: string,
  fn: string,
): Promise<Check> {
  const { url: SUPABASE_URL, key: SUPABASE_KEY } = backendConfig();
  const { res, latencyMs: latency, error, originUrl, usedFallback } = await fetchFunctionWithFallback(
    `${fn}?format=json`,
    {
      primaryOrigin: SUPABASE_URL,
      primaryKey: SUPABASE_KEY || undefined,
      timeoutMs: TIMEOUT_MS,
    },
  );

  const base: Check = {
    id,
    group: "gtfs-rt",
    name,
    url: `${originUrl}/functions/v1/${fn}`,
    status: "down",
    http_status: res?.status ?? null,
    latency_ms: latency,
  };

  if (!res) return { ...base, note: error ?? "sin respuesta" };
  if (!res.ok) return { ...base, note: `HTTP ${res.status}` };

  type RtBody = { header?: { timestamp?: number | string }; entity?: unknown[] };
  let body: RtBody | null = null;
  try {
    body = (await res.json()) as RtBody;
  } catch {
    return { ...base, status: "degraded", note: "respuesta no parseable" };
  }

  const entities = Array.isArray(body?.entity) ? body.entity.length : 0;
  const ts = Number(body?.header?.timestamp ?? 0);
  const age = ts > 0 ? Math.max(0, Math.floor(Date.now() / 1000) - ts) : null;
  const backupPrefix = usedFallback ? `usando respaldo (${BACKUP_PROJECT_REF}); ` : "";
  const emptyNote = fn === "gtfs-rt-trip-updates"
    ? "feed activo pero sin entidades (ActioSAE no está enviando llegadas estimadas ahora mismo)"
    : fn === "gtfs-rt-alerts"
      ? "feed activo pero sin avisos publicados ahora mismo"
      : "feed activo pero sin entidades (los vehículos no reportan GPS ahora mismo)";

  return {
    ...base,
    status: entities > 0 ? "ok" : "degraded",
    entities,
    age_seconds: age,
    note:
      entities > 0
        ? (usedFallback ? `Respaldo activo (${BACKUP_PROJECT_REF})` : undefined)
        : `${backupPrefix}${emptyNote}`,
  };
}

async function checkUrl(
  id: string,
  group: Check["group"],
  name: string,
  url: string,
  init?: RequestInit,
): Promise<Check> {
  const { res, latency, error } = await timedFetch(url, { method: "GET", ...init });
  if (!res) {
    return {
      id,
      group,
      name,
      url,
      status: "down",
      http_status: null,
      latency_ms: latency,
      note: error ?? "sin respuesta",
    };
  }
  return {
    id,
    group,
    name,
    url,
    status: res.ok ? "ok" : "down",
    http_status: res.status,
    latency_ms: latency,
    note: res.ok ? undefined : `HTTP ${res.status}`,
  };
}

async function checkActio(
  id: string,
  name: string,
  path: string,
  expectKey: string,
): Promise<Check> {
  const { url: SUPABASE_URL, key: SUPABASE_KEY } = backendConfig();
  const { res, latencyMs: latency, error, url, usedFallback } = await fetchFunctionWithFallback(
    `actio?path=${encodeURIComponent(path)}`,
    {
      primaryOrigin: SUPABASE_URL,
      primaryKey: SUPABASE_KEY || undefined,
      timeoutMs: TIMEOUT_MS,
    },
  );

  const base: Check = {
    id,
    group: "actiosae",
    name,
    url,
    status: "down",
    http_status: res?.status ?? null,
    latency_ms: latency,
  };
  if (!res) return { ...base, note: error ?? "sin respuesta" };
  if (!res.ok) return { ...base, note: `HTTP ${res.status}` };

  let payload: Record<string, unknown> | null = null;
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    return { ...base, status: "degraded", note: "respuesta no parseable" };
  }

  const value = payload?.[expectKey];
  const count = Array.isArray(value) ? value.length : 0;
  const backupPrefix = usedFallback ? `usando respaldo (${BACKUP_PROJECT_REF}); ` : "";
  return {
    ...base,
    status: count > 0 ? "ok" : "degraded",
    entities: count,
    note:
      count > 0
        ? (usedFallback ? `Respaldo activo (${BACKUP_PROJECT_REF})` : undefined)
        : `${backupPrefix}upstream sin datos en "${expectKey}"`,
  };
}

export const Route = createFileRoute("/api/public/health")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      GET: async ({ request }) => {
        if (new URL(request.url).searchParams.get("history") === "1") {
          const { readHistoryResponse } = await import("@/lib/health-history.server");
          return readHistoryResponse(request);
        }
        const reqUrl = new URL(request.url);
        const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? reqUrl.host;
        const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1");
        const proto = isLocal
          ? "http"
          : (request.headers.get("x-forwarded-proto") ?? reqUrl.protocol.replace(":", ""));
        const origin = `${proto}://${host}`;
        const started = Date.now();

        const checks = await Promise.all([
          // GTFS-Realtime (los 3 feeds)
          checkRealtime("gtfs-rt-vehicle-positions", "VehiclePositions", "gtfs-rt"),
          checkRealtime("gtfs-rt-trip-updates", "TripUpdates", "gtfs-rt-trip-updates"),
          checkRealtime("gtfs-rt-alerts", "ServiceAlerts", "gtfs-rt-alerts"),

          // GTFS estático propio
          checkUrl("gtfs-static-zip", "gtfs-static", "GTFS estático (zip)", `${origin}/gtfs-static.zip`, { method: "HEAD" }),
          checkUrl("gtfs-static-stops", "gtfs-static", "stops.txt", `${origin}/gtfs/stops.txt`, { method: "HEAD" }),
          checkUrl("gtfs-static-trips", "gtfs-static", "trips.txt", `${origin}/gtfs/trips.txt`, { method: "HEAD" }),

          // API propia
          checkUrl("api-gtfs-static-routes", "api", "API GTFS estático (routes)", `${origin}/api/public/gtfs-static/routes`),
          checkUrl("api-alerts", "api", "API de incidencias", `${origin}/api/public/alerts`),
          checkUrl("api-ads", "api", "API de publicidad", `${origin}/api/public/ads`),

          // ActioSAE (upstream vía proxy)
          checkActio("actio-routes", "ActioSAE route/list", "route/list", "routes"),
          checkActio("actio-stops", "ActioSAE stop/list", "stop/list", "stops"),
          checkActio("actio-vehicles", "ActioSAE vehiclePosition", "vehiclePosition", "gpsPositions"),
          checkActio("actio-alerts", "ActioSAE alert/list", "alert/list", "alerts"),
          checkUrl("actio-gtfs", "actiosae", "GTFS reconstruido de ActioSAE", `${origin}/api/public/actiosae/gtfs/routes.txt`, { method: "HEAD" }),
        ]);

        const down = checks.filter((c) => c.status === "down").length;
        const degraded = checks.filter((c) => c.status === "degraded").length;
        const overall: CheckStatus = down > 0 ? "down" : degraded > 0 ? "degraded" : "ok";

        const body = {
          status: overall,
          generated_at: new Date().toISOString(),
          took_ms: Date.now() - started,
          summary: {
            total: checks.length,
            ok: checks.length - down - degraded,
            degraded,
            down,
          },
          policy: {
            cors: {
              allow_origin: "*",
              allow_methods: ["GET", "HEAD", "OPTIONS"],
              allow_headers: ["Content-Type", "Authorization", "Accept", "Origin"],
              max_age_seconds: 86400,
              credentials: false,
            },
            rate_limit: {
              enforced: false,
              fair_use_requests_per_minute: 120,
              realtime_min_poll_seconds: 1,
              static_min_poll_seconds: 3600,
              note: "Sin límite duro, pero se pide uso razonable: máx. ~120 req/min por IP, GTFS-RT como mucho 1 req/s y GTFS estático como mucho 1 vez por hora. El abuso puede bloquearse.",
            },
          },
          checks,
        };

        // Default: always 200 with the real state in body + X-Health-Status.
        // Uptime monitors that want an HTTP failure can use ?strict=1 (503 when down).
        const strict = reqUrl.searchParams.get("strict") === "1";
        return new Response(JSON.stringify(body, null, 2), {
          status: strict && overall === "down" ? 503 : 200,
          headers: {
            ...CORS,
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "X-Health-Status": overall,
          },
        });
      },
    },
  },
});
