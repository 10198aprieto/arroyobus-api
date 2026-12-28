// GTFS-Realtime ServiceAlerts feed for Arroyo de la Encomienda.
//
// GET /functions/v1/gtfs-rt-alerts              -> application/x-protobuf
// GET /functions/v1/gtfs-rt-alerts?format=json  -> JSON debug
//
// informed_entity route_id / stop_id values are validated against the
// published static GTFS (https://arroyobus-api.lovable.app/gtfs-static.zip).

const BASE = "https://arroyo.actiosae.com";
const API_KEY = "AIzaSyCvtaF21g0lPX0cTgOiIcHZNZRQlw2TRVA";
const ANDROID_PACKAGE = "com.geoactio.arroyo_encomienda";
const ANDROID_CERT_SHA1 = "222E5B204DE7B52F04DBED2A8B7947D566B0C2CA";
const FEED_ID = "arroyo";
// agency_id as declared in the static GTFS agency.txt
const AGENCY_ID = "laregional";
const FEED_TTL_MS = 60_000;

// ---------- static GTFS reference ----------
const STATIC_BASE = Deno.env?.get("STATIC_BASE") || "https://arroyobus-api.lovable.app/gtfs";
const STATIC_TTL_MS = 5 * 60_000;

// The Arroyo static GTFS gives every line its own stop_id for a shared physical
// stop, while the operator API (and older alerts) use one id per physical stop.
// Operator stop id -> static stop_ids, so an alert reaches every line at the stop.
const OPERATOR_STOPS: Record<string, string> = {
  "1":"A1 B2 R1", "2":"A2 B3 R2", "3":"A3 B4 R3", "4":"A4 VV5", "5":"A5", "6":"A6", "7":"A7", "8":"A8",
  "9":"A9", "10":"A10", "11":"A11", "12":"A12 B29 R28 VI6 VV11", "13":"A13", "14":"A14", "15":"A15",
  "16":"A16", "17":"A17", "18":"A18 B23 R22", "19":"A19", "20":"A20", "21":"A21", "22":"A22",
  "23":"A23 B16 R15", "24":"A24 B17 R16", "25":"A25 B18 R17", "26":"A26", "27":"A27", "28":"A28", "29":"A29",
  "30":"A30", "31":"A31", "32":"A32", "33":"A33", "34":"A34", "35":"A35", "36":"A36", "37":"A37 B38 R37",
  "38":"A38 B39 R38", "39":"A39 R39", "40":"B5 R4", "41":"B6 R5", "42":"B7 R6", "43":"B8 R7", "44":"B9 R8",
  "45":"B10 R9 VI1 VV6", "46":"B11 R10", "47":"B12 R11", "48":"B13 R12 VI2 VV7", "49":"B14 R13",
  "50":"B15 R14 VI3 VV8", "51":"B20 R19", "53":"B25 R24", "54":"B27 R26", "55":"B28 R27", "56":"B30 R29",
  "57":"B31 R30", "58":"B32 R31 VI7 VV12", "59":"B33 R32", "60":"B34 R33 VI8 VV13", "61":"B35 R34 VI9 VV14",
  "62":"B36 R35", "63":"B37 R36 VI10", "64":"B1", "65":"VI11 VV4", "66":"VI12 VV1", "67":"VI13 VV2",
  "68":"B19 R18", "69":"B21 R20 VI4 VV9", "70":"B22 R21", "71":"B24 R23 VI5 VV10", "72":"B26 R25",
  "74":"VI14 VV3",
};
const ARROYO_STOP_ALIASES = new Map<string, string[]>(
  Object.entries(OPERATOR_STOPS).map(([operatorId, ids]) => [operatorId, ids.split(" ")] as [string, string[]]),
);
export function arroyoStopAliases(): Map<string, string[]> { return ARROYO_STOP_ALIASES; }

interface StaticGtfs { routeIds: Set<string>; stopIds: Set<string>; agencyId?: string; stopAliases?: Map<string, string[]>; }
const LAGUNA_GTFS: StaticGtfs = {
  agencyId: "ECSA",
  routeIds: new Set(["L01", "L01V", "L02", "L02V"]),
  stopIds: new Set(Array.from({ length: 22 }, (_, i) => String(i + 1))),
};
let staticCache: { at: number; data: StaticGtfs } | null = null;

async function fetchStaticJson(file: string): Promise<Record<string, string>[]> {
  const r = await fetch(`${STATIC_BASE}/${file}.json`, { headers: { Accept: "application/json" }, cache: "no-store" });
  if (!r.ok) throw new Error(`static ${file} ${r.status}`);
  const j = await r.json();
  return Array.isArray(j) ? j as Record<string, string>[] : [];
}

async function getStaticGtfs(): Promise<StaticGtfs | null> {
  if (staticCache && Date.now() - staticCache.at < STATIC_TTL_MS) return staticCache.data;
  try {
    const [agency, routes, stops] = await Promise.all([
      fetchStaticJson("agency").catch(() => []),
      fetchStaticJson("routes"),
      fetchStaticJson("stops"),
    ]);
    const data: StaticGtfs = {
      agencyId: agency[0]?.["agency_id"] || AGENCY_ID,
      routeIds: new Set(routes.map((r) => r["route_id"]).filter(Boolean)),
      stopIds: new Set(stops.map((s) => s["stop_id"]).filter(Boolean)),
      stopAliases: ARROYO_STOP_ALIASES,
    };
    staticCache = { at: Date.now(), data };
    return data;
  } catch (err) {
    console.error("static gtfs load failed:", err instanceof Error ? err.message : err);
    return staticCache?.data ?? null;
  }
}

function idsOf(list: unknown[] | undefined, key: "routeId" | "stopId"): string[] {
  if (!list) return [];
  return list
    .map((x) => (typeof x === "string" ? x : (x as Record<string, string | undefined>)?.[key]))
    .filter((x): x is string => Boolean(x));
}

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

interface AlertMessage {
  lang: string;
  title: string;
  body: string;
}

interface Alert {
  cause?: number;
  effect?: number;
  alertId: string;
  id?: string;
  feedId?: string;
  category?: number;
  categoryName?: string;
  createdAt?: string;
  createdBy?: string;
  endDate?: string;
  frequency?: number;
  frequencyName?: string;
  routes?: string[] | Array<{ routeId?: string }>;
  name?: string;
  priority?: number;
  startDate?: string;
  stops?: string[] | Array<{ stopId?: string }>;
  url?: string;
  messages?: AlertMessage[];
}

// ---------- tiny protobuf writer ----------
class PbWriter {
  private chunks: number[] = [];
  bytes() { return new Uint8Array(this.chunks); }
  private vi(v: number) {
    let n = v >>> 0;
    while (n > 0x7f) { this.chunks.push((n & 0x7f) | 0x80); n >>>= 7; }
    this.chunks.push(n & 0x7f);
  }
  private vi64(v: number) {
    let lo = v >>> 0, hi = Math.floor(v / 0x100000000) >>> 0;
    while (hi > 0 || lo > 0x7f) {
      this.chunks.push((lo & 0x7f) | 0x80);
      const carry = (hi & 0x7f) << 25;
      lo = ((lo >>> 7) | carry) >>> 0;
      hi >>>= 7;
    }
    this.chunks.push(lo & 0x7f);
  }
  tagVarint(field: number, value: number) {
    this.vi((field << 3) | 0);
    if (value > 0xffffffff) this.vi64(value); else this.vi(value);
  }
  tagString(field: number, value: string) {
    this.vi((field << 3) | 2);
    const b = new TextEncoder().encode(value);
    this.vi(b.length);
    for (const x of b) this.chunks.push(x);
  }
  tagMessage(field: number, sub: Uint8Array) {
    this.vi((field << 3) | 2);
    this.vi(sub.length);
    for (const x of sub) this.chunks.push(x);
  }
}

function parseTs(s?: string): number | null {
  if (!s) return null;
  const t = Date.parse(s);
  if (!Number.isNaN(t)) return Math.floor(t / 1000);
  const n = Number(s);
  if (!Number.isNaN(n)) return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
  return null;
}

function encTranslatedString(text: string, lang?: string): Uint8Array {
  const w = new PbWriter();
  // Translation message inside TranslatedString
  const tw = new PbWriter();
  tw.tagString(1, text); // text
  if (lang) tw.tagString(2, lang); // language
  w.tagMessage(1, tw.bytes()); // translation (repeated field 1)
  return w.bytes();
}

function encActivePeriod(start?: string, end?: string): Uint8Array {
  const w = new PbWriter();
  const s = parseTs(start);
  const e = parseTs(end);
  if (s !== null) w.tagVarint(1, s); // start (uint64)
  if (e !== null) w.tagVarint(2, e); // end (uint64)
  return w.bytes();
}

/** One EntitySelector: a single route_id, a single stop_id, or the agency. */
function encEntitySelector(sel: { routeId?: string; stopId?: string }, agencyId = AGENCY_ID): Uint8Array {
  const w = new PbWriter();
  if (sel.routeId) w.tagString(3, sel.routeId); // route_id
  else if (sel.stopId) w.tagString(5, sel.stopId); // stop_id
  else w.tagString(1, agencyId); // agency_id (static GTFS agency)
  return w.bytes();
}

/** Route/stop ids that exist in the static GTFS; falls back to agency-wide. */
export function selectorsFor(a: Alert, gtfs: StaticGtfs | null): Array<{ routeId?: string; stopId?: string }> {
  const routeIds = idsOf(a.routes, "routeId").filter((id) => !gtfs || gtfs.routeIds.has(id));
  const stopIds = [...new Set(idsOf(a.stops, "stopId").flatMap((id) =>
    !gtfs || gtfs.stopIds.has(id) ? [id] : (gtfs.stopAliases?.get(id) ?? []).filter((alias) => gtfs.stopIds.has(alias))))];
  const out = [
    ...routeIds.map((routeId) => ({ routeId })),
    ...stopIds.map((stopId) => ({ stopId })),
  ];
  return out.length > 0 ? out : [{}];
}

function encAlert(a: Alert, gtfs: StaticGtfs | null): Uint8Array {
  const w = new PbWriter();

  // active_period (field 1, repeated)
  const ap = encActivePeriod(a.startDate, a.endDate);
  if (ap.length > 0) w.tagMessage(1, ap);

  // informed_entity (field 5, repeated) — one selector per static id
  for (const sel of selectorsFor(a, gtfs)) {
    w.tagMessage(5, encEntitySelector(sel, gtfs?.agencyId));
  }

  // cause (field 6): default OTHER_CAUSE (1)
  w.tagVarint(6, a.cause ?? 1);

  // effect (field 7): default UNKNOWN_EFFECT (7)
  w.tagVarint(7, a.effect ?? 7);

  const msg = a.messages?.[0];
  if (msg) {
    if (msg.title) w.tagMessage(10, encTranslatedString(msg.title, msg.lang)); // header_text
    if (msg.body) w.tagMessage(11, encTranslatedString(msg.body, msg.lang)); // description_text
  }
  if (a.url) w.tagMessage(9, encTranslatedString(a.url)); // url

  return w.bytes();
}

function encFeedEntity(id: string, alert: Uint8Array): Uint8Array {
  const w = new PbWriter();
  w.tagString(1, id); // id
  w.tagMessage(5, alert); // alert (field 5)
  return w.bytes();
}

function encFeedHeader(ts: number): Uint8Array {
  const w = new PbWriter();
  w.tagString(1, "2.0"); // gtfs_realtime_version
  w.tagVarint(2, 0); // incrementality = FULL_DATASET
  w.tagVarint(3, ts); // timestamp
  return w.bytes();
}

export function encFeedMessage(alerts: Alert[], feedTs: number, gtfs: StaticGtfs | null): Uint8Array {
  const w = new PbWriter();
  w.tagMessage(1, encFeedHeader(feedTs));
  for (const a of alerts) {
    w.tagMessage(2, encFeedEntity(a.alertId ?? a.id ?? "alert", encAlert(a, gtfs)));
  }
  return w.bytes();
}

// ---------- upstream fetch ----------
const upHeaders = {
  "X-Android-Package": ANDROID_PACKAGE,
  "X-Android-Cert": ANDROID_CERT_SHA1,
  "Accept": "application/json",
};

let alertsCache: { at: number; alerts: Alert[] } | null = null;
async function fetchAlerts(): Promise<Alert[]> {
  if (alertsCache && Date.now() - alertsCache.at < FEED_TTL_MS) return alertsCache.alerts;
  const u = new URL(`${BASE}/bff/mobile/alert/list`);
  u.searchParams.set("feedId", FEED_ID);
  u.searchParams.set("key", API_KEY);
  const r = await fetch(u, { headers: upHeaders });
  if (!r.ok) throw new Error(`alerts ${r.status}`);
  const json = await r.json().catch(() => []);
  const alerts = Array.isArray(json) ? json as Alert[] : [];
  alertsCache = { at: Date.now(), alerts };
  return alerts;
}

// ---------- RíoBUS feed (own alerts table, feed = 'riobus') ----------
const RIOBUS_TTL_MS = 2_000;
const ownAlertsCache = new Map<string, { at: number; alerts: Alert[] }>();

interface DbAlertRow {
  id: string;
  header: string;
  description: string;
  cause: number;
  effect: number;
  route_ids: string[];
  stop_ids: string[];
  url: string | null;
  start_at: string;
  end_at: string | null;
}

export async function fetchOwnAlerts(feed: "riobus" | "laguna"): Promise<Alert[]> {
  const cached = ownAlertsCache.get(feed);
  if (cached && Date.now() - cached.at < RIOBUS_TTL_MS) return cached.alerts;
  const base = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!base || !key) throw new Error("Missing backend configuration");
  const u = new URL(`${base}/rest/v1/alerts`);
  u.searchParams.set("select", "id,header,description,cause,effect,route_ids,stop_ids,url,start_at,end_at");
  u.searchParams.set("activo", "eq.true");
  u.searchParams.set("feed", `eq.${feed}`);
  u.searchParams.set("order", "start_at.desc");
  const r = await fetch(u, { headers: { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }), Accept: "application/json" } });
  if (!r.ok) throw new Error(`${feed} alerts ${r.status}`);
  const rows = (await r.json()) as DbAlertRow[];
  const now = new Date().toISOString();
  const alerts: Alert[] = rows
    .filter((a) => a.start_at <= now && (!a.end_at || a.end_at > now))
    .map((a) => ({
      alertId: a.id,
      cause: a.cause,
      effect: a.effect,
      startDate: a.start_at,
      endDate: a.end_at ?? undefined,
      url: a.url ?? undefined,
      routes: a.route_ids ?? [],
      stops: a.stop_ids ?? [],
      messages: [{ lang: "es", title: a.header, body: a.description ?? "" }],
    }));
  ownAlertsCache.set(feed, { at: Date.now(), alerts });
  return alerts;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }
  try {
    const url = new URL(req.url);
    const format = url.searchParams.get("format");
    const feed = url.searchParams.get("feed");
    // Own feeds stay isolated from each other and the original Actio feed.
    const ownFeed = feed === "riobus" || feed === "laguna";
    const [alerts, gtfs] = ownFeed
      ? [await fetchOwnAlerts(feed), feed === "laguna" ? LAGUNA_GTFS : null]
      : await Promise.all([fetchAlerts(), getStaticGtfs()]);
    const feedTs = Math.floor(Date.now() / 1000);
    const cacheMaxAge = ownFeed ? 2 : 60;

    if (format === "json") {
      const entity = alerts.map((a) => {
        const msg = a.messages?.[0];
        return {
          id: a.alertId ?? a.id,
          alert: {
            active_period: [{ start: parseTs(a.startDate), end: parseTs(a.endDate) }],
            informed_entity: selectorsFor(a, gtfs).map((sel) => ({
              agency_id: !sel.routeId && !sel.stopId ? gtfs?.agencyId ?? AGENCY_ID : undefined,
              route_id: sel.routeId,
              stop_id: sel.stopId,
            })),
            cause: a.cause ?? "OTHER_CAUSE",
            effect: a.effect ?? "UNKNOWN_EFFECT",
            url: a.url ? { translation: [{ text: a.url }] } : undefined,
            header_text: msg?.title ? { translation: [{ text: msg.title, language: msg.lang }] } : undefined,
            description_text: msg?.body ? { translation: [{ text: msg.body, language: msg.lang }] } : undefined,
          },
        };
      });
      return new Response(
        JSON.stringify({
          header: { gtfs_realtime_version: "2.0", incrementality: "FULL_DATASET", timestamp: feedTs },
          entity,
        }, null, 2),
        {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": `public, max-age=${cacheMaxAge}`,
            "X-Robots-Tag": "noindex, nofollow",
          },
        },
      );
    }

    const pb = encFeedMessage(alerts, feedTs, gtfs);
    return new Response(pb, {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/x-protobuf",
        "Content-Disposition": `inline; filename="${ownFeed ? `${feed}-service-alerts.pb` : "service-alerts.pb"}"`,
        "X-Robots-Tag": "noindex, nofollow",
        "Cache-Control": `public, max-age=${cacheMaxAge}`,
        "X-Alert-Count": String(alerts.length),
        "X-Feed-Timestamp": String(feedTs),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    console.error("gtfs-rt-alerts error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 502,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
