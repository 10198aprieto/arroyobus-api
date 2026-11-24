import { createFileRoute } from "@tanstack/react-router";
import { fetchFunctionWithFallback } from "@/lib/functions-fallback";

const ALLOWED_FEEDS = new Set(["gtfs-rt", "gtfs-rt-trip-updates", "gtfs-rt-alerts"]);
const ALLOWED_ALERT_FEEDS = new Set(["arroyo", "riobus", "laguna"]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept, Origin",
  "Access-Control-Max-Age": "86400",
};

export const Route = createFileRoute("/api/public/gtfs-rt/$feed")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      GET: async ({ request, params }) => {
        const feedName = params.feed;
        if (!ALLOWED_FEEDS.has(feedName)) {
          return Response.json(
            { error: "Feed no válido", available: [...ALLOWED_FEEDS] },
            { status: 404, headers: CORS },
          );
        }

        const reqUrl = new URL(request.url);
        const qs = new URLSearchParams();
        const format = reqUrl.searchParams.get("format");
        if (format === "json") qs.set("format", "json");

        const operatorFeed = reqUrl.searchParams.get("feed");
        if (feedName === "gtfs-rt-alerts" && operatorFeed && ALLOWED_ALERT_FEEDS.has(operatorFeed)) {
          qs.set("feed", operatorFeed);
        }

        const fnPath = qs.size > 0 ? `${feedName}?${qs.toString()}` : feedName;
        const result = await fetchFunctionWithFallback(fnPath, {
          primaryOrigin: process.env["SUPABASE_URL"],
          primaryKey: process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_ANON_KEY"],
          timeoutMs: 8_000,
        });

        if (!result.res) {
          return Response.json(
            { error: result.error ?? "Feeds no disponibles" },
            { status: 502, headers: { ...CORS, "X-Feed-Origin": result.origin } },
          );
        }

        const body = await result.res.arrayBuffer();
        const headers: Record<string, string> = {
          ...CORS,
          "Content-Type":
            result.res.headers.get("Content-Type") ??
            (format === "json" ? "application/json; charset=utf-8" : "application/x-protobuf"),
          "Cache-Control": "no-store",
          "X-Feed-Origin": result.origin,
        };
        if (operatorFeed === "riobus" || operatorFeed === "laguna") {
          headers["X-Robots-Tag"] = "noindex";
        }

        return new Response(body, { status: result.res.status, headers });
      },
    },
  },
});