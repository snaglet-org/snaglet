import { CopyToClipboardButton } from '@desktop/components/CopyToClipboardButton';
import { showToast } from '@desktop/utils/toast';
import styles from './MarkdownRenderer.module.scss';

export function CodeCopyButton({ source }: { source: string }) {
  return (
    <CopyToClipboardButton
      className={styles.copyCode}
      value={source}
      aria-label="Copy code"
      idleTitle="Copy code"
      stopPropagation
      onDoubleClick={(event) => event.stopPropagation()}
      onCopyError={() => showToast("Couldn't copy code")}
    />
  );
}
