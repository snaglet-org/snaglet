import { jest } from '@jest/globals';
import { getDbClient } from '@snaglet/db';
import type { DbClient } from '@snaglet/db/adapters';

/** Hold the first real transaction just before commit until PostgreSQL reports the second waiting on it. */
export async function overlapProjectWrites(
  first: () => Promise<unknown>,
  second: () => Promise<unknown>
) {
  const db = await getDbClient();
  const transact = db.transaction.bind(db);
  let pending: Promise<unknown> | undefined;
  const barrier = jest.spyOn(db, 'transaction').mockImplementationOnce((write) =>
    transact(async (tx) => {
      const result = await write(tx);
      pending = second();
      await Promise.race([
        waitForBlockedWriter(tx),
        pending.then(() => {
          throw new Error('Second write committed before the first');
        }),
      ]);
      return result;
    })
  );
  try {
    await first();
    if (!pending) throw new Error('First write did not open a transaction');
  } finally {
    barrier.mockRestore();
    await pending;
  }
}

async function waitForBlockedWriter(tx: DbClient) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const { rows } = await tx.query(
      `SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`
    );
    if (rows.length) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Expected a second connection waiting for the project lock');
}
