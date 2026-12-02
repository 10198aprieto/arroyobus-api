import { beforeEach, expect, test } from "bun:test";
import {
  BACKUP_FUNCTIONS_ORIGIN,
  PRIMARY_FUNCTIONS_DEFAULT_ORIGIN,
  fetchFunctionWithFallback,
  resetPrimaryCooldown,
} from "../src/lib/functions-fallback";

beforeEach(() => {
  resetPrimaryCooldown();
});

test("uses primary when enzeyiwpoomhlxmcjivn responds 200", async () => {
  const calls: { url: string; auth: string | null }[] = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, auth: headers.get("Authorization") });
    return new Response(JSON.stringify({ entity: [] }), { status: 200 });
  }) as typeof fetch;

  const res = await fetchFunctionWithFallback("gtfs-rt?format=json", {
    primaryOrigin: PRIMARY_FUNCTIONS_DEFAULT_ORIGIN,
    primaryKey: "primary-jwt",
    fetchImpl: mockFetch,
  });

  expect(res.origin).toBe("primary");
  expect(res.usedFallback).toBe(false);
  expect(res.res?.status).toBe(200);
  expect(calls.length).toBe(1);
  expect(calls[0]?.url).toBe(`${PRIMARY_FUNCTIONS_DEFAULT_ORIGIN}/functions/v1/gtfs-rt?format=json`);
  expect(calls[0]?.auth).toBe("Bearer primary-jwt");
});

test("switches to wcmbvrqcnkplsodqybba and strips primary auth headers when primary fails", async () => {
  const calls: { url: string; apikey: string | null; auth: string | null }[] = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, apikey: headers.get("apikey"), auth: headers.get("Authorization") });
    if (url.startsWith(PRIMARY_FUNCTIONS_DEFAULT_ORIGIN)) {
      throw new Error("Could not resolve host");
    }
    return new Response(JSON.stringify({ routes: [{ routeId: "Azul" }] }), { status: 200 });
  }) as typeof fetch;

  const res = await fetchFunctionWithFallback("actio?path=route/list", {
    primaryOrigin: PRIMARY_FUNCTIONS_DEFAULT_ORIGIN,
    primaryKey: "primary-jwt",
    fetchImpl: mockFetch,
  });

  expect(res.origin).toBe("backup");
  expect(res.usedFallback).toBe(true);
  expect(res.url).toBe(`${BACKUP_FUNCTIONS_ORIGIN}/functions/v1/actio?path=route/list`);
  expect(res.res?.status).toBe(200);
  expect(calls.length).toBe(2);
  expect(calls[1]?.apikey).toBeNull();
  expect(calls[1]?.auth).toBeNull();
});

test("does not fail over on explicit HTTP 400 from primary", async () => {
  const calls: string[] = [];
  const mockFetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ error: "invalid path" }), { status: 400 });
  }) as typeof fetch;

  const res = await fetchFunctionWithFallback("actio?path=bad", {
    primaryOrigin: PRIMARY_FUNCTIONS_DEFAULT_ORIGIN,
    fetchImpl: mockFetch,
  });

  expect(res.origin).toBe("primary");
  expect(res.usedFallback).toBe(false);
  expect(res.res?.status).toBe(400);
  expect(calls.length).toBe(1);
});

test("uses backup directly during cooldown and probes primary again if backup fails", async () => {
  let backupUp = true;
  let primaryUp = false;
  const calls: string[] = [];
  const mockFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith(PRIMARY_FUNCTIONS_DEFAULT_ORIGIN)) {
      if (!primaryUp) return new Response("paused", { status: 540 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (!backupUp) return new Response("down", { status: 503 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  const first = await fetchFunctionWithFallback("gtfs-rt-alerts?format=json", { fetchImpl: mockFetch });
  expect(first.origin).toBe("backup");
  expect(calls.length).toBe(2);

  // Second call during cooldown goes straight to backup
  const second = await fetchFunctionWithFallback("gtfs-rt-trip-updates?format=json", { fetchImpl: mockFetch });
  expect(second.origin).toBe("backup");
  expect(calls.length).toBe(3);
  expect(calls[2]).toStartWith(BACKUP_FUNCTIONS_ORIGIN);

  // If backup goes down and primary recovered, it falls back to primary
  backupUp = false;
  primaryUp = true;
  const third = await fetchFunctionWithFallback("gtfs-rt?format=json", { fetchImpl: mockFetch });
  expect(third.origin).toBe("primary");
  expect(third.usedFallback).toBe(false);
});