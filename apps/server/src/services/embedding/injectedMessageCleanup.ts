import { getDb } from '@snaglet/db/db';
import { EMBEDDABLE_MESSAGE_SQL } from './messageEligibility';

/**
 * Idempotent startup cleanup: only derived vectors joined to ineligible
 * messages (injected rows, and anything in a subagent helper thread).
 */
export async function removeAllIneligibleMessageEmbeddings(): Promise<number> {
  const result = await getDb().query(`
    DELETE FROM public.embeddings e USING public.messages m
    WHERE e.node_id = m.id AND NOT (${EMBEDDABLE_MESSAGE_SQL})
  `);
  return result.rowCount ?? 0;
}
