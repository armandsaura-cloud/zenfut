import { handleSync, type SyncEnv } from '../_shared/syncHandler';

/** Cloudflare Pages Function for /api/sync (the logic lives in ../_shared/syncHandler.ts). */
export const onRequest = ({ request, env }: { request: Request; env: SyncEnv }): Promise<Response> => handleSync(request, env);
