-- Any invited address may sign in. Access is still granted only by an admin
-- adding the email to rcc_editors; this only replaces the SJSU / club-account
-- domain rule from migration 05 with a basic shape check. Protected admins
-- (migration 07) are unchanged.
alter table public.rcc_editors drop constraint if exists rcc_editors_allowed_email;
alter table public.rcc_editors drop constraint if exists rcc_editors_valid_email;
alter table public.rcc_editors
  add constraint rcc_editors_valid_email
  check (
    email = lower(btrim(email))
    and char_length(email) <= 254
    and email ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+[.][^@[:space:][:cntrl:].]+$'
  );
