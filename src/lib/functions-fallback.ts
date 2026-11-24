export const PRIMARY_FUNCTIONS_DEFAULT_ORIGIN = "https://enzeyiwpoomhlxmcjivn.supabase.co";
export const BACKUP_PROJECT_REF = "wcmbvrqcnkplsodqybba";
export const BACKUP_FUNCTIONS_ORIGIN = `https://${BACKUP_PROJECT_REF}.supabase.co`;

const PRIMARY_COOLDOWN_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 6_000;

export type FunctionOriginKind = "primary" | "backup";

export interface FunctionFetchOptions {
  primaryOrigin?: string | undefined;
  primaryKey?: string | undefined;
  backupOrigin?: string | undefined;
  init?: RequestInit | undefined;
  timeoutMs?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
  bypassCooldown?: boolean | undefined;
}

export interface FunctionFetchResult {
  res: Response | null;
  origin: FunctionOriginKind;
  originUrl: string;
  url: string;
  latencyMs: number;
  error: string | null;
  usedFallback: boolean;
}

let primaryCooldownUntil = 0;

export function resetPrimaryCooldown(): void {
  primaryCooldownUntil = 0;
}

export function normalizeOrigin(raw?: string): string {
  return (raw ?? "").trim().replace(/\/+$/, "");
}

export function getActiveFunctionsOrigin(primaryOrigin?: string): {
  origin: string;
  kind: FunctionOriginKind;
} {
  const primary = normalizeOrigin(primaryOrigin) || PRIMARY_FUNCTIONS_DEFAULT_ORIGIN;
  if (Date.now() < primaryCooldownUntil && primary !== BACKUP_FUNCTIONS_ORIGIN) {
    return { origin: BACKUP_FUNCTIONS_ORIGIN, kind: "backup" };
  }
  return { origin: primary, kind: "primary" };
}

/** Any network error or non-400 error status means the primary project is unavailable. */
export function shouldFailoverResponse(res: Response | null): boolean {
  if (!res) return true;
  if (res.ok) return false;
  return res.status !== 400;
}

function buildHeaders(
  baseHeaders: HeadersInit | undefined,
  kind: FunctionOriginKind,
  primaryKey?: string,
): Headers {
  const h = new Headers(baseHeaders);
  if (kind === "primary") {
    if (primaryKey) {
      if (!h.has("apikey")) h.set("apikey", primaryKey);
      if (!h.has("Authorization") && !primaryKey.startsWith("sb_")) {
        h.set("Authorization", `Bearer ${primaryKey}`);
      }
    }
  } else {
    h.delete("apikey");
    h.delete("Authorization");
  }
  return h;
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ res: Response | null; latencyMs: number; error: string | null }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    return { res, latencyMs: Date.now() - started, error: null };
  } catch (err) {
    return {
      res: null,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : "fetch error",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchFunctionWithFallback(
  fnPath: string,
  opts: FunctionFetchOptions = {},
): Promise<FunctionFetchResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const cleanPath = fnPath.replace(/^\/+/, "");
  const primaryOrigin = normalizeOrigin(opts.primaryOrigin) || PRIMARY_FUNCTIONS_DEFAULT_ORIGIN;
  const backupOrigin = normalizeOrigin(opts.backupOrigin) || BACKUP_FUNCTIONS_ORIGIN;
  const hasDistinctBackup = primaryOrigin !== backupOrigin;
  const baseInit = opts.init ?? {};

  const tryOrigin = async (kind: FunctionOriginKind, originUrl: string) => {
    const url = `${originUrl}/functions/v1/${cleanPath}`;
    const headers = buildHeaders(baseInit.headers, kind, opts.primaryKey);
    const attempt = await fetchWithTimeout(fetchImpl, url, { ...baseInit, headers }, timeoutMs);
    return { ...attempt, origin: kind, originUrl, url };
  };

  const inCooldown = !opts.bypassCooldown && hasDistinctBackup && Date.now() < primaryCooldownUntil;

  if (inCooldown) {
    const backup = await tryOrigin("backup", backupOrigin);
    if (!shouldFailoverResponse(backup.res)) {
      return { ...backup, usedFallback: true };
    }
    // Backup failed during cooldown: probe primary as last resort.
    const primary = await tryOrigin("primary", primaryOrigin);
    if (!shouldFailoverResponse(primary.res)) {
      primaryCooldownUntil = 0;
      return { ...primary, usedFallback: false };
    }
    return { ...(backup.res ? backup : primary), usedFallback: true };
  }

  const primary = await tryOrigin("primary", primaryOrigin);
  if (!shouldFailoverResponse(primary.res) || !hasDistinctBackup) {
    if (primary.res && !shouldFailoverResponse(primary.res)) primaryCooldownUntil = 0;
    return { ...primary, usedFallback: false };
  }

  primaryCooldownUntil = Date.now() + PRIMARY_COOLDOWN_MS;
  const backup = await tryOrigin("backup", backupOrigin);
  if (backup.res && !shouldFailoverResponse(backup.res)) {
    return {
      ...backup,
      latencyMs: primary.latencyMs + backup.latencyMs,
      usedFallback: true,
    };
  }

  const chosen = backup.res ? backup : primary;
  return {
    ...chosen,
    latencyMs: primary.latencyMs + backup.latencyMs,
    usedFallback: chosen.origin === "backup",
  };
}