import { expect, test, afterEach } from 'bun:test';
import { appPushSchema, matchesAlert, pushMessage, subscriptionResponse, firebaseErrorCode, deliverAppPush, AppPushError, type SubscriptionStore } from '../src/lib/app-push';
import { verifyAppCheck, FIREBASE_ALLOWED_APP_IDS, FIREBASE_PROJECT_NUMBER, tokenHash } from '../src/lib/app-push.server';
const valid = { token: 'x'.repeat(30), tokenType: 'fcm', platform: 'android', enabled: true, lines: ['Azul'] };
const request = (value: unknown, headers = {}) => new Request('https://example.org/api/public/app-push', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(value) });
const store = (): SubscriptionStore => ({ async save() {}, async remove() {} });
test('tokens must be 20–4096 characters and have no spaces', () => {
  for (const length of [20, 4096]) expect(appPushSchema.safeParse({ ...valid, token: 'x'.repeat(length) }).success).toBe(true);
  for (const token of ['x'.repeat(19), 'x'.repeat(4097), ' '.repeat(30)]) expect(appPushSchema.safeParse({ ...valid, token }).success).toBe(false);
});
test('reject unknown fields, token types, platforms and missing/nonboolean enabled', () => {
  for (const input of [{ ...valid, extra: true }, { ...valid, tokenType: 'expo' }, { ...valid, platform: 'web' }, { ...valid, enabled: 'true' }, { ...valid, enabled: undefined }, { ...valid, tokenType: 'apns' }]) expect(appPushSchema.safeParse(input).success).toBe(false);
});
test('accept at most 20 actual GTFS route identifiers, including an empty list', () => {
  expect(appPushSchema.safeParse({ ...valid, lines: [] }).success).toBe(true);
  expect(appPushSchema.safeParse({ ...valid, lines: Array(20).fill('Azul') }).success).toBe(true);
  for (const lines of [Array(21).fill('Azul'), ['Búho'], ['other'], [5]]) expect(appPushSchema.safeParse({ ...valid, lines }).success).toBe(false);
});
test('line alerts reach only matching subscribers; general alerts reach all including empty preferences', () => {
  expect(matchesAlert(['Azul'], ['Azul', 'Roja'])).toBe(true);
  expect(matchesAlert(['Verde'], ['Azul'])).toBe(false);
  expect(matchesAlert([], ['Azul'])).toBe(false);
  expect(matchesAlert([], [])).toBe(true);
});
test('saving replaces previous lines and deduplicates them, disabling removes the same token', async () => {
  const saved = new Map<string, string[]>(); const service: SubscriptionStore = { async save(input) { saved.set(input.token, input.lines); }, async remove(input) { saved.delete(input.token); } };
  expect((await subscriptionResponse(request(valid), async () => 'app', service)).status).toBe(200);
  await subscriptionResponse(request({ ...valid, lines: ['Roja', 'Roja'] }), async () => 'app', service);
  expect(saved.get(valid.token)).toEqual(['Roja']);
  expect((await subscriptionResponse(request({ ...valid, enabled: false }), async () => 'app', service)).status).toBe(200);
  expect(saved.size).toBe(0);
});
test('no 200 or private data on save/delete failure or failed verification', async () => {
  const broken: SubscriptionStore = { async save() { throw Error('private token'); }, async remove() { throw Error('private token'); } };
  for (const enabled of [true, false]) {
    const response = await subscriptionResponse(request({ ...valid, enabled }), async () => 'app', broken);
    expect(response.status).toBe(503); expect(await response.text()).not.toContain(valid.token);
  }
  const response = await subscriptionResponse(request(valid), async () => { throw new AppPushError('App Check requerido', 401); }, store());
  expect(response.status).toBe(401);
});
test('invalid JSON/unknown data returns 400; oversized bodies rejected', async () => {
  expect((await subscriptionResponse(request({ ...valid, lines: ['bad'] }), async () => 'app', store())).status).toBe(400);
  const malformed = new Request('https://example.org', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  expect((await subscriptionResponse(malformed, async () => 'app', store())).status).toBe(400);
  expect((await subscriptionResponse(request({ ...valid, token: 'x'.repeat(17000) }), async () => 'app', store())).status).toBe(413);
});
test('APNs never falsely succeeds, while iOS FCM is supported', async () => {
  expect((await subscriptionResponse(request({ ...valid, platform: 'ios', tokenType: 'apns' }), async () => 'app', store())).status).toBe(501);
  expect((await subscriptionResponse(request({ ...valid, platform: 'ios' }), async () => 'app', store())).status).toBe(200);
});
test('notifications carry title, description, screen and stable alert ID within payload size', () => {
  const payload = pushMessage(valid.token, { header: 'Aviso Azul', description: 'Parada suspendida', alert_id: 'id' });
  expect(payload.message.notification).toEqual({ title: 'Aviso Azul', body: 'Parada suspendida' });
  expect(payload.message.data).toEqual({ screen: 'avisos', alertId: 'id' });
  expect(new TextEncoder().encode(JSON.stringify(pushMessage(valid.token, { header: '🚌'.repeat(1000), description: '🚌'.repeat(10000), alert_id: 'id' }))).length).toBeLessThan(4096);
});
test('unregistered Firebase token is distinct from other invalid argument failures', () => {
  expect(firebaseErrorCode({ error: { details: [{ errorCode: 'UNREGISTERED' }] } })).toBe('UNREGISTERED');
  expect(firebaseErrorCode({ error: { details: [{ errorCode: 'INVALID_ARGUMENT' }] } })).not.toBe('UNREGISTERED');
});
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const base64 = (value: Uint8Array) => Buffer.from(value).toString('base64url');
test('App Check validates real RSA signature, project, expiry and allowed app', async () => {
  const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  globalThis.fetch = (async () => Response.json({ keys: [{ ...jwk, kid: 'test' }] })) as typeof fetch;
  async function signed(overrides = {}, headerOverrides = {}) {
    const header = base64(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test', ...headerOverrides })));
    const payload = base64(new TextEncoder().encode(JSON.stringify({ iss: `https://firebaseappcheck.googleapis.com/${FIREBASE_PROJECT_NUMBER}`, aud: [`projects/${FIREBASE_PROJECT_NUMBER}`], exp: Date.now() / 1000 + 100, iat: Date.now() / 1000 - 10, sub: FIREBASE_ALLOWED_APP_IDS[0], ...overrides })));
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(`${header}.${payload}`));
    return request(valid, { 'X-Firebase-AppCheck': `${header}.${payload}.${base64(new Uint8Array(signature))}` });
  }
  expect(await verifyAppCheck(await signed())).toBe(FIREBASE_ALLOWED_APP_IDS[0]!);
  for (const overrides of [{ iss: 'wrong' }, { aud: ['projects/wrong'] }, { sub: 'other-app' }, { exp: 1 }]) await expect(verifyAppCheck(await signed(overrides))).rejects.toThrow('App Check inválido');
  await expect(verifyAppCheck(await signed({}, { alg: 'none' }))).rejects.toThrow();
  await expect(verifyAppCheck(request(valid))).rejects.toThrow('App Check requerido');
  const tampered = await signed(); tampered.headers.set('X-Firebase-AppCheck', tampered.headers.get('X-Firebase-AppCheck')!.slice(0, -12) + 'aaaaaaaaaaaa');
  await expect(verifyAppCheck(tampered)).rejects.toThrow('App Check inválido');
});
test('same device token always has a stable hash, different tokens do not collide', async () => {
  expect(await tokenHash(valid.token)).toBe(await tokenHash(valid.token));
  expect(await tokenHash(valid.token)).not.toBe(await tokenHash(valid.token + 'y'));
});

test('delete only Firebase-unregistered tokens; other invalid arguments retain subscription', async () => {
  let removed = 0;
  const remove = async () => { removed++; };
  const rejected = (errorCode: string) => async () => Response.json({ error: { details: [{ errorCode }] } }, { status: 400 });
  expect((await deliverAppPush(1, rejected('UNREGISTERED'), remove)).state).toBe('failed');
  expect(removed).toBe(1);
  await deliverAppPush(1, rejected('INVALID_ARGUMENT'), remove);
  expect(removed).toBe(1);
});
test('never automatically resend accepted or ambiguous deliveries, retry explicit 429/5xx at most 3 attempts', async () => {
  expect((await deliverAppPush(1, async () => Response.json({ name: 'sent' }), async () => {})).state).toBe('sent');
  expect((await deliverAppPush(1, async () => { throw Error('network'); }, async () => {})).state).toBe('unknown');
  for (const status of [429, 503]) {
    expect((await deliverAppPush(1, async () => new Response('', { status }), async () => {})).state).toBe('pending');
    expect((await deliverAppPush(3, async () => new Response('', { status }), async () => {})).state).toBe('failed');
  }
  expect((await deliverAppPush(1, async () => new Response('', { status: 403 }), async () => {})).state).toBe('failed');
});

test('route OPTIONS permits cross-origin POST and App Check header without exposing data', async () => {
  const { Route } = await import('../src/routes/api.public.app-push');
  const response = (Route.options as any).server.handlers.OPTIONS();
  expect(response.status).toBe(204);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  expect(response.headers.get('Access-Control-Allow-Methods')).toContain('POST');
  expect(response.headers.get('Access-Control-Allow-Headers')).toContain('X-Firebase-AppCheck');
});
