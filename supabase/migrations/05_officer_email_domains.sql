alter table public.rcc_editors drop constraint if exists rcc_editors_allowed_email;
alter table public.rcc_editors
  add constraint rcc_editors_allowed_email
  check (email = 'rcc.sjsu@gmail.com' or email ~ '^[^@[:space:]]+@sjsu[.]edu$');
