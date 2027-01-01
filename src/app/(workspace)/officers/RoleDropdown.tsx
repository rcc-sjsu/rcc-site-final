'use client';

import { useRef } from 'react';
import { Check, ChevronDown, Eye, PencilLine, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { OfficerRole } from '@/lib/officers/email';
import { cn } from '@/lib/utils';

const roleMeta: Record<OfficerRole, { label: string; description: string; icon: typeof ShieldCheck }> = {
  editor: {
    label: 'Editor',
    description: 'Draft, edit, and publish listings',
    icon: PencilLine,
  },
  admin: {
    label: 'Admin',
    description: 'Manage listings and member access',
    icon: ShieldCheck,
  },
  visitor: {
    label: 'Visitor',
    description: 'Read-only access to the workspace',
    icon: Eye,
  },
};

const orderedRoles: OfficerRole[] = ['admin', 'editor', 'visitor'];

export default function RoleDropdown({
  id,
  value,
  onValueChange,
  disabled,
  compact = false,
  ariaLabel,
  invalid = false,
  describedBy,
}: {
  id?: string;
  value: OfficerRole;
  onValueChange: (role: OfficerRole) => void;
  disabled?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  invalid?: boolean;
  /** id(s) of help or error text for the trigger */
  describedBy?: string;
}) {
  const current = roleMeta[value];
  const CurrentIcon = current.icon;
  /** applied once the menu has closed and focus is back on the trigger, so a follow-up dialog opens cleanly */
  const chosenRole = useRef<OfficerRole | null>(null);

  return (
    <DropdownMenu
      onOpenChangeComplete={(open) => {
        if (open || !chosenRole.current) return;
        const next = chosenRole.current;
        chosenRole.current = null;
        onValueChange(next);
      }}
    >
      <DropdownMenuTrigger
        id={id}
        disabled={disabled}
        aria-label={ariaLabel ? `${ariaLabel}: ${current.label}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        render={
          <Button
            type="button"
            variant="ws-secondary"
            className={cn(
              'justify-between gap-2 font-medium shadow-none aria-invalid:border-ws-danger aria-invalid:ring-0',
              compact
                ? 'h-11 min-w-28 rounded-md px-2.5 text-sm sm:h-8 sm:text-xs'
                : 'h-11 w-full rounded-[var(--ws-radius)] border-ws-input-border px-3 text-base sm:h-9 sm:text-sm'
            )}
          />
        }
      >
        <span className="flex items-center gap-1.5">
          <CurrentIcon aria-hidden className={cn('text-ws-icon', compact ? 'size-3.5' : 'size-4')} />
          <span>{current.label}</span>
        </span>
        <ChevronDown aria-hidden className="size-3.5 text-ws-icon" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        data-workspace=""
        align={compact ? 'end' : 'start'}
        sideOffset={6}
        className={cn('p-1 shadow-ws-overlay ring-1 ring-ws-border', compact ? 'w-60' : 'w-64')}
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => {
            if (next === 'admin' || next === 'editor' || next === 'visitor') {
              chosenRole.current = next;
            }
          }}
        >
          {orderedRoles.map((roleKey) => {
            const meta = roleMeta[roleKey];
            const Icon = meta.icon;
            const selected = roleKey === value;
            return (
              <DropdownMenuRadioItem
                key={roleKey}
                value={roleKey}
                closeOnClick
                className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-[var(--ws-radius-sm)] py-2 pr-8 pl-2.5 focus:bg-ws-hover focus:text-ws-text [&>[data-slot=dropdown-menu-radio-item-indicator]]:hidden"
              >
                <Icon
                  aria-hidden
                  className={cn('mt-0.5 size-4 shrink-0', selected ? 'text-ws-accent' : 'text-ws-icon')}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-ws-text">{meta.label}</span>
                  <span className="mt-0.5 block text-xs leading-4 text-ws-muted">{meta.description}</span>
                </span>
                {selected && <Check aria-hidden className="absolute top-2.5 right-2.5 size-3.5 text-ws-accent" />}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
