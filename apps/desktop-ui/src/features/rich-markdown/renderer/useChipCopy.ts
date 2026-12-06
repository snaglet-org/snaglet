import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Shared "copy chip reference" hook used by every chip surface (read-only
 * `Chip`, editable `ChipNodeView`, expanded `TransclusionBlock`). Calls
 * `navigator.clipboard.writeText(value)`, flips `copied=true` for
 * `resetMs` so callers can swap the icon to a checkmark, then resets.
 */
export function useChipCopy(resetMs = 1500): {
  copied: boolean;
  copy: (value: string | Promise<string>) => Promise<void>;
} {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  const copy = useCallback(
    async (value: string | Promise<string>) => {
      try {
        // WebKit requires the write to start during the user gesture, before
        // the native grant lookup resolves. Supply its plain text lazily.
        if (
          typeof value !== 'string' &&
          typeof ClipboardItem !== 'undefined' &&
          navigator.clipboard?.write
        ) {
          const text = value.then((path) => new Blob([path], { type: 'text/plain' }));
          await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]);
        } else {
          const text = typeof value === 'string' ? value : await value;
          await navigator.clipboard.writeText(text);
        }
        setCopied(true);
        if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
        timeoutRef.current = window.setTimeout(() => setCopied(false), resetMs);
      } catch {
        // Clipboard write can fail when the document isn't focused or
        // permission is denied; swallow silently rather than throw — the
        // user gets no visual feedback, which is the right signal.
      }
    },
    [resetMs]
  );

  return { copied, copy };
}
