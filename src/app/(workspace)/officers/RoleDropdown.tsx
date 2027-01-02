'use client';

import { useRef } from 'react';
import { Check, ChevronDown } from 'lucide-react';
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

const roleMeta: Record<OfficerRole, { label: string; description: string }> = {
  admin: { label: 'Admin', description: 'Listings and members' },
  editor: { label: 'Editor', description: 'Create and publish listings' },
};

const orderedRoles: OfficerRole[] = ['admin', 'editor'];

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
            variant={compact ? 'ws-ghost' : 'ws-secondary'}
            size={compact ? 'ws-sm' : 'ws'}
            className={cn(
              'gap-1 font-normal text-ws-text shadow-none aria-invalid:border-ws-danger aria-invalid:ring-0',
              compact
                ? // plain text in a table cell: the label lines up with the column heading, the chevron says it opens
                  '-ml-2 justify-start rounded-[var(--ws-radius-sm)] px-2 text-[13px] sm:text-[13px]'
                : 'h-11 w-full justify-between rounded-[var(--ws-radius)] border-ws-input-border px-3 text-base sm:h-9 sm:text-sm'
            )}
          />
        }
      >
        {current.label}
        <ChevronDown aria-hidden className="size-3.5 text-ws-icon" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        data-workspace=""
        align="start"
        sideOffset={4}
        className="w-64 p-1 shadow-ws-overlay ring-1 ring-ws-border"
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => {
            if (next === 'admin' || next === 'editor') chosenRole.current = next;
          }}
        >
          {orderedRoles.map((roleKey) => {
            const meta = roleMeta[roleKey];
            return (
              <DropdownMenuRadioItem
                key={roleKey}
                value={roleKey}
                closeOnClick
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--ws-radius-sm)] py-1.5 pr-2 pl-2 focus:bg-ws-hover focus:text-ws-text sm:min-h-8 [&>[data-slot=dropdown-menu-radio-item-indicator]]:hidden"
              >
                <span className="min-w-0 flex-1 truncate text-[13px] text-ws-text">
                  {meta.label}
                  <span className="ml-2 text-xs text-ws-muted">{meta.description}</span>
                </span>
                {roleKey === value && <Check aria-hidden className="size-3.5 shrink-0 text-ws-text" />}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
