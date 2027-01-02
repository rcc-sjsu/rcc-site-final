'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/workspace/ConfirmDialog';
import type { DashboardListing } from '@/lib/officers/listings';
import ListingEditor from './ListingEditor';

/**
 * The listing editor in a large dialog over the list (the "peek" view). Closing with unsaved changes asks first;
 * the editor's expand button opens the same listing as its own page.
 */
export default function ListingDialog({
  kind,
  listing,
  session,
  uploadEnabled,
  onClose,
  onCreated,
}: {
  kind: DashboardListing['kind'];
  /** null while creating, or until the list has refreshed after the first save */
  listing: DashboardListing | null;
  /** changes for every opening; a new session starts a fresh editor */
  session: number | null;
  uploadEnabled: boolean;
  onClose: () => void;
  onCreated: (id: number) => void;
}) {
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const open = session !== null;
  const noun = kind === 'event' ? 'event' : 'opportunity';

  function requestClose() {
    if (dirty) setConfirming(true);
    else close();
  }

  function close() {
    setConfirming(false);
    setDirty(false);
    onClose();
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(value) => !value && requestClose()}>
        <DialogContent
          data-workspace=""
          showCloseButton={false}
          // start on the title, where editing usually begins (not on the breadcrumb)
          initialFocus={() => document.querySelector<HTMLElement>('[role="dialog"] [data-listing-title]') ?? true}
          className="flex h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-none flex-col gap-0 overflow-hidden rounded-[var(--ws-radius-lg)] bg-ws-surface p-0 text-ws-text shadow-ws-overlay ring-ws-border sm:h-[min(56rem,calc(100dvh-4rem))] sm:w-[calc(100%-4rem)] sm:max-w-5xl"
        >
          <DialogTitle className="sr-only">{listing?.title || `Edit ${noun}`}</DialogTitle>
          {open && (
            <ListingEditor
              key={session}
              variant="dialog"
              kind={kind}
              listing={listing}
              uploadEnabled={uploadEnabled}
              onDirtyChange={setDirty}
              onRequestClose={requestClose}
              onCreated={onCreated}
              onDeleted={close}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirming}
        title="Close without saving?"
        description={`Your changes to this ${noun} haven’t been saved.`}
        cancelLabel="Keep editing"
        confirmLabel="Discard changes"
        onCancel={() => setConfirming(false)}
        onConfirm={close}
      />
    </>
  );
}
