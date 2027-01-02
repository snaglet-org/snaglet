import type { FC } from 'react';
import { Button } from '@desktop/components';
import type { EmbeddingMaintenanceStatus } from '@desktop/utils/api/types/embeddings';
import { embeddingOperationLabel } from '@desktop/utils/embeddingOperations';
import { useCancelMaintenance } from '@desktop/utils/embeddingWorkState';
import { embeddingElapsedLabel } from './embeddingElapsedLabel';
import styles from './EmbeddingPopover.module.scss';

interface EmbeddingMaintenanceRowProps {
  maintenance: EmbeddingMaintenanceStatus;
  now: number;
}

export const EmbeddingMaintenanceRow: FC<EmbeddingMaintenanceRowProps> = ({ maintenance, now }) => {
  const { canceling, stopping, cancelError, cancel } = useCancelMaintenance(maintenance);
  return (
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
      <span>{embeddingElapsedLabel(maintenance.startedAt, now)} elapsed</span>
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
  );
};
