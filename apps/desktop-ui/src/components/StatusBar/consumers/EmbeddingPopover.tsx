import { useEffect, useState, type FC } from 'react';
import type { EmbeddingMaintenanceStatus } from '@desktop/utils/api/types/embeddings';
import { embeddingWorkState, type EmbedWorkItem } from '@desktop/utils/embeddingWorkState';
import { EmbeddingMaintenanceRow } from './EmbeddingMaintenanceRow';
import { EmbeddingWorkRow } from './EmbeddingWorkRow';
import styles from './EmbeddingPopover.module.scss';

interface EmbeddingPopoverProps {
  maintenance: EmbeddingMaintenanceStatus | null;
  items: EmbedWorkItem[];
  onNavigate?: () => void;
}

export const EmbeddingPopover: FC<EmbeddingPopoverProps> = ({ maintenance, items, onNavigate }) => {
  const [now, setNow] = useState(() => Date.now());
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
      {maintenance?.running && <EmbeddingMaintenanceRow maintenance={maintenance} now={now} />}
      {items.map((item) => (
        <EmbeddingWorkRow
          key={`${item.nodeType}:${item.nodeId}`}
          item={item}
          now={now}
          onNavigate={onNavigate}
        />
      ))}
    </div>
  );
};
