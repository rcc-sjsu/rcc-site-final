'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Messages for upload failures the route reports without its own `error` text. */
export function uploadErrorFor(status: number) {
  if (status === 413) return 'That image is larger than 5 MB. Choose a smaller one.';
  if (status === 415) return 'Use a PNG, JPEG, WebP, or AVIF image.';
  if (status === 502 || status === 503) return 'Image uploads aren’t available right now. Try again later.';
  return 'Could not upload the image. Try again.';
}

/**
 * Image upload state for officer forms (POST /api/officers/upload). An upload that never gets saved is
 * deleted again (best effort) when it is replaced, removed, or the form unmounts without `markSaved()`.
 * The server keeps any image a saved record still points at.
 */
type PendingUpload = { url: string; discardToken: string };

export function useImageUpload({
  kind,
  savedUrl,
  onChange,
  onBusyChange,
}: {
  kind: 'event' | 'opportunity' | 'ambassador';
  /** the image already stored on the record being edited; never deleted from here */
  savedUrl: string;
  onChange?: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [url, setUrl] = useState(savedUrl);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const pendingUploadRef = useRef<PendingUpload | null>(null);
  const mountedRef = useRef(true);

  const deleteUpload = useCallback(
    (target: PendingUpload) => {
      if (target.url === savedUrl) return;
      void fetch('/api/officers/upload', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(target),
        keepalive: true,
      }).catch(() => {});
    },
    [savedUrl]
  );

  const discardPendingUpload = useCallback(() => {
    const pending = pendingUploadRef.current;
    pendingUploadRef.current = null;
    if (pending) deleteUpload(pending);
  }, [deleteUpload]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // only an upload no save has claimed yet (markSaved clears it)
      discardPendingUpload();
    };
  }, [discardPendingUpload]);

  async function upload(file: File) {
    setError('');
    setStatus('Uploading image…');
    setUploading(true);
    onBusyChange?.(true);
    try {
      const payload = new FormData();
      payload.set('kind', kind);
      payload.set('file', file);
      const response = await fetch('/api/officers/upload', { method: 'POST', body: payload });
      const data = (await response.json().catch(() => ({}))) as Partial<PendingUpload> & { error?: string };
      const uploaded =
        response.ok && data.url && data.discardToken ? { url: data.url, discardToken: data.discardToken } : null;
      if (!mountedRef.current) {
        // the form closed while this was uploading: nobody can save it, so remove it again
        if (uploaded) deleteUpload(uploaded);
        return;
      }
      if (!uploaded) {
        setStatus('');
        setError(data.error ?? uploadErrorFor(response.status));
        return;
      }
      discardPendingUpload();
      pendingUploadRef.current = uploaded;
      setUrl(uploaded.url);
      setStatus('Image uploaded.');
      onChange?.();
    } catch {
      if (!mountedRef.current) return;
      setStatus('');
      setError('Could not upload the image. Try again.');
    } finally {
      if (mountedRef.current) {
        setUploading(false);
        onBusyChange?.(false);
      }
    }
  }

  function remove() {
    discardPendingUpload();
    setUrl('');
    setError('');
    setStatus('Image removed.');
    onChange?.();
  }

  /** call once the record that uses `url` has been saved; later uploads are tracked (and cleaned up) again */
  function markSaved() {
    pendingUploadRef.current = null;
  }

  return { url, uploading, error, status, upload, remove, markSaved };
}
