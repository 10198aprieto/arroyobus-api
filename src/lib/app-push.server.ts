import { AppPushError, firebaseErrorCode, pushMessage, type SubscriptionStore } from './app-push';

export const FIREBASE_PROJECT_NUMBER = '563241747630';
// Populate only with Firebase App IDs supplied by the owner; never allow arbitrary project apps.
export const FIREBASE_ALLOWED_APP_IDS = ['1:563241747630:ios:f39c7ff86c929a8dfa593f', '1:563241747630:android:206fd8105ef341b7fa593f'];
const jwksUrl = 'https://firebaseappcheck.googleapis.com/v1/jwks';
const fromBase64 = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
export async function verifyAppCheck(request: Request, allowedApps = FIREBASE_ALLOWED_APP_IDS) {
  const token = request.headers.get('X-Firebase-AppCheck');
  if (!token || token.length > 8192) throw new AppPushError('App Check requerido', 401);
  if (!allowedApps.length) throw new AppPushError('Faltan las apps autorizadas de Firebase', 503);
  const parts = token.split('.');
  if (parts.length !== 3) throw new AppPushError('App Check inválido', 401);
  let header: { alg?: string; typ?: string; kid?: string }; let payload: { iss?: string; aud?: string[]; sub?: string; exp?: number; iat?: number };
  try { header = JSON.parse(new TextDecoder().decode(fromBase64(parts[0]!))); payload = JSON.parse(new TextDecoder().decode(fromBase64(parts[1]!))); } catch { throw new AppPushError('App Check inválido', 401); }
  const now = Date.now() / 1000;
  if (header.alg !== 'RS256' || header.typ !== 'JWT' || typeof header.kid !== 'string' || payload.iss !== `https://firebaseappcheck.googleapis.com/${FIREBASE_PROJECT_NUMBER}` || !Array.isArray(payload.aud) || !payload.aud.includes(`projects/${FIREBASE_PROJECT_NUMBER}`) || typeof payload.exp !== 'number' || payload.exp <= now || typeof payload.iat !== 'number' || payload.iat > now + 60 || typeof payload.sub !== 'string' || !allowedApps.includes(payload.sub)) throw new AppPushError('App Check inválido', 401);
  const response = await fetch(jwksUrl, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new AppPushError('Verificación de Firebase no disponible', 503);
  const body = await response.json() as { keys?: (JsonWebKey & { kid?: string })[] };
  const jwk = body.keys?.find(key => key.kid === header.kid && key.kty === 'RSA');
  if (!jwk) throw new AppPushError('App Check inválido', 401);
  try {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromBase64(parts[2]!), new TextEncoder().encode(`${parts[0]}.${parts[1]}`))) throw new Error('signature');
  } catch { throw new AppPushError('App Check inválido', 401); }
  return payload.sub;
}
export async function tokenHash(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
export function subscriptionStore(): SubscriptionStore {
  return {
    async save(input, appId) {
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const { error } = await supabaseAdmin.from('app_push_subscriptions').upsert({ token_hash: await tokenHash(input.token), token: input.token, platform: input.platform, lines: input.lines, app_id: appId, updated_at: new Date().toISOString() }, { onConflict: 'token_hash' });
      if (error) throw new Error('Subscription save failed');
    },
    async remove(input) {
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const { error } = await supabaseAdmin.from('app_push_subscriptions').delete().eq('token_hash', await tokenHash(input.token));
      if (error) throw new Error('Subscription delete failed');
    },
  };
}
export async function dispatchAppPush() {
  const lovableKey = process.env['LOVABLE_API_KEY']; const firebaseKey = process.env['FIREBASE_MESSAGING_API_KEY'];
  if (!lovableKey || !firebaseKey) throw new AppPushError('Firebase no disponible', 503);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  let sent = 0; let failed = 0;
  // Bounded, sequential pages avoid retaining an entire subscriber list or exceeding outbound limits.
  for (let page = 0; page < 5; page++) {
    const batch = await supabaseAdmin.rpc('claim_app_push_batch');
    if (batch.error) throw new AppPushError('No se pudo leer la cola de avisos', 503);
    const rows = batch.data ?? []; if (!rows.length) break;
    for (const row of rows) {
      let status: number | null = null;
      let state: 'sent' | 'pending' | 'failed' | 'unknown' = 'unknown';
      try {
        const response = await fetch('https://connector-gateway.lovable.dev/firebase_messaging/v1/projects/_/messages:send', { method: 'POST', headers: { Authorization: `Bearer ${lovableKey}`, 'X-Connection-Api-Key': firebaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify(pushMessage(row.token, row)), signal: AbortSignal.timeout(15000) });
        status = response.status;
        if (response.ok) { state = 'sent'; sent++; }
        else {
          let errorBody: unknown; try { errorBody = await response.json(); } catch { errorBody = {}; }
          const code = firebaseErrorCode(errorBody);
          // Do not log provider responses that may contain private device tokens.
          console.error('Firebase push rejected', { status, code: code ?? 'provider-error' });
          if (code === 'UNREGISTERED') {
            const removed = await supabaseAdmin.from('app_push_subscriptions').delete().eq('token_hash', row.token_hash).eq('token', row.token);
            if (removed.error) throw new Error('Token cleanup failed');
          }
          state = (status === 429 || status >= 500) && row.attempts < 3 ? 'pending' : 'failed'; failed++;
        }
      } catch { failed++; /* Ambiguous network outcomes are never resent automatically. */ }
      const recorded = await supabaseAdmin.from('app_push_deliveries').update({ state, provider_status: status, locked_until: null, available_at: new Date(Date.now() + 300000).toISOString(), ...(state === 'sent' ? { sent_at: new Date().toISOString() } : {}) }).eq('id', row.delivery_id).eq('state', 'claimed');
      if (recorded.error) throw new AppPushError('No se pudo registrar el envío', 503);
    }
  }
  return { sent, failed };
}
