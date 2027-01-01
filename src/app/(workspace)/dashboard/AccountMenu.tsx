'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronsUpDown, LogOut, Settings } from 'lucide-react';
import OfficerAvatar from '@/components/OfficerAvatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { OfficerRole } from '@/lib/officers/email';
import { cn } from '@/lib/utils';
import { officerAuthClient } from '../officers/AuthClient';

/** Avatar menu (sidebar footer and mobile top bar): account settings and sign out. */
export default function AccountMenu({
  email,
  name,
  image,
  role,
  compact = false,
  active = false,
}: {
  email: string;
  name?: string | null;
  image?: string | null;
  role: OfficerRole;
  /** avatar-only trigger for the mobile top bar */
  compact?: boolean;
  active?: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<'idle' | 'pending' | 'error'>('idle');
  const displayName = name?.trim() || email;

  async function signOut() {
    setStatus('pending');
    try {
      const { error } = await officerAuthClient.signOut();
      if (error) setStatus('error');
      else {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops cached workspace data after an auth change
        window.location.assign('/dashboard/sign-in');
      }
    } catch {
      setStatus('error');
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Account menu for ${displayName}`}
          className={cn(
            'flex items-center rounded-[var(--ws-radius)] text-left outline-none transition-colors duration-100 hover:bg-ws-hover aria-expanded:bg-ws-hover motion-reduce:transition-none',
            compact ? 'size-11 justify-center rounded-full' : 'min-h-11 w-full gap-2.5 px-2 py-1.5 md:min-h-10',
            active && !compact && 'bg-ws-selected'
          )}
        >
          <OfficerAvatar email={email} name={name} image={image} size="sm" />
          {!compact && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-ws-text">{displayName}</span>
                <span className="block truncate text-xs text-ws-muted capitalize">{role}</span>
              </span>
              <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 text-ws-icon" />
            </>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          data-workspace=""
          side={compact ? 'bottom' : 'top'}
          align={compact ? 'end' : 'start'}
          className="w-56 p-1 shadow-ws-overlay"
        >
          <DropdownMenuLabel className="px-2 py-1.5 text-xs font-normal text-ws-muted">
            <span className="block truncate font-medium text-ws-text">{displayName}</span>
            <span className="block truncate">{email}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="min-h-11 text-[13px] sm:min-h-8"
            onClick={() => router.push('/dashboard?view=account')}
          >
            <Settings aria-hidden />
            Account settings
          </DropdownMenuItem>
          <DropdownMenuItem
            className="min-h-11 text-[13px] sm:min-h-8"
            disabled={status === 'pending'}
            onClick={signOut}
          >
            <LogOut aria-hidden />
            {status === 'pending' ? 'Signing out…' : 'Sign out'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {status === 'error' && (
        <p role="alert" className="px-2 pt-1 text-xs text-ws-danger">
          Couldn’t sign out. Try again.
        </p>
      )}
    </>
  );
}
