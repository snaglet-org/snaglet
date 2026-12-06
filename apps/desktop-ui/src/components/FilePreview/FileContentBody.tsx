import { type FC } from 'react';
import type { FileContent } from '@desktop/utils/api';
import { previewMediaType } from '@snaglet/shared/utils';
import { MediaPreview } from './MediaPreview';
import { FileMarkdownPreview } from './FileMarkdownPreview';
import { PdfViewer } from './PdfViewer';
import type { RawFileSource } from './rawFileSource';
import styles from './FilePreview.module.scss';

/** Extensions rendered through the markdown renderer rather than as raw code. */
const MARKDOWN_EXT = new Set(['md', 'markdown', 'mdx']);
function unpreviewableMessage(data: FileContent): string {
  switch (data.reason) {
    case 'binary':
      return 'This file is not text and cannot be previewed.';
    case 'too_large':
      return 'This file is too large to preview.';
    case 'missing':
      return 'This file could not be found on disk.';
    default:
      return 'This file cannot be previewed.';
  }
}

export const FileContentBody: FC<{
  data: FileContent;
  fileName: string;
  rawSource?: RawFileSource;
}> = ({ data, fileName, rawSource }) => {
  const name = fileName.split(/[\\/]/).pop() || fileName;
  const ext = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '';
  if (data.reason === 'missing')
    return <div className={styles.notice}>{unpreviewableMessage(data)}</div>;
  if (ext === 'pdf' && rawSource) {
    return <PdfViewer source={rawSource} />;
  }
  const isSvg = ext === 'svg';
  const mime = previewMediaType(ext);
  if ((mime || isSvg) && rawSource) {
    const kind =
      isSvg || mime?.startsWith('image/')
        ? 'image'
        : mime?.startsWith('video/')
          ? 'video'
          : 'audio';
    return <MediaPreview kind={kind} source={rawSource} fileName={name} />;
  }
  if (!data.previewable || data.content == null) {
    return <div className={styles.notice}>{unpreviewableMessage(data)}</div>;
  }
  if (MARKDOWN_EXT.has(ext)) {
    return (
      <FileMarkdownPreview
        key={data.id}
        data={data}
        source={
          rawSource?.kind === 'selected'
            ? undefined
            : rawSource?.kind === 'path'
              ? rawSource.path
              : data.id
        }
      />
    );
  }
  return <pre className={styles.code}>{data.content}</pre>;
};
