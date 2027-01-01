import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { officerDatabase } from './db';
import { canEditListings, normalizeOfficerEmail, type OfficerRole } from './email';
import { databaseErrorCode, OfficerWriteError, type FormResult } from './form-actions';
import { editors } from './schema';
import { editableSemesters, isSemester, visibleSemesters } from './semesters';
import { safeAmbassadorHeadshotUrl, safeLinkedInUrl } from './url';

export type AmbassadorTeam = { id: number; name: string; description: string | null };
export type VisitorAmbassador = {
  team: number;
  teamName: string;
  fullName: string;
  role: string;
  headshotUrl: string | null;
  linkedinUrl: string | null;
};
export type OfficerAmbassador = VisitorAmbassador & { student: number; semester: string; email: string };
export type PublicAmbassador = {
  fullName: string;
  role: string;
  headshotUrl: string | null;
  linkedinUrl: string | null;
  teamId: number;
  teamName: string;
  teamDescription: string | null;
};

type Transaction = Parameters<Parameters<ReturnType<typeof officerDatabase>['transaction']>[0]>[0];
type AmbassadorKey = { student: number; team: number; semester: string };
type Validated<T> = { data: T; error?: never } | { data?: never; error: FormResult };
type AmbassadorValues = {
  fullName: string;
  email: string | null;
  team: number;
  role: string;
  semester: string;
  headshotUrl: string | null;
  linkedinUrl: string | null;
  renameStudent: boolean;
};

type PublicAmbassadorsResult =
  | { status: 'ok'; semesters: string[]; semester: string; members: PublicAmbassador[] }
  | { status: 'unmigrated' }
  | { status: 'error' };

const MIGRATION_MESSAGE =
  'Ambassador management needs migration 11. Ask a site admin to apply the latest officer migrations.';
const READ_ONLY_MESSAGE = 'This semester is read-only.';
const NOT_FOUND_MESSAGE = 'This ambassador could not be found. Refresh the dashboard and try again.';
const CONFLICT_MESSAGE = 'This student is already an ambassador on that team for this semester.';

function rethrowAmbassadorError(error: unknown): never {
  const code = databaseErrorCode(error);
  if (code === '42501' || code === '42703' || code === '42P01' || code === '42704') {
    throw new OfficerWriteError(MIGRATION_MESSAGE);
  }
  if (code === '23505') throw new OfficerWriteError(CONFLICT_MESSAGE);
  if (code === '23503')
    throw new OfficerWriteError('That team is no longer available. Refresh the dashboard and try again.');
  throw error;
}

function storedHeadshotUrl(raw: string | null) {
  if (!raw) return null;
  const url = safeAmbassadorHeadshotUrl(raw);
  if (url) return url;

  // The Spring 2026 seed stores filenames in the public headshots bucket.
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(raw)) return null;
  const project = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.RCC_SUPABASE_URL;
  if (!project) return null;
  try {
    return safeAmbassadorHeadshotUrl(new URL(`/storage/v1/object/public/headshots/${raw}`, project).href);
  } catch {
    return null;
  }
}

export async function ambassadorTeams(): Promise<AmbassadorTeam[]> {
  try {
    const { rows } = await officerDatabase().execute<{
      id: string;
      name: string;
      description: string | null;
    }>(sql`select id, name, description from public.teams order by id`);
    return rows.map((row) => ({ ...row, id: Number(row.id) }));
  } catch (error) {
    rethrowAmbassadorError(error);
  }
}

export function officerAmbassadors(semester: string): Promise<OfficerAmbassador[]>;
export function officerAmbassadors(
  semester: string,
  role: OfficerRole
): Promise<(OfficerAmbassador | VisitorAmbassador)[]>;
export async function officerAmbassadors(semester: string, role: OfficerRole = 'editor') {
  if (!isSemester(semester)) return [];
  // Defense in depth for the page's semester picker: the upcoming semester is
  // a staged roster that Visitors don't see before release.
  if (role === 'visitor' && !visibleSemesters().includes(semester)) return [];
  try {
    const visitor = role === 'visitor';
    const identity = visitor ? sql`` : sql`a.student, a.semester, s.preferred_email as email,`;
    const { rows } = await officerDatabase().execute<
      Omit<OfficerAmbassador, 'student' | 'team'> & { student: string; team: string }
    >(sql`
      select ${identity} a.team, t.name as "teamName", s.full_name as "fullName",
        a.role, a.headshot_url as "headshotUrl", a.linkedin_url as "linkedinUrl"
      from public.ambassadors a
      join public.students s on s.id = a.student
      join public.teams t on t.id = a.team
      where a.semester = ${semester}
      order by t.id, s.full_name, a.student
    `);
    return rows.map((row) => {
      const display: VisitorAmbassador = {
        team: Number(row.team),
        teamName: row.teamName,
        fullName: row.fullName,
        role: row.role,
        headshotUrl: storedHeadshotUrl(row.headshotUrl),
        linkedinUrl: safeLinkedInUrl(row.linkedinUrl),
      };
      return visitor ? display : { ...display, student: Number(row.student), semester: row.semester, email: row.email };
    });
  } catch (error) {
    rethrowAmbassadorError(error);
  }
}

export async function publicAmbassadors(semester: string): Promise<PublicAmbassadorsResult> {
  if (!process.env.RCC_DATABASE_URL) return { status: 'error' };

  const visible = visibleSemesters();
  try {
    const { rows } = await officerDatabase().execute<
      Omit<PublicAmbassador, 'teamId'> & { teamId: string; semester: string }
    >(sql`
      select a.semester, s.full_name as "fullName", a.role, a.headshot_url as "headshotUrl",
        a.linkedin_url as "linkedinUrl", t.id as "teamId", t.name as "teamName", t.description as "teamDescription"
      from public.ambassadors a
      join public.students s on s.id = a.student
      join public.teams t on t.id = a.team
      where a.semester in (${sql.join(
        visible.map((value) => sql`${value}`),
        sql`, `
      )})
      order by t.id, s.full_name, a.student
    `);
    const populated = new Set(rows.map((row) => row.semester));
    const selected = visible.includes(semester)
      ? semester
      : (visible.find((value) => populated.has(value)) ?? visible[0]);
    const semesters = visible.filter((value) => value === selected || populated.has(value));
    const members = rows
      .filter((row) => row.semester === selected)
      .map((row) => ({
        fullName: row.fullName,
        role: row.role,
        headshotUrl: storedHeadshotUrl(row.headshotUrl),
        linkedinUrl: safeLinkedInUrl(row.linkedinUrl),
        teamId: Number(row.teamId),
        teamName: row.teamName,
        teamDescription: row.teamDescription,
      }));
    return { status: 'ok', semesters, semester: selected, members };
  } catch (error) {
    const code = databaseErrorCode(error);
    return { status: code === '42703' || code === '42501' ? 'unmigrated' : 'error' };
  }
}

const idField = z
  .string()
  .regex(/^[1-9][0-9]*$/)
  .transform(Number)
  .pipe(z.number().int().positive());

function semesterField(allowed: string[]) {
  return z.string().refine((value) => allowed.includes(value), READ_ONLY_MESSAGE);
}

const emailField = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email())
  .transform((email) => email.toLowerCase());

function optionalUrl(validate: (value: string) => string | null, message: string) {
  return z
    .string()
    .trim()
    .max(2000, message)
    .transform((value, ctx) => {
      if (!value) return null;
      const safe = validate(value);
      if (safe) return safe;
      ctx.addIssue({ code: 'custom', message });
      return z.NEVER;
    });
}

function fieldError(error: z.ZodError): { error: FormResult } {
  const fieldErrors: NonNullable<FormResult['fieldErrors']> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0]);
    fieldErrors[field] ??= issue.message;
  }
  return {
    error: {
      message: Object.values(fieldErrors).includes(READ_ONLY_MESSAGE)
        ? READ_ONLY_MESSAGE
        : 'Check the highlighted fields.',
      fieldErrors,
    },
  };
}

export function validateAmbassadorForm(
  form: FormData,
  now = new Date()
): Validated<{ original: AmbassadorKey | null; values: AmbassadorValues }> {
  const allowed = editableSemesters(now);
  const editing = form.has('student');
  const common = z
    .object({
      fullName: z
        .string()
        .trim()
        .min(1, 'Enter a name.')
        .max(120, 'Use 120 characters or fewer.')
        .refine((value) => !value.includes('\0'), 'Enter a valid name.'),
      team: idField,
      role: z
        .string()
        .trim()
        .min(1, 'Enter a role.')
        .max(80, 'Use 80 characters or fewer.')
        .refine((value) => !value.includes('\0'), 'Enter a valid role.'),
      semester: semesterField(allowed),
      headshotUrl: optionalUrl(safeAmbassadorHeadshotUrl, 'Enter a public Supabase Storage image URL.'),
      linkedinUrl: optionalUrl(safeLinkedInUrl, 'Enter a LinkedIn HTTPS URL.'),
    })
    .safeParse({
      fullName: form.get('fullName') ?? '',
      team: form.get('team'),
      role: form.get('role') ?? '',
      semester: form.get('semester') ?? '',
      headshotUrl: form.get('headshotUrl') ?? '',
      linkedinUrl: form.get('linkedinUrl') ?? '',
    });
  const identity = editing
    ? z.object({ student: idField, originalTeam: idField, originalSemester: semesterField(allowed) }).safeParse({
        student: form.get('student'),
        originalTeam: form.get('originalTeam'),
        originalSemester: form.get('originalSemester') ?? '',
      })
    : z.object({ email: emailField }).safeParse({ email: form.get('email') ?? '' });

  if (!common.success || !identity.success) {
    return fieldError(new z.ZodError([...(common.error?.issues ?? []), ...(identity.error?.issues ?? [])]));
  }
  const data = identity.data;
  const original: AmbassadorKey | null =
    'student' in data ? { student: data.student, team: data.originalTeam, semester: data.originalSemester } : null;
  const values: AmbassadorValues = {
    ...common.data,
    email: 'email' in data ? data.email : null,
    renameStudent: editing && form.get('renameStudent') === 'on',
  };
  return { data: { original, values } };
}

export function validateAmbassadorDeleteForm(form: FormData, now = new Date()): Validated<AmbassadorKey> {
  const parsed = z
    .object({
      student: idField,
      team: idField,
      semester: semesterField(editableSemesters(now)),
    })
    .safeParse({ student: form.get('student'), team: form.get('team'), semester: form.get('semester') ?? '' });
  return parsed.success ? { data: parsed.data } : fieldError(parsed.error);
}

type StudentNameChange = { fullName: string; storedName: string } & (
  | { operation: 'create' }
  | { operation: 'edit'; role: OfficerRole; renameStudent: boolean }
);

export function validateAmbassadorStudentName(change: StudentNameChange): FormResult | undefined {
  const { fullName, storedName } = change;
  let error: string | undefined;
  if (change.operation === 'create') {
    const normalize = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
    if (normalize(fullName) !== normalize(storedName)) {
      error = `This email belongs to ${storedName}. Use that name, or ask an admin to rename them.`;
    }
  } else if (change.renameStudent && change.role !== 'admin') {
    error = 'Only admins can rename a person across all semesters.';
  } else if (!change.renameStudent && fullName.trim() !== storedName.trim()) {
    error = 'This name is shared across semesters. Tick “Rename everywhere” to change it.';
  }
  if (error) return { message: 'Check the highlighted fields.', fieldErrors: { fullName: error } };
}

async function requireAmbassadorWrite(tx: Transaction, officer: string, operation: 'insert' | 'update' | 'delete') {
  const [access] = await tx
    .select({ role: editors.role })
    .from(editors)
    .where(eq(editors.email, normalizeOfficerEmail(officer)))
    .for('share');
  if (!access || !canEditListings(access.role))
    throw new OfficerWriteError('Editors and admins can manage ambassadors.');

  const checks = {
    insert: sql`
      has_column_privilege('public.students', 'full_name', 'INSERT')
      and has_column_privilege('public.students', 'preferred_email', 'INSERT')
      and has_sequence_privilege(pg_get_serial_sequence('public.students', 'id'), 'USAGE')
      and (select bool_and(has_column_privilege('public.ambassadors', column_name, 'INSERT'))
        from unnest(array['student', 'team', 'semester', 'role', 'headshot_url', 'linkedin_url']) as columns(column_name))
    `,
    update: sql`
      has_column_privilege('public.students', 'full_name', 'UPDATE')
      and (select bool_and(has_column_privilege('public.ambassadors', column_name, 'UPDATE'))
        from unnest(array['team', 'semester', 'role', 'headshot_url', 'linkedin_url']) as columns(column_name))
    `,
    delete: sql`has_table_privilege('public.ambassadors', 'DELETE')`,
  };
  const { rows } = await tx.execute<{ allowed: boolean }>(sql`
    select has_column_privilege('public.ambassadors', 'semester', 'SELECT')
      and (${checks[operation]}) as allowed
  `);
  if (!rows[0]?.allowed) throw new OfficerWriteError(MIGRATION_MESSAGE);
  return access.role;
}

type StudentIdentity = { id: string; full_name: string };

async function findStudent(tx: Transaction, email: string) {
  const { rows } = await tx.execute<StudentIdentity>(sql`
    select id, full_name from public.students where lower(btrim(preferred_email)) = ${email} order by id limit 1 for share
  `);
  return rows[0];
}

function keyFilter(key: AmbassadorKey) {
  return sql`student = ${key.student} and team = ${key.team} and semester = ${key.semester}`;
}

/** Returns a field error or the previous image, if it changed, after the transaction commits. */
export async function writeAmbassador(
  officer: string,
  original: AmbassadorKey | null,
  values: AmbassadorValues
): Promise<Validated<string | null>> {
  try {
    return await officerDatabase().transaction(async (tx) => {
      const role = await requireAmbassadorWrite(tx, officer, original ? 'update' : 'insert');
      if (original) {
        const { rows } = await tx.execute<{ headshot_url: string | null; full_name: string }>(sql`
          select a.headshot_url, s.full_name from public.ambassadors a
          join public.students s on s.id = a.student
          where ${keyFilter(original)} for update of a, s
        `);
        const previous = rows[0];
        if (!previous) throw new OfficerWriteError(NOT_FOUND_MESSAGE);
        const error = validateAmbassadorStudentName({
          operation: 'edit',
          fullName: values.fullName,
          storedName: previous.full_name,
          role,
          renameStudent: values.renameStudent,
        });
        if (error) return { error };

        await tx.execute(sql`
          update public.ambassadors
          set team = ${values.team}, semester = ${values.semester}, role = ${values.role},
            headshot_url = ${values.headshotUrl}, linkedin_url = ${values.linkedinUrl}
          where ${keyFilter(original)}
        `);
        if (values.renameStudent && previous.full_name !== values.fullName) {
          await tx.execute(
            sql`update public.students set full_name = ${values.fullName} where id = ${original.student}`
          );
        }
        return { data: previous.headshot_url === values.headshotUrl ? null : previous.headshot_url };
      }

      const email = values.email;
      if (!email) throw new OfficerWriteError('Enter a student email.');
      let student = await findStudent(tx, email);
      if (!student) {
        const { rows } = await tx.execute<StudentIdentity>(sql`
          insert into public.students (full_name, preferred_email) values (${values.fullName}, ${email})
          on conflict (preferred_email) do nothing
          returning id, full_name
        `);
        student = rows[0] ?? (await findStudent(tx, email));
      }
      if (!student) throw new OfficerWriteError('The student could not be saved. Try again.');
      const error = validateAmbassadorStudentName({
        operation: 'create',
        fullName: values.fullName,
        storedName: student.full_name,
      });
      if (error) return { error };
      await tx.execute(sql`
        insert into public.ambassadors (student, team, semester, role, headshot_url, linkedin_url)
        values (${student.id}, ${values.team}, ${values.semester}, ${values.role}, ${values.headshotUrl}, ${values.linkedinUrl})
      `);
      return { data: null };
    });
  } catch (error) {
    rethrowAmbassadorError(error);
  }
}

/** Returns the deleted row's image after the transaction commits. */
export async function removeAmbassador(officer: string, key: AmbassadorKey) {
  try {
    return await officerDatabase().transaction(async (tx) => {
      await requireAmbassadorWrite(tx, officer, 'delete');
      const { rows } = await tx.execute<{ headshot_url: string | null }>(sql`
        delete from public.ambassadors where ${keyFilter(key)} returning headshot_url
      `);
      if (!rows[0]) throw new OfficerWriteError(NOT_FOUND_MESSAGE);
      return rows[0].headshot_url;
    });
  } catch (error) {
    rethrowAmbassadorError(error);
  }
}
