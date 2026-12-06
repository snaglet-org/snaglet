import { useCallback, useEffect, useRef, useState } from 'react';
import { MarkdownRenderer } from '@desktop/features/rich-markdown/renderer';
import { getRelativeFile, relativeFileUrl, type FileContent } from '@desktop/utils/api/files';
import { NODE_HREF_SOURCE } from '@desktop/features/rich-markdown/renderer/nodeRef';
import { getErrorMessage } from '@snaglet/shared/utils';
import { FileContentBody } from './FileContentBody';
import { svgBlobToDataUrl } from './rawFileSource';

const workspaceHref = new RegExp(`^${NODE_HREF_SOURCE}$`, 'i');

export function isRelativeFileUrl(href: string): boolean {
  return !!href && !workspaceHref.test(href) && !/^(?:#|[\\/]|[a-z][a-z\d+.-]*:)/i.test(href);
}

function FileImage({
  source,
  href,
  root,
  alt,
}: {
  source: string;
  href: string;
  root?: string;
  alt: string;
}) {
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let blobUrl: string | undefined;
    let canceled = false;
    const controller = new AbortController();
    setUrl(undefined);
    setFailed(false);
    void (async () => {
      try {
        const response = await fetch(relativeFileUrl(source, href, root, true), {
          signal: controller.signal,
        });
        const contentType = response.headers.get('Content-Type') ?? '';
        if (!response.ok || !contentType.startsWith('image/')) throw new Error('Missing image');
        const blob = await response.blob();
        if (canceled) return;
        if (/^image\/svg\+xml\b/i.test(contentType) || /^image\/svg\+xml\b/i.test(blob.type)) {
          const dataUrl = await svgBlobToDataUrl(blob);
          if (!canceled) setUrl(dataUrl);
          return;
        }
        blobUrl = URL.createObjectURL(blob);
        setUrl(blobUrl);
      } catch {
        if (!canceled) setFailed(true);
      }
    })();
    return () => {
      canceled = true;
      controller.abort();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [source, href, root]);
  if (failed)
    return <span role="status">Image unavailable: {alt || href} (missing or outside project)</span>;
  return url ? (
    <img src={url} alt={alt} onError={() => setFailed(true)} />
  ) : (
    <span role="status">Loading image: {alt || href}…</span>
  );
}

/** Local navigation stays inside this preview, without opening filesystem URLs. */
export function FileMarkdownPreview({ data, source }: { data: FileContent; source?: string }) {
  const [linked, setLinked] = useState<FileContent>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const host = useRef<HTMLDivElement>(null);
  useEffect(
    () => () => {
      request.current++;
    },
    []
  );
  const fragment = useRef('');
  const scrollAnchor = useCallback((href: string) => {
    let slug: string;
    try {
      slug = decodeURIComponent(href.slice(1));
    } catch {
      return; // Ignore malformed fragments.
    }
    const headings = host.current?.querySelectorAll('h1,h2,h3,h4,h5,h6');
    Array.from(headings ?? [])
      .find(
        (heading) =>
          heading.textContent
            ?.toLowerCase()
            .replace(/[^\p{L}\p{N}_\-\s]/gu, '')
            .replace(/\s/g, '-') === slug
      )
      ?.scrollIntoView({ block: 'start' });
  }, []);
  useEffect(() => {
    if (linked && fragment.current) scrollAnchor(fragment.current);
  }, [linked, scrollAnchor]);
  const navigate = async (href: string) => {
    if (!source) return;
    const current = ++request.current;
    setLoading(true);
    setError('');
    try {
      const result = await getRelativeFile(source, href, data.projectRoot);
      if (current === request.current) {
        fragment.current = href.includes('#') ? href.slice(href.indexOf('#')) : '';
        setLinked(result);
      }
    } catch (err) {
      if (current === request.current) setError(getErrorMessage(err));
    } finally {
      if (current === request.current) setLoading(false);
    }
  };
  if (linked)
    return (
      <div ref={host}>
        <button
          type="button"
          onClick={() => {
            request.current++;
            setLinked(undefined);
          }}
        >
          Back to {data.relativePath}
        </button>
        <div>{linked.relativePath}</div>
        <FileContentBody
          data={linked}
          fileName={linked.relativePath}
          rawSource={{ kind: 'path', path: linked.id }}
        />
      </div>
    );
  return (
    <div ref={host} data-file-markdown>
      {loading && <div role="status">Loading linked file…</div>}
      {error && <div role="alert">Could not open linked file: {error}</div>}
      <MarkdownRenderer
        content={data.content ?? ''}
        renderFileLink={(href, children) =>
          !source ? null : href.startsWith('#') || isRelativeFileUrl(href) ? (
            <a
              href={href}
              onClick={(event) => {
                event.preventDefault();
                if (href.startsWith('#')) scrollAnchor(href);
                else void navigate(href);
              }}
            >
              {children}
            </a>
          ) : /^https?:\/\//i.test(href) ? (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ) : null
        }
        renderFileImage={(href, alt) =>
          source && isRelativeFileUrl(href) ? (
            <FileImage source={source} href={href} root={data.projectRoot} alt={alt} />
          ) : null
        }
      />
    </div>
  );
}
