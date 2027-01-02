'use client';

import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** A yes/no question before a destructive step (delete, discard). Focus starts on the safe choice. */
export function ConfirmDialog({
  open,
  title,
  description,
  cancelLabel,
  confirmLabel,
  pending = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  cancelLabel: string;
  confirmLabel: string;
  pending?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value && !pending) onCancel();
      }}
    >
      <DialogContent
        data-workspace=""
        showCloseButton={false}
        className="gap-0 overflow-hidden rounded-[var(--ws-radius-lg)] p-0 shadow-ws-overlay ring-ws-border sm:max-w-md"
      >
        <DialogHeader className="gap-1.5 px-5 pt-5 pb-4">
          <DialogTitle className="text-base font-semibold text-ws-text">{title}</DialogTitle>
          <DialogDescription className="text-[13px] leading-5 text-ws-muted">{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="mx-0 mb-0 flex-row justify-end gap-2 rounded-none border-ws-border bg-ws-subtle px-5 py-3">
          <Button type="button" variant="ws-ghost" size="ws" disabled={pending} onClick={onCancel} autoFocus>
            {cancelLabel}
          </Button>
          <Button type="button" variant="ws-danger" size="ws" disabled={pending} onClick={onConfirm}>
            {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
