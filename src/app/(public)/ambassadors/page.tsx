import PageHero from '@/components/PageHero';
import heroImage from '@/public/images/picnic-social.jpg';
import { PixelCta, TickButton } from '@/components/ui/pixel-button';
import TeamJumpBar from './components/TeamJumpBar';
import TeamSection from './components/TeamSection';
import { createClient } from '@/lib/supabase/server';
import { QueryData } from '@supabase/supabase-js';
import Link from 'next/link';
import { publicAmbassadors } from '@/lib/officers/ambassadors';
import { semesterLabel, visibleSemesters } from '@/lib/officers/semesters';
import { cn } from '@/lib/utils';

type AmbassadorMember = {
  full_name: string;
  role: string;
  headshot_url?: string;
};

type AmbassadorTeam = {
  name: string;
  description: string | null;
  members: AmbassadorMember[];
};

export default async function AmbassadorsPage({
  searchParams,
}: {
  searchParams: Promise<{ semester?: string | string[] }>;
}) {
  const { semester } = await searchParams;

  const managed = await publicAmbassadors(typeof semester === 'string' ? semester : '');
  if (managed.status === 'error') return <AmbassadorsLoadError />;
  if (managed.status === 'ok') {
    const teamsById = new Map<number, AmbassadorTeam>();
    for (const member of managed.members) {
      const team = teamsById.get(member.teamId) ?? {
        name: member.teamName,
        description: member.teamDescription,
        members: [],
      };
      team.members.push({
        full_name: member.fullName,
        role: member.role,
        headshot_url: member.headshotUrl ?? undefined,
      });
      teamsById.set(member.teamId, team);
    }
    return (
      <AmbassadorsLayout
        teams={Array.from(teamsById.values())}
        emptySemester={managed.members.length === 0 ? managed.semester : undefined}
        switcher={
          managed.semesters.length > 1 && <SemesterSwitcher semesters={managed.semesters} selected={managed.semester} />
        }
      />
    );
  }

  const visible = visibleSemesters();
  // Migration 11 assigns the pre-migration roster to Spring 2026.
  if (!visible.includes('2026-spring')) return <AmbassadorsLayout teams={[]} emptySemester={visible[0]} />;

  const supabase = await createClient();
  // A missing runtime grant can also occur after migration 11. Only a legacy view can be queried without a semester filter.
  const { error: schemaError } = await supabase.from('public_ambassadors_view').select('semester').limit(0);
  if (schemaError?.code !== '42703') return <AmbassadorsLoadError />;

  const ambassadorsQuery = supabase
    .from('public_ambassadors_view')
    .select('team_name,team_description,full_name,role,headshot_url');
  type Ambassadors = QueryData<typeof ambassadorsQuery>;

  const { data, error } = await ambassadorsQuery;

  if (error) {
    console.error(`Error fetching team members: [${error.code}] ${error.message}`);
    return <AmbassadorsLoadError />;
  }

  const rows: Ambassadors = data;

  // 2. Group the flat rows by Team Name
  const teamsMap = new Map<string, AmbassadorTeam>();

  rows?.forEach((row) => {
    if (!row.team_name) {
      return;
    }

    // If the team doesn't exist in our map yet, add it
    if (!teamsMap.has(row.team_name)) {
      teamsMap.set(row.team_name, {
        name: row.team_name,
        description: row.team_description,
        members: [],
      });
    }

    // If this row contains a student (i.e., the team isn't completely empty)
    if (row.full_name) {
      let imageUrl = undefined;

      // Generate the public URL for the headshot
      if (row.headshot_url) {
        const { data: imgData } = supabase.storage.from('headshots').getPublicUrl(row.headshot_url);
        imageUrl = imgData.publicUrl;
      }

      // Push the formatted member into the team's array
      const team = teamsMap.get(row.team_name);

      team?.members.push({
        full_name: row.full_name,
        role: row.role || '',
        headshot_url: imageUrl,
      });
    }
  });

  return <AmbassadorsLayout teams={Array.from(teamsMap.values())} />;
}

function AmbassadorsLoadError() {
  return (
    <div style={{ overflow: 'clip' }}>
      <AmbassadorsHero />
      <section className="bg-muted px-6 py-20 text-center">
        <span className="text-base text-muted-foreground">
          We couldn&apos;t load our ambassadors right now. Please try again later.
        </span>
      </section>
    </div>
  );
}

function AmbassadorsLayout({
  teams,
  switcher,
  emptySemester,
}: {
  teams: AmbassadorTeam[];
  switcher?: React.ReactNode;
  emptySemester?: string;
}) {
  return (
    <div style={{ overflow: 'clip' }}>
      <AmbassadorsHero />
      {switcher}
      {emptySemester && (
        <section className="bg-muted px-6 py-20 text-center">
          <span className="text-base text-muted-foreground">
            No ambassadors listed for {semesterLabel(emptySemester)} yet.
          </span>
        </section>
      )}
      <TeamJumpBar
        teams={teams.map((team) => ({ id: teamId(team.name), name: team.name, count: team.members.length }))}
      />

      {teams.map((team, index) => (
        <TeamSection
          key={team.name}
          id={teamId(team.name)}
          title={team.name}
          description={team.description || ''}
          members={team.members}
          muted={index % 2 === 0}
        />
      ))}
    </div>
  );
}

function SemesterSwitcher({ semesters, selected }: { semesters: string[]; selected: string }) {
  return (
    <nav aria-label="Ambassador semester" className="border-b border-border/80 bg-background">
      <ul className="mx-auto flex max-w-7xl gap-2 overflow-x-auto px-6 py-4 sm:px-10">
        {semesters.map((value) => {
          const active = value === selected;
          return (
            <li key={value} className="shrink-0">
              <Link
                href={`/ambassadors?semester=${value}`}
                aria-current={active ? 'page' : undefined}
                scroll={false}
                className={cn(
                  'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-9',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
                )}
              >
                {semesterLabel(value)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const teamId = (name: string) => `team-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

function AmbassadorsHero() {
  return (
    <PageHero
      image={heroImage}
      badge="Mozilla Student Ambassadors"
      title="Meet our"
      accent="ambassadors."
      description="The Mozilla Student Ambassadorship Program at RCC empowers students to take the lead in shaping the future of ethical technology, sparking campus-wide conversations on responsible computing."
    >
      <PixelCta href="mailto:rcc.sjsu@gmail.com" className="font-mono text-sm tracking-wide uppercase">
        Email us
      </PixelCta>
      <TickButton href="https://instagram.com/rcc.sjsu" target="_blank" rel="noopener noreferrer">
        @rcc.sjsu
      </TickButton>
    </PageHero>
  );
}
