import { createFileRoute } from "@tanstack/react-router";
import { fetchFunctionWithFallback } from "@/lib/functions-fallback";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept, Origin",
  "Access-Control-Max-Age": "86400",
};

function validatePath(raw: string | null): string | null {
  const path = (raw ?? "").trim().replace(/^\/+/, "");
  if (!path || path.length > 200 || path.includes("..") || path.includes("://")) return null;
  return path;
}

async function handleProxy(request: Request, method: "GET" | "POST") {
  const reqUrl = new URL(request.url);
  const path = validatePath(reqUrl.searchParams.get("path"));
  if (!path) {
    return Response.json({ error: "Parámetro path inválido" }, { status: 400, headers: CORS });
  }

  const qs = new URLSearchParams();
  qs.set("path", path);
  for (const [k, v] of reqUrl.searchParams) {
    if (k !== "path" && k !== "key" && k !== "feedId") qs.set(k, v);
  }

  const init: RequestInit = { method };
  if (method === "POST") {
    init.headers = { "Content-Type": "application/json" };
    init.body = await request.text();
  }

  const result = await fetchFunctionWithFallback(`actio?${qs.toString()}`, {
    primaryOrigin: process.env["SUPABASE_URL"],
    primaryKey: process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_ANON_KEY"],
    init,
    timeoutMs: 8_000,
  });

  if (!result.res) {
    return Response.json(
      { error: result.error ?? "Proxy ActioSAE no disponible" },
      { status: 502, headers: { ...CORS, "X-Feed-Origin": result.origin } },
    );
  }

  const body = await result.res.text();
  return new Response(body, {
    status: result.res.status,
    headers: {
      ...CORS,
      "Content-Type": result.res.headers.get("Content-Type") ?? "application/json; charset=utf-8",
      "Cache-Control": method === "GET" ? "public, max-age=1" : "no-store",
      "X-Feed-Origin": result.origin,
    },
  });
}

export const Route = createFileRoute("/api/public/actio")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      GET: async ({ request }) => handleProxy(request, "GET"),
      POST: async ({ request }) => handleProxy(request, "POST"),
    },
  },
});