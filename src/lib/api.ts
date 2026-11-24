import {
  fetchFunctionWithFallback,
  getActiveFunctionsOrigin,
  type FunctionOriginKind,
} from "@/lib/functions-fallback";

const PRIMARY_ORIGIN = import.meta.env.VITE_SUPABASE_URL;
const PRIMARY_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export function getActiveActioBase(): string {
  return `${getActiveFunctionsOrigin(PRIMARY_ORIGIN).origin}/functions/v1/actio`;
}

export async function probeActiveFunctionsOrigin(): Promise<{
  origin: string;
  kind: FunctionOriginKind;
}> {
  const result = await fetchFunctionWithFallback("gtfs-rt?format=json", {
    primaryOrigin: PRIMARY_ORIGIN,
    primaryKey: PRIMARY_KEY,
    timeoutMs: 4_000,
  });
  return { origin: result.originUrl, kind: result.origin };
}

export async function actioGet<T = unknown>(path: string, extra?: Record<string, string>): Promise<T> {
  const params = new URLSearchParams();
  params.set("path", path);
  if (extra) for (const [k, v] of Object.entries(extra)) params.set(k, v);
  const { res, error } = await fetchFunctionWithFallback(`actio?${params.toString()}`, {
    primaryOrigin: PRIMARY_ORIGIN,
    primaryKey: PRIMARY_KEY,
  });
  if (!res) throw new Error(error ?? `${path} -> sin respuesta`);
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json() as Promise<T>;
}

export async function actioPost<T = unknown>(path: string, body: unknown): Promise<T> {
  const params = new URLSearchParams();
  params.set("path", path);
  const { res, error } = await fetchFunctionWithFallback(`actio?${params.toString()}`, {
    primaryOrigin: PRIMARY_ORIGIN,
    primaryKey: PRIMARY_KEY,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  });
  if (!res) throw new Error(error ?? `${path} -> sin respuesta`);
  const text = await res.text();
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* keep text */ }
  if (!res.ok) throw new Error(typeof parsed === "string" ? parsed : JSON.stringify(parsed));
  return parsed as T;
}