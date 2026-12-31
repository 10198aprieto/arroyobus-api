import { z } from 'zod';

export const appPushSchema = z.object({
  token: z.string().min(20).max(4096).regex(/^\S+$/),
  tokenType: z.enum(['fcm', 'apns']),
  platform: z.enum(['ios', 'android']),
  enabled: z.boolean(),
  lines: z.array(z.enum(['Azul', 'Roja', 'Verde', 'Buho'])).max(20),
}).strict().refine(value => value.tokenType !== 'apns' || value.platform === 'ios');
export type AppPushInput = z.infer<typeof appPushSchema>;
export const appPushCors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Firebase-AppCheck',
  'Cache-Control': 'no-store',
};
export function matchesAlert(lines: string[], routes: string[]) {
  return routes.length === 0 || routes.some(route => lines.includes(route));
}
export function pushMessage(token: string, alert: { header: string; description: string; alert_id: string }) {
  // FCM limits the whole payload to 4096 bytes. Bound text without splitting a Unicode character.
  const clip = (value: string, bytes: number) => {
    let result = '';
    for (const char of value) { if (new TextEncoder().encode(result + char).length > bytes) break; result += char; }
    return result;
  };
  return { message: { token, notification: { title: clip(alert.header, 300), body: clip(alert.description, 2400) }, data: { screen: 'avisos', alertId: alert.alert_id } } };
}
export function firebaseErrorCode(body: unknown): string | undefined {
  const parsed = z.object({ error: z.object({ details: z.array(z.object({ errorCode: z.string().optional() }).passthrough()).optional() }).passthrough() }).safeParse(body);
  return parsed.success ? parsed.data.error.details?.find(detail => detail.errorCode)?.errorCode : undefined;
}
export interface SubscriptionStore {
  save(input: AppPushInput, appId: string): Promise<void>;
  remove(input: AppPushInput): Promise<void>;
}
export async function subscriptionResponse(request: Request, verify: (request: Request) => Promise<string>, store: SubscriptionStore) {
  const reply = (body: object, status: number) => Response.json(body, { status, headers: appPushCors });
  if (!request.headers.get('content-type')?.toLowerCase().includes('application/json')) return reply({ error: 'Se requiere JSON' }, 400);
  // Bound the body even when Content-Length is absent or untrustworthy.
  let text = ''; const reader = request.body?.getReader();
  if (!reader) return reply({ error: 'JSON inválido' }, 400);
  let size = 0; const decoder = new TextDecoder();
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 16000) { await reader.cancel(); return reply({ error: 'Solicitud demasiado grande' }, 413); } text += decoder.decode(value, { stream: true }); }
  text += decoder.decode();
  let value: unknown; try { value = JSON.parse(text); } catch { return reply({ error: 'JSON inválido' }, 400); }
  const parsed = appPushSchema.safeParse(value);
  if (!parsed.success) return reply({ error: 'Preferencias inválidas' }, 400);
  let appId: string;
  try { appId = await verify(request); } catch (error) {
    return reply({ error: error instanceof AppPushError ? error.message : 'Verificación no disponible' }, error instanceof AppPushError ? error.status : 503);
  }
  // The linked FCM connector cannot call IID batchImport. Never silently save an APNs token as FCM.
  if (parsed.data.tokenType === 'apns') return reply({ error: 'La conversión Apple no está disponible; envía el token Firebase con tokenType fcm' }, 501);
  try {
    if (parsed.data.enabled) await store.save({ ...parsed.data, lines: [...new Set(parsed.data.lines)] }, appId);
    else await store.remove(parsed.data);
    return reply({ ok: true }, 200);
  } catch { return reply({ error: 'No se pudieron guardar las preferencias' }, 503); }
}
export class AppPushError extends Error { constructor(message: string, public status: number) { super(message); } }

export async function deliverAppPush(attempts: number, send: () => Promise<Response>, removeUnregistered: () => Promise<void>) {
  let status: number | null = null;
  try {
    const response = await send(); status = response.status;
    if (response.ok) return { state: 'sent' as const, status };
    let body: unknown; try { body = await response.json(); } catch { body = {}; }
    const code = firebaseErrorCode(body);
    if (code === 'UNREGISTERED') await removeUnregistered();
    return { state: ((status === 429 || status >= 500) && attempts < 3 ? 'pending' : 'failed') as 'pending' | 'failed', status, code };
  } catch { return { state: 'unknown' as const, status }; }
}
