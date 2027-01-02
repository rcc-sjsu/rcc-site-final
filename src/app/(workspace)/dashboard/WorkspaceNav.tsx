'use client';

import { siteHref } from '@/lib/officers/dashboard-url';
import Image from 'next/image';
import Link from 'next/link';
import { House } from 'lucide-react';
import type { OfficerRole } from '@/lib/officers/email';
import { cn } from '@/lib/utils';
import AccountMenu from './AccountMenu';
import { viewHref, workspaceNavigation } from './navigation';
import { useWorkspaceView } from './useWorkspaceView';

const itemClass =
  'flex h-11 items-center gap-2.5 rounded-[var(--ws-radius)] px-2.5 text-sm font-medium text-ws-muted transition-colors duration-100 hover:bg-ws-hover hover:text-ws-text motion-reduce:transition-none md:h-8 md:text-[13px] [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ws-icon';
const activeClass = 'bg-ws-selected text-ws-text hover:bg-ws-selected [&_svg]:text-ws-accent';

/**
 * Sidebar contents, shared by the desktop sidebar and the mobile drawer. A client component so the active item
 * follows the URL without re-rendering the layout.
 */
export default function WorkspaceNav({
  role,
  email,
  name,
  image,
}: {
  role: OfficerRole;
  email: string;
  name?: string | null;
  image?: string | null;
}) {
  const view = useWorkspaceView();
  const items = workspaceNavigation.filter((item) => !item.adminOnly || role === 'admin');
  const groups = [
    { key: 'content', label: 'Content', items: items.filter((item) => item.group === 'content') },
    { key: 'workspace', label: 'Workspace', items: items.filter((item) => item.group === 'workspace') },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2.5 px-4 md:h-12 md:px-3">
        <Image
          src="/rcc-logo-transparent.png"
          alt=""
          width={22}
          height={22}
          className="rounded-[5px] border border-ws-border bg-white"
        />
        <span className="truncate text-sm font-semibold text-ws-text">RCC Workspace</span>
      </div>

      <nav aria-label="Workspace" className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 py-3 md:px-2">
        {groups.map((group) => (
          <div key={group.key} className="grid gap-0.5">
            <p aria-hidden className="px-2.5 pb-1 text-xs font-medium text-ws-muted">
              {group.label}
            </p>
            <ul aria-label={group.label} className="grid gap-0.5">
              {group.items.map(({ key, label, icon: Icon }) => {
                const active = key === view;
                return (
                  <li key={key}>
                    <Link
                      href={viewHref(key)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(itemClass, active && activeClass)}
                    >
                      <Icon aria-hidden />
                      <span className="truncate">{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="grid shrink-0 gap-0.5 border-t border-ws-border px-3 py-2 md:px-2">
        <Link href={siteHref('/')} className={itemClass}>
          <House aria-hidden />
          <span className="truncate">Website home</span>
        </Link>
        <AccountMenu email={email} name={name} image={image} role={role} active={view === 'account'} />
      </div>
    </div>
  );
}

/** "RCC Workspace / Events" label in the mobile top bar. */
export function CurrentViewLabel() {
  const view = useWorkspaceView();
  const current = workspaceNavigation.find((item) => item.key === view) ?? workspaceNavigation[0];
  return <span className="font-normal text-ws-muted">/ {current.label}</span>;
}
