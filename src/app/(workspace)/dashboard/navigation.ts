import { dashboardPath } from '@/lib/officers/dashboard-url';
import { BriefcaseBusiness, CalendarDays, IdCard, Settings, UsersRound, type LucideIcon } from 'lucide-react';

export type WorkspaceView = 'events' | 'opportunities' | 'ambassadors' | 'access' | 'account';

export const workspaceNavigation: {
  key: WorkspaceView;
  label: string;
  icon: LucideIcon;
  group: 'content' | 'workspace';
  adminOnly?: boolean;
}[] = [
  { key: 'events', label: 'Events', icon: CalendarDays, group: 'content' },
  { key: 'opportunities', label: 'Opportunities', icon: BriefcaseBusiness, group: 'content' },
  { key: 'ambassadors', label: 'Ambassadors', icon: IdCard, group: 'content' },
  { key: 'access', label: 'Members', icon: UsersRound, group: 'workspace', adminOnly: true },
  { key: 'account', label: 'Account', icon: Settings, group: 'workspace' },
];

export const viewHref = (key: WorkspaceView) => (key === 'events' ? dashboardPath() : dashboardPath(`?view=${key}`));

export const resolveView = (value: string | null | undefined): WorkspaceView =>
  workspaceNavigation.find(({ key }) => key === value)?.key ?? 'events';
