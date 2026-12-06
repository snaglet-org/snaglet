import { useEffect, useMemo, type FC } from 'react';
import { Spinner } from '@desktop/components';
import { useEmbeddingWork, embeddingWorkState } from '@desktop/utils/embeddingWorkState';
import { onLibraryEvent } from '@desktop/utils/workspaceEvents';
import { useStatusBarSlot } from '../StatusBarContext';
import type { StatusBarSlot } from '../types';
import { EmbeddingPopover } from './EmbeddingPopover';
import styles from './EmbeddingSlot.module.scss';

const ACTIVE_POLL_MS = 2000;

export const EmbeddingSlot: FC = () => {
  const work = useEmbeddingWork();
  const active = Boolean(work.maintenance?.running) || work.items.length > 0;
  const pollMaintenance =
    Boolean(work.maintenance?.running) || work.items.some((item) => item.nodeType !== 'project');

  useEffect(() => {
    void embeddingWorkState.refreshMaintenance();
    return onLibraryEvent((event) => {
      if (event.type === 'file-indexing-status-changed') {
        const { projectId, runtime } = event;
        if (runtime.activeExclusiveOp === 'backfill' || runtime.op === 'embedding') {
          embeddingWorkState.startEmbed(
            projectId,
            'project',
            'project folder',
            runtime.activeExclusiveOp === 'backfill'
          );
        } else {
          embeddingWorkState.finishEmbed(projectId, 'project');
        }
      } else if (event.type === 'file-embedding-coverage-changed') {
        void embeddingWorkState.refreshMaintenance();
      }
    });
  }, []);

  // Project activity arrives through lifecycle events rather than maintenance polling.
  useEffect(() => {
    if (!pollMaintenance) return;
    let inflight = false;
    const tick = async () => {
      if (inflight) return;
      inflight = true;
      try {
        await embeddingWorkState.refreshMaintenance();
      } finally {
        inflight = false;
      }
    };
    const timer = window.setInterval(() => void tick(), ACTIVE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [pollMaintenance]);

  const slot = useMemo<StatusBarSlot>(
    () => ({
      id: 'embeddings',
      zone: 'left',
      order: 3,
      item: {
        type: 'toggle',
        label: active ? 'Embedding' : '0 embeddings',
        tone: active ? 'primary' : 'muted',
        title: active ? 'Embedding activity — click for details' : 'No embeddings in progress',
        icon: active ? (
          <Spinner variant="svg" size="xs" tone="accent" />
        ) : (
          <span className={styles.idle} />
        ),
        render: () => <EmbeddingPopover maintenance={work.maintenance} items={work.items} />,
      },
    }),
    [active, work]
  );
  useStatusBarSlot(slot);
  return null;
};
