import { createFileRoute } from '@tanstack/react-router';
import { appPushCors, subscriptionResponse } from '@/lib/app-push';
export const Route = createFileRoute('/api/public/app-push')({ server: { handlers: {
  OPTIONS: () => new Response(null, { status: 204, headers: appPushCors }),
  GET: () => Response.json({ error: 'Método no permitido' }, { status: 405, headers: { ...appPushCors, Allow: 'POST, OPTIONS' } }),
  POST: async ({ request }) => {
    const { verifyAppCheck, subscriptionStore } = await import('@/lib/app-push.server');
    return subscriptionResponse(request, verifyAppCheck, subscriptionStore());
  },
} } });
