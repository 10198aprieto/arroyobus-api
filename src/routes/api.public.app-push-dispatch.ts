import { createFileRoute } from '@tanstack/react-router';
export const Route = createFileRoute('/api/public/app-push-dispatch')({ server: { handlers: { POST: async ({ request }) => {
  const { authenticateCronRequest } = await import('@/integrations/supabase/cron-auth');
  const denied = await authenticateCronRequest(request); if (denied) return denied;
  try { const { dispatchAppPush } = await import('@/lib/app-push.server'); return Response.json(await dispatchAppPush()); }
  catch { return Response.json({ error: 'Envío de avisos no disponible' }, { status: 503 }); }
} } } });
