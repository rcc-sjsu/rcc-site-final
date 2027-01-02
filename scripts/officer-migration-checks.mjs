const runtime = 'rcc_officer_runtime';
const apiRoles = ['anon', 'authenticated'];
const privateRoles = [...apiRoles, 'service_role'];
const officerTables = [
  'rcc_auth_user',
  'rcc_auth_session',
  'rcc_auth_account',
  'rcc_auth_verification',
  'rcc_auth_rate_limit',
  'rcc_editors',
  'rcc_listings',
];
const profileColumns = [
  'full_name',
  'preferred_name',
  'family_name',
  'phone',
  'pronouns',
  'major',
  'discord_username',
  'expected_graduation',
];

async function matches(client, query, values) {
  const { rows } = await client.query(query, values);
  return rows[0]?.applied === true;
}

// Check effective privileges (including PUBLIC/inherited grants), at both the
// relation and column levels. Inspect ACLs as well for extra privilege kinds
// introduced by newer versions of PostgreSQL.
async function protectedTable(client, table, roles, allowedProfileUpdates = []) {
  return matches(
    client,
    `select coalesce((
      select c.relrowsecurity
        and not exists (
          select 1 from aclexplode(c.relacl) acl left join pg_roles grantee on grantee.oid = acl.grantee
          where acl.grantee = 0 or grantee.rolname = any($2::text[])
        )
        and not exists (
          select 1 from pg_roles role where role.rolname = any($2::text[])
            and has_table_privilege(role.oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
        )
        and not exists (
          select 1 from pg_attribute a cross join pg_roles role
          where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and role.rolname = any($2::text[])
            and (
              has_column_privilege(role.oid, c.oid, a.attnum, 'SELECT, INSERT, REFERENCES, UPDATE WITH GRANT OPTION')
              or (has_column_privilege(role.oid, c.oid, a.attnum, 'UPDATE')
                and not (role.rolname = 'authenticated' and a.attname = any($3::text[])))
            )
        )
      from pg_class c where c.oid = to_regclass($1) and c.relkind = 'r'
    ), false) as applied`,
    [`public.${table}`, roles, allowedProfileUpdates]
  );
}

async function tablePrivileges(client, table, role, privileges) {
  return matches(
    client,
    `select exists (
      select 1 from pg_roles r, pg_class c where r.rolname = $2 and c.oid = to_regclass($1)
        and not exists (
          select 1 from unnest($3::text[]) privilege
          where not has_table_privilege(r.oid, c.oid, privilege)
        )
    ) as applied`,
    [`public.${table}`, role, privileges]
  );
}

async function columnPrivileges(client, table, role, privilege, columns, exact = false) {
  return matches(
    client,
    `select exists (
      select 1 from pg_class c, pg_roles r where c.oid = to_regclass($1) and r.rolname = $2
        and not exists (
          select 1 from unnest($4::text[]) expected(name)
          where not exists (
            select 1 from pg_attribute a
            where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attname = expected.name
              and has_column_privilege(r.oid, c.oid, a.attnum, $3)
          )
        )
        and (not $5 or not exists (
          select 1 from pg_attribute a
          where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and not (a.attname = any($4::text[]))
            and has_column_privilege(r.oid, c.oid, a.attnum, $3)
        ))
    ) as applied`,
    [`public.${table}`, role, privilege, columns, exact]
  );
}

async function constraint(client, table, name, definition = '') {
  return matches(
    client,
    `select exists (
      select 1 from pg_constraint where conrelid = to_regclass($1) and conname = $2 and convalidated
        and strpos(pg_get_constraintdef(oid), $3) > 0
    ) as applied`,
    [`public.${table}`, name, definition]
  );
}

async function policies(client, table, expected) {
  return matches(
    client,
    `select not exists (
      select 1 from unnest($2::text[]) name
      where not exists (
        select 1 from pg_policies where schemaname = 'public' and tablename = $1
          and policyname = name and roles = array['rcc_officer_runtime']::name[]
      )
    ) as applied`,
    [table, expected]
  );
}

async function publicViewReadOnly(client) {
  return matches(
    client,
    `select exists (
      select 1 from pg_class c where c.oid = to_regclass('public.public_ambassadors_view') and c.relkind = 'v'
        and array(
          select attname::text from pg_attribute where attrelid = c.oid and attnum > 0 and not attisdropped order by attnum
        ) = array['team_id', 'team_name', 'team_description', 'role', 'headshot_url', 'full_name', 'semester']
        and (select count(*) from pg_roles where rolname in ('anon', 'authenticated')
          and has_table_privilege(oid, c.oid, 'SELECT')) = 2
        and not exists (
          select 1 from pg_roles where rolname in ('anon', 'authenticated')
            and (has_table_privilege(oid, c.oid, 'SELECT WITH GRANT OPTION, DELETE, TRUNCATE, TRIGGER')
              or has_any_column_privilege(oid, c.oid, 'INSERT, UPDATE, REFERENCES, SELECT WITH GRANT OPTION'))
        )
        and not exists (
          select 1 from aclexplode(c.relacl) acl left join pg_roles grantee on grantee.oid = acl.grantee
          where acl.grantee = 0 or (grantee.rolname in ('anon', 'authenticated')
            and (acl.privilege_type <> 'SELECT' or acl.is_grantable))
        )
    ) as applied`
  );
}

export async function detectAlreadyApplied(client, filename) {
  switch (filename) {
    case '04_officer_content.sql':
      for (const table of officerTables) {
        if (!(await protectedTable(client, table, privateRoles))) return false;
      }
      return true;
    case '05_officer_email_domains.sql':
      // Migration 15 replaces 05's domain rule; either one means 05's intent
      // (an email check on rcc_editors) is in place, so 05 must not be replayed.
      return (
        (await constraint(client, 'rcc_editors', 'rcc_editors_allowed_email', 'sjsu')) ||
        (await constraint(client, 'rcc_editors', 'rcc_editors_valid_email', 'char_length'))
      );
    case '15_officer_any_invited_email.sql':
      return (
        (await constraint(client, 'rcc_editors', 'rcc_editors_valid_email', 'char_length')) &&
        !(await constraint(client, 'rcc_editors', 'rcc_editors_allowed_email'))
      );
    case '17_officer_invitation_binding.sql':
      return matches(
        client,
        `select
          has_table_privilege('rcc_officer_runtime', 'public.rcc_auth_user', 'DELETE')
          and not exists (select 1 from pg_policy where polrelid = to_regclass('public.rcc_auth_user')
                          and polname = 'rcc_officer_user_runtime')
          and (select count(*) from pg_policy p
               where p.polrelid = to_regclass('public.rcc_auth_user')
                 and p.polroles = array[(select oid from pg_roles where rolname = 'rcc_officer_runtime')]
                 and p.polpermissive
                 and ((p.polname = 'rcc_officer_user_runtime_select' and p.polcmd = 'r')
                   or (p.polname = 'rcc_officer_user_runtime_insert' and p.polcmd = 'a')
                   or (p.polname = 'rcc_officer_user_runtime_update' and p.polcmd = 'w')
                   or (p.polname = 'rcc_officer_user_runtime_delete' and p.polcmd = 'd'
                       and strpos(pg_get_expr(p.polqual, p.polrelid), 'rcc_editors') > 0))) = 4
          and (select count(*) from pg_policy p
               where p.polrelid = to_regclass('public.rcc_auth_user') and p.polcmd in ('d', '*')) = 1
          and exists (select 1 from pg_trigger t
                      where t.tgrelid = to_regclass('public.rcc_auth_account') and not t.tgisinternal
                        and t.tgname = 'rcc_officer_retire_setup_links' and t.tgenabled = 'O'
                        and t.tgfoid = to_regprocedure('public.rcc_officer_retire_setup_links()')) as applied`
      );
    case '16_contact_rate_limit.sql':
      return (
        (await protectedTable(client, 'rcc_contact_rate_limit', privateRoles)) &&
        (await matches(
          client,
          `select has_table_privilege('rcc_officer_runtime', 'public.rcc_contact_rate_limit', 'INSERT')
             and has_table_privilege('rcc_officer_runtime', 'public.rcc_contact_rate_limit', 'UPDATE')
             and exists (select 1 from pg_policy where polrelid = 'public.rcc_contact_rate_limit'::regclass
                         and polname = 'rcc_contact_rate_limit_runtime') as applied`
        ))
      );
    case '06_officer_auth_hardening.sql': {
      const cooldown = 'rcc_auth_email_cooldown';
      if (!(await protectedTable(client, cooldown, privateRoles))) return false;
      const runtimeSafe = await matches(
        client,
        `select exists (
          select 1 from pg_roles where rolname = 'rcc_officer_runtime'
            and not (rolsuper or rolinherit or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls)
            and has_schema_privilege(oid, 'public', 'USAGE')
        ) as applied`
      );
      if (
        !runtimeSafe ||
        !(await constraint(client, 'rcc_auth_verification', 'rcc_auth_verification_no_plain_reset', 'reset-password:'))
      )
        return false;
      const tables = [
        ['rcc_auth_user', 'user', ['SELECT', 'INSERT', 'UPDATE']],
        ['rcc_auth_account', 'account', ['SELECT', 'INSERT', 'UPDATE', 'DELETE']],
        ['rcc_auth_session', 'session', ['SELECT', 'INSERT', 'UPDATE', 'DELETE']],
        ['rcc_auth_verification', 'verification', ['SELECT', 'INSERT', 'UPDATE', 'DELETE']],
        ['rcc_auth_rate_limit', 'rate_limit', ['SELECT', 'INSERT', 'UPDATE', 'DELETE']],
        [cooldown, 'cooldown', ['SELECT', 'INSERT', 'UPDATE']],
        ['rcc_listings', 'listing', ['SELECT']],
      ];
      for (const [table, policy, privileges] of tables) {
        if (!(await tablePrivileges(client, table, runtime, privileges))) return false;
        const legacy = await policies(client, table, [`rcc_officer_${policy}_runtime`]);
        // Migration 17 splits the user policy by command (and narrows DELETE).
        const split =
          table === 'rcc_auth_user' &&
          (await policies(client, table, [
            'rcc_officer_user_runtime_select',
            'rcc_officer_user_runtime_insert',
            'rcc_officer_user_runtime_update',
          ]));
        if (!legacy && !split) return false;
      }
      return (
        (await tablePrivileges(client, 'rcc_editors', runtime, ['SELECT', 'DELETE'])) &&
        (await columnPrivileges(client, 'rcc_editors', runtime, 'INSERT', ['email'])) &&
        (await policies(client, 'rcc_editors', [
          'rcc_officer_editor_read',
          'rcc_officer_editor_insert',
          'rcc_officer_editor_delete',
        ]))
      );
    }
    case '07_officer_roles.sql':
      return (
        (await constraint(client, 'rcc_editors', 'rcc_editors_protected_admins', 'om.shah@sjsu.edu')) &&
        // 07 added 'visitor' to this check and 18 took it out again, so only its presence is checked here; the
        // protected-admin constraint, policies and role-column grants below are what 07 alone provides.
        (await constraint(client, 'rcc_editors', 'rcc_editors_role_check', 'editor')) &&
        (await policies(client, 'rcc_editors', [
          'rcc_officer_editor_insert',
          'rcc_officer_editor_update',
          'rcc_officer_editor_delete',
        ])) &&
        (await columnPrivileges(client, 'rcc_editors', runtime, 'INSERT', ['email', 'role'], true)) &&
        (await columnPrivileges(client, 'rcc_editors', runtime, 'UPDATE', ['role'], true))
      );
    case '18_officer_remove_visitor.sql':
      return matches(
        client,
        `select
          exists (select 1 from pg_constraint
                  where conrelid = to_regclass('public.rcc_editors') and conname = 'rcc_editors_role_check'
                    and convalidated
                    and strpos(pg_get_constraintdef(oid), 'editor') > 0
                    and strpos(pg_get_constraintdef(oid), 'visitor') = 0)
          and (select count(*) from pg_policy
               where polrelid = to_regclass('public.rcc_editors')
                 and polname in ('rcc_officer_editor_insert', 'rcc_officer_editor_update')) = 2
          and not exists (select 1 from pg_policy
                          where polrelid = to_regclass('public.rcc_editors')
                            and strpos(coalesce(pg_get_expr(polwithcheck, polrelid), ''), 'visitor') > 0)
          and not exists (select 1 from public.rcc_editors where role = 'visitor') as applied`
      );
    case '08_officer_listing_delete.sql':
      return tablePrivileges(client, 'rcc_listings', runtime, ['DELETE']);
    case '09_officer_listing_images.sql': {
      const columns = [
        'kind',
        'title',
        'description',
        'start_date',
        'end_date',
        'time_label',
        'location',
        'link',
        'image_url',
        'published',
      ];
      return (
        (await columnPrivileges(client, 'rcc_listings', runtime, 'INSERT', columns, true)) &&
        (await columnPrivileges(client, 'rcc_listings', runtime, 'UPDATE', columns, true))
      );
    }
    case '10a_ambassador_base_tables.sql':
      return (
        (await protectedTable(client, 'students', apiRoles, profileColumns)) &&
        (await protectedTable(client, 'teams', apiRoles)) &&
        (await protectedTable(client, 'ambassadors', apiRoles))
      );
    case '10_students_column_update.sql':
      return columnPrivileges(client, 'students', 'authenticated', 'UPDATE', profileColumns, true);
    case '11_ambassador_semesters.sql': {
      const ambassadorColumns = ['student', 'team', 'semester', 'role', 'headshot_url', 'linkedin_url'];
      return (
        (await constraint(client, 'ambassadors', 'ambassadors_semester_check', 'spring|fall')) &&
        (await constraint(client, 'ambassadors', 'ambassadors_pkey', '(student, team, semester)')) &&
        (await columnPrivileges(client, 'ambassadors', runtime, 'SELECT', ambassadorColumns, true)) &&
        (await columnPrivileges(client, 'ambassadors', runtime, 'INSERT', ambassadorColumns, true)) &&
        (await columnPrivileges(client, 'ambassadors', runtime, 'UPDATE', ambassadorColumns.slice(1), true)) &&
        (await tablePrivileges(client, 'ambassadors', runtime, ['DELETE'])) &&
        (await columnPrivileges(client, 'teams', runtime, 'SELECT', ['id', 'name', 'description'], true)) &&
        (await columnPrivileges(client, 'students', runtime, 'SELECT', ['id', 'full_name', 'preferred_email'], true)) &&
        (await columnPrivileges(client, 'students', runtime, 'INSERT', ['full_name', 'preferred_email'], true)) &&
        (await columnPrivileges(client, 'students', runtime, 'UPDATE', ['full_name'], true)) &&
        (await matches(
          client,
          `select coalesce(
          has_sequence_privilege('rcc_officer_runtime', pg_get_serial_sequence('public.students', 'id'), 'USAGE'), false
        ) as applied`
        )) &&
        (await policies(client, 'ambassadors', ['rcc_officer_ambassador_runtime'])) &&
        (await policies(client, 'teams', ['rcc_officer_team_read'])) &&
        (await policies(client, 'students', [
          'rcc_officer_student_read',
          'rcc_officer_student_insert',
          'rcc_officer_student_update',
        ])) &&
        (await matches(
          client,
          `select exists (
          select 1 from pg_attribute where attrelid = to_regclass('public.public_ambassadors_view')
            and attname = 'semester' and attnum > 0 and not attisdropped
        ) as applied`
        ))
      );
    }
    case '12_public_ambassadors_view_readonly.sql':
      return publicViewReadOnly(client);
    case '13_public_ambassador_semester_window.sql':
      return (
        (await publicViewReadOnly(client)) &&
        (await matches(
          client,
          `select exists (
          select 1 from pg_class where oid = to_regclass('public.public_ambassadors_view')
            and obj_description(oid, 'pg_class') =
              'RCC public roster: four Pacific semesters through the current semester (migration 13).'
            and pg_get_viewdef(oid) like '%America/Los_Angeles%'
            and pg_get_viewdef(oid) like '%>= (w.current_semester - 3)%'
            and pg_get_viewdef(oid) like '%<= w.current_semester%'
        ) as applied`
        ))
      );
    case '14_officer_image_discard.sql':
      return (
        (await protectedTable(client, 'rcc_officer_image_guards', privateRoles)) &&
        (await constraint(client, 'rcc_officer_image_guards', 'rcc_officer_image_guards_pkey', '(object_id)')) &&
        (await tablePrivileges(client, 'rcc_officer_image_guards', runtime, ['SELECT'])) &&
        (await columnPrivileges(client, 'rcc_officer_image_guards', runtime, 'INSERT', ['object_id'], true)) &&
        (await columnPrivileges(client, 'rcc_officer_image_guards', runtime, 'UPDATE', ['discarded'], true)) &&
        (await policies(client, 'rcc_officer_image_guards', ['rcc_officer_image_guard_runtime'])) &&
        (await matches(
          client,
          `select count(*) = 2 as applied from pg_trigger
          where tgfoid = to_regprocedure('public.rcc_guard_officer_image()') and tgenabled in ('O', 'A')
            and ((tgrelid = to_regclass('public.rcc_listings') and tgname = 'rcc_guard_listing_image')
              or (tgrelid = to_regclass('public.ambassadors') and tgname = 'rcc_guard_ambassador_image'))
        `
        ))
      );
    default:
      return false;
  }
}
