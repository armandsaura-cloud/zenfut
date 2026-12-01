import { handleSquads, type SquadsEnv } from '../_shared/squadsHandler';

/** Cloudflare Pages Function for /api/squads (the logic lives in ../_shared/squadsHandler.ts). */
export const onRequest = ({ request, env }: { request: Request; env: SquadsEnv }): Promise<Response> => handleSquads(request, env);
