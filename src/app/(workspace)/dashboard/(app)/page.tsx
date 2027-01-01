import { requireOfficerAccess } from '@/lib/officers/access';
import { officerMembers } from '@/lib/officers/members';
import { officerListings } from '@/lib/officers/listings';
import { officerSignInMethods } from '@/lib/officers/methods';
import { isSupabaseUploadConfigured } from '@/lib/officers/storage';
import type { OfficerRole } from '@/lib/officers/email';
import {
  ambassadorTeams,
  officerAmbassadors,
  type AmbassadorTeam,
  type OfficerAmbassador,
  type VisitorAmbassador,
} from '@/lib/officers/ambassadors';
import { OfficerWriteError } from '@/lib/officers/form-actions';
import {
  compareSemesters,
  editableSemesters,
  semesterLabel,
  semesterLimit,
  visibleSemesters,
} from '@/lib/officers/semesters';
import AmbassadorBoard from '../../officers/AmbassadorBoard';
import ListingBoard from '../../officers/ListingBoard';
import { AccessDenied, AccountView, MembersView } from '../views';
import type { Metadata } from 'next';
import { resolveView, workspaceNavigation, type WorkspaceView } from '../navigation';
import ViewFocus from '../ViewFocus';
import { emailDeliveryAvailable } from '@/lib/officers/auth-mail';

type SearchParams = Promise<{
  view?: string;
  semester?: string;
  accountError?: string;
  updated?: string;
  connected?: string;
  disconnected?: string;
}>;

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const view = resolveView((await searchParams).view);
  const label = workspaceNavigation.find((item) => item.key === view)?.label ?? 'Events';
  return { title: `${label} · RCC Workspace` };
}

export default async function OfficersPage({ searchParams }: { searchParams: SearchParams }) {
  const [access, params] = await Promise.all([requireOfficerAccess(), searchParams]);
  const denied = params.view === 'access' && access.role !== 'admin';
  const view: WorkspaceView = resolveView(params.view);
  const googleEnabled = Boolean(process.env.RCC_GOOGLE_CLIENT_ID && process.env.RCC_GOOGLE_CLIENT_SECRET);
  const emailDelivery = emailDeliveryAvailable();

  return (
    <>
      <ViewFocus view={denied ? 'denied' : view} />
      {denied ? (
        <AccessDenied role={access.role} />
      ) : view === 'account' ? (
        <AccountPanel
          email={access.email}
          name={access.name}
          image={access.image}
          userId={access.id}
          role={access.role}
          googleEnabled={googleEnabled}
          emailDelivery={emailDelivery}
          accountError={Boolean(params.accountError)}
          passwordUpdated={params.updated === 'password'}
          googleConnected={params.connected === 'google'}
          disconnectedMethod={
            params.disconnected === 'google' || params.disconnected === 'password' ? params.disconnected : undefined
          }
        />
      ) : view === 'ambassadors' ? (
        <AmbassadorView semester={params.semester} role={access.role} />
      ) : view === 'access' ? (
        <AccessPanel currentEmail={access.email} />
      ) : (
        <ListingView kind={view === 'events' ? 'event' : 'opportunity'} role={access.role} />
      )}
    </>
  );
}

async function ListingView({ kind, role }: { kind: 'event' | 'opportunity'; role: OfficerRole }) {
  const readOnly = role === 'visitor';
  const listings = await officerListings(kind, role);
  return (
    <ListingBoard
      key={kind}
      kind={kind}
      listings={listings}
      readOnly={readOnly}
      uploadEnabled={!readOnly && isSupabaseUploadConfigured()}
    />
  );
}

// not keyed by semester: the switcher stays mounted (and focused) while AmbassadorBoard keys only its roster
async function AmbassadorView({ semester, role }: { semester?: string; role: OfficerRole }) {
  // Visitors see only released semesters; the next one is staged by editors.
  const editable = role === 'visitor' ? visibleSemesters() : editableSemesters();
  const current = visibleSemesters()[0];
  const selected = semester && editable.includes(semester) ? semester : current;
  const semesters = editable.map((value) => ({
    value,
    label: semesterLabel(value),
    upcoming: compareSemesters(value, current) > 0,
  }));
  const common = {
    semester: selected,
    semesters,
    limit: semesterLimit(),
    readOnly: role === 'visitor',
    canRenameStudents: role === 'admin',
    uploadEnabled: role !== 'visitor' && isSupabaseUploadConfigured(),
  };

  let data: { teams: AmbassadorTeam[]; ambassadors: (VisitorAmbassador | OfficerAmbassador)[] } | { error: string };
  try {
    const [teams, ambassadors] = await Promise.all([ambassadorTeams(), officerAmbassadors(selected, role)]);
    data = { teams, ambassadors };
  } catch (error) {
    // "needs migration 11" and similar setup problems: explain in place instead of the error page
    if (!(error instanceof OfficerWriteError)) throw error;
    data = { error: error.message };
  }
  return 'error' in data ? (
    <AmbassadorBoard {...common} teams={[]} ambassadors={[]} loadError={data.error} />
  ) : (
    <AmbassadorBoard {...common} teams={data.teams} ambassadors={data.ambassadors} />
  );
}

async function AccountPanel({
  userId,
  ...props
}: Omit<React.ComponentProps<typeof AccountView>, 'methods'> & { userId: string; role: OfficerRole }) {
  const methods = await officerSignInMethods(userId);
  return <AccountView {...props} methods={methods} />;
}

async function AccessPanel({ currentEmail }: { currentEmail: string }) {
  const members = await officerMembers();
  return <MembersView editors={members} currentEmail={currentEmail} />;
}
