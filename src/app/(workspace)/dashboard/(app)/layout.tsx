import { requireOfficerAccess } from '@/lib/officers/access';
import WorkspaceShell from '../WorkspaceShell';

/** The shell lives here so switching views (?view=) only re-renders and re-suspends the content area. */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const access = await requireOfficerAccess();
  return (
    <WorkspaceShell role={access.role} email={access.email} name={access.name} image={access.image}>
      {children}
    </WorkspaceShell>
  );
}
