import { query } from '../../../lib/db.js';

/*
 * Health check do container (Dockerfile e deploy/deploy.sh): 200 quando o app
 * responde e alcança o banco, 503 quando não. Não expõe detalhes do erro.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await query('select 1');
    return Response.json({ status: 'ok' });
  } catch (error) {
    console.error('Health check: banco inacessível', error.code ?? error.message);
    return Response.json({ status: 'error' }, { status: 503 });
  }
}
