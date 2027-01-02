'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LayoutDashboard, LogOut, Settings } from 'lucide-react';
import { officerAuthClient } from '@/app/(workspace)/officers/AuthClient';
import { isOfficerEmail } from '@/lib/officers/email';
import OfficerAvatar from '@/components/OfficerAvatar';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export default function OfficerMenu() {
  const { data } = officerAuthClient.useSession();
  const [signingOut, setSigningOut] = useState(false);
  const user = data?.user;

  if (!user?.emailVerified || !isOfficerEmail(user.email)) return null;

  async function signOut() {
    setSigningOut(true);
    try {
      const { error } = await officerAuthClient.signOut();
      if (!error) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops cached workspace data after an auth change
        window.location.assign('/dashboard/sign-in');
        return;
      }
    } catch {}
    setSigningOut(false);
    toast.error('Unable to sign out. Try again.');
  }

  return (
    <div className="relative shrink-0">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              size="icon-lg"
              variant="ghost"
              className="shrink-0 rounded-full p-0 ring-1 ring-border/70 transition-shadow hover:ring-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none"
            />
          }
          aria-label="Officer account menu"
        >
          <OfficerAvatar email={user.email} name={user.name} image={user.image} />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-64 p-1.5" align="end" sideOffset={8}>
          <DropdownMenuGroup>
            <DropdownMenuLabel className="flex items-center gap-2.5 px-2 py-2 font-normal">
              <OfficerAvatar email={user.email} name={user.name} image={user.image} size="sm" />
              <span className="min-w-0 flex-1">
                {user.name && <span className="block truncate text-sm font-medium text-foreground">{user.name}</span>}
                <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link href="/dashboard" />} className="py-1.5 text-foreground">
              <LayoutDashboard /> Officer dashboard
            </DropdownMenuItem>
            <DropdownMenuItem render={<Link href="/dashboard?view=account" />} className="py-1.5 text-foreground">
              <Settings /> Account settings
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={signingOut} onClick={signOut} className="py-1.5" variant="destructive">
            <LogOut /> {signingOut ? 'Signing out…' : 'Sign out'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
