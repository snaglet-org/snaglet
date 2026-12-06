import { useEffect, useState, type FC } from 'react';
import { Button } from '@desktop/components';
import type { EmbeddingMaintenanceStatus } from '@desktop/utils/api/types';
import { embeddingOperationLabel } from '@desktop/utils/embeddingOperations';
import {
  embeddingWorkState,
  useCancelMaintenance,
  type EmbedWorkItem,
} from '@desktop/utils/embeddingWorkState';
import styles from './EmbeddingPopover.module.scss';

function elapsedLabel(startedAt: string | null, now = Date.now()): string {
  if (!startedAt) return '0s';
  const elapsedSeconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  if (!Number.isFinite(elapsedSeconds)) return '0s';
  if (elapsedSeconds < 60) return `${elapsedSeconds}s`;
  const minutes = Math.floor(elapsedSeconds / 60);
  return `${minutes}m ${String(elapsedSeconds % 60).padStart(2, '0')}s`;
}

export const EmbeddingPopover: FC<{
  maintenance: EmbeddingMaintenanceStatus | null;
  items: EmbedWorkItem[];
}> = ({ maintenance, items }) => {
  const [now, setNow] = useState(() => Date.now());
  const { canceling, stopping, cancelError, cancel } = useCancelMaintenance(maintenance);
  const active = maintenance?.running || items.length > 0;

  useEffect(() => {
    void embeddingWorkState.refreshMaintenance();
  }, []);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  if (!active) return <div className={styles.empty}>No embeddings in progress.</div>;
  return (
    <div className={styles.surface}>
      <div className={styles.heading}>Embedding activity</div>
      {maintenance?.running && (
        <div className={styles.row}>
          <div className={styles.rowHeader}>
            <strong>{embeddingOperationLabel(maintenance.operation)}</strong>
            <Button
              variant="neutral"
              size="xs"
              loading={canceling}
              loadingText="Canceling…"
              disabled={canceling || stopping}
              onClick={() => void cancel()}
            >
              {stopping ? 'Canceling…' : 'Cancel'}
            </Button>
          </div>
          <span>
            {maintenance.processed}/{maintenance.total || '—'} processed
          </span>
          <span>{elapsedLabel(maintenance.startedAt, now)} elapsed</span>
          {maintenance.currentNodeId && (
            <span>
              Embedding {maintenance.currentNodeType ?? 'node'} {maintenance.currentNodeId}
            </span>
          )}
          {stopping && <span>Stopping after current item…</span>}
          {maintenance.failed > 0 && (
            <span className={styles.error}>
              {maintenance.failed} error{maintenance.failed === 1 ? '' : 's'}
            </span>
          )}
          {cancelError && (
            <span className={styles.alertError} role="alert">
              {cancelError}
            </span>
          )}
        </div>
      )}
      {items.map((item) => (
        <div className={styles.row} key={`${item.nodeType}:${item.nodeId}`}>
          <div className={styles.rowHeader}>
            <strong>Embedding {item.nodeTitle}</strong>
            {item.nodeType === 'project' && item.canCancel && (
              <Button
                variant="neutral"
                size="xs"
                loading={item.canceling}
                loadingText="Canceling…"
                disabled={item.canceling || item.cancelRequested}
                onClick={() => void embeddingWorkState.cancelProjectEmbed(item.nodeId)}
              >
                {item.cancelRequested ? 'Canceling…' : 'Cancel'}
              </Button>
            )}
          </div>
          <span>
            {item.nodeType} · {elapsedLabel(item.startedAt, now)} elapsed
          </span>
          {item.cancelRequested && <span>Stopping embedding work…</span>}
          {item.cancelError && (
            <span className={styles.alertError} role="alert">
              {item.cancelError}
            </span>
          )}
        </div>
      ))}
    </div>
  );
};
