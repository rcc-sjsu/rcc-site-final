# Responsible Computing Club @ SJSU

Welcome to the RCC website repository! If you're a new team member and you're
just getting your feet wet with web development, you are in the right place.

This document is your map. Modern web development can feel overwhelming because
there are _so many_ tools out there. This README explains our specific tech
stack: what each tool does, why we chose it, and how they all fit together.

## The Golden Rule: Use What We Have

Before we dive in, please note our core philosophy: **Avoid adding new NPM
dependencies if our current stack can already do the job.** It is incredibly
easy to ask an LLM (like ChatGPT or Claude) for a solution and have it
confidently tell you to `npm install cool-new-package`. However, every package
we add increases our bundle size, introduces potential security vulnerabilities,
and gives future maintainers more code to learn.

We carefully selected our current tools because they are powerful enough to
handle 99% of our needs. If you think you need a new package, check this
document first to see if one of our existing tools already solves your problem!

If you _really_ think you need to add a dependency, **check with the team
leads** before adding it.

---

## 🛠️ Getting Started (Build Instructions)

To get the project running locally on your machine, ensure you have **Node.js**
(v18+ recommended) and **NPM** installed.

1. **Clone the repository and switch to the correct branch:**

```bash
git checkout main
```

2. **Install dependencies:**

```bash
npm install
```

3. **Set up environment variables:**

Open the Supabase project. Underneath the "RCC Site" title of the project's
homepage, you should see a "Copy" modal. Click it, then click "Get Connected" at
the bottom. Select "Next.js" as the Framework, then scroll down to step 2: "Add
files". Copy the contents of `.env.local`, and save it in a `.env.local` file at
the root of this repository. You now have everything you need to connect to the
Supabase backend.

4. **Run the development server:**

```bash
npm run dev
```

Open
[http://localhost:3000](https://www.google.com/search?q=http://localhost:3000)
in your browser to see the site running.

---

## The Big Picture: How the Pieces Fit Together

Our tech stack is built around Next.js, React, and Supabase.

### 1. Next.js

Next.js is a framework built on top of React. It makes it easy to build a build
an application with [server-side
rendering](https://nextjs.org/docs/pages/building-your-application/rendering/server-side-rendering)
and provides conventions for structuring our application.

- **What it offers:**
  - It handles **Routing**: when a user navigates to `/events`, Next.js knows
    which file to show via the `app/` directory).
  - It manages server-side rendering versus client-side rendering.
- **Why we chose it:** It gives us a highly optimized, standardized structure so
  we don't have to manually stitch web pages together.
- **Documentation:** [Next.js Docs](https://nextjs.org/docs)

### 2. React

React is the de-facto JavaScript user interface library.

- **What it offers:** It allows us to build interactive, reusable components
  (like a `<Navbar />` or a `<Button />`) and handles "state" (e.g., remembering
  if a dropdown menu is currently open or closed).
- **Why we chose it:** It is the industry standard for frontend development with
  massive community support.
- **Documentation:** [React Docs](https://react.dev)

### 3. Tailwind CSS

Tailwind is a "utility-first" CSS framework.

- **What it offers:** Instead of writing separate `.css` files with custom class
  names, we style our React components directly using Tailwind's utility classes
  (like `className="bg-blue-500 text-white p-4"`).
- **Why we chose it:** It keeps styling consistent, speeds up development, and
  allows us to offload the energy of structuring and maintaining CSS files.
  Also, its really popular and good to know if you plan to pursue front-end
  development roles.
- **Documentation:** [Tailwind CSS Docs](https://tailwindcss.com/docs)

### 4. ShadCN & Base UI

ShadCN is a collection of styled, accessible UI components (like Modals,
Dropdowns, and Calendars).

- **Important Architecture Note:** While standard ShadCN usually relies on Radix
  UI for its underlying logic, **our codebase chooses to use Base UI instead
  of Radix**. Base UI provides the unstyled, accessible foundational
  behavior. ShadCN wraps these components with visually appealing designs,
  giving us a consistent look and feel to all the components on our site.
  When looking at the documentation for any ShadCN component, **make sure you
  select the Base UI variant at the top of the page**.
- **What it offers:** ShadCN _copies_ the raw component code directly into our
  `components/ui` folder rather than hiding it in `node_modules`.
- **Why we chose it:** If you need a switch, an accordion, or a dialog, **do not
  install an NPM package.** Look in our ShadCN components first. You can
  customize the copied code directly to fit our design needs perfectly.
- **Documentation:** [ShadCN UI Docs](https://ui.shadcn.com) | [Base UI
  Docs](https://base-ui.com)

### 5. React Hook Form & Zod

These two libraries work hand-in-hand to manage everything related to forms,
inputs, and user submissions.

- **React Hook Form:** Manages the "state" of the form. It tracks what the user
  is typing, handles form submission, and ensures our inputs perform quickly
  without slowing down the page. It is important that **once a form uses React
  Hook Form to manage state, you don't manually update state in raw React**.
- **Zod:** Acts as our schema validation library. It checks
  the data submitted via React Hook Form to make sure it matches our exact rules
  (e.g., ensuring an email is properly formatted, or a password is long enough).
  Users receive warnings and errors when they input invalid data, which improves
  user experience.
- **Why we chose them:** These are the recommended validation and state
  management libraries for ShadCN. All the documentation in ShadCN uses them as
  a reference. React Hook Form in particular abstracts away the complexity of
  managing the state of a form as a user interacts with it while optimizing
  performance over other approaches.
- **Documentation:** [React Hook Form Docs](https://react-hook-form.com) | [Zod
  Docs](https://zod.dev)

### 6. Supabase

Supabase is our Backend-as-a-Service (BaaS), built on top of a powerful
PostgreSQL database.

- **What it offers:** It handles user Authentication (sign-ups, logins, session
  security) and stores all our data (club events, articles, user profiles). It
  also provides an easy interface for setting up storage buckets for hosting
  static assets like ambassador headshots.
- **Why we chose it:** Supabase is basically just Postgres under the hood.
  Postgres is the most popular database. Supabase manages the database for us
  and provides a convenient web interface for managing it. It has a generous
  free tier, easy to set up authentication, and a convenient TypeScript API. It
  makes developing the backend a breeze because it sets up REST APIs
  automatically for tables based on pre-defined authorization policies.
- **Note:** Since Supabase is fundamentally just a Postgres database, a lot of
  the time the features you're looking for are actually in the Postgres
  documentation. If you can't find an answer in the Supabase documentations, try
  reading the Postgres documentation.
- **Documentation:** [Supabase Docs](https://supabase.com/docs) | [Postgres
  Docs](https://www.postgresql.org/docs/current/index.html)

---

## Database Security: Row Level Security (RLS)

Because Supabase allows the frontend to communicate directly with the database,
security is paramount. We handle this using PostgreSQL's **Row Level Security
(RLS)**.

> ⚠️ **Strict Policy:** Every single table created in our database must have RLS
> enabled. Exceptions may only be granted if you provide a compelling reason to
> disable it.

By default, a database table allows anyone to read or write data if they have
the API key. RLS acts as a firewall directly on the database tables. It allows
us to write specific SQL rules (Policies) determining exactly who can interact
with data. For example:

- _Public Read, Admin Write:_ Anyone can view an event, but only users with an
  `admin` role can create or update an event.
- _User-Owned Data:_ A user can read and write their own profile details, but
  they cannot read or change another user's profile details.

When building or modifying features, always verify that your database tables are
locked down with appropriate RLS policies. You can audit RLS policies in the
Supabase admin web dashboard, or using `supabase db lint` (with the [Supabase
CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)
installed).

---

## Database Migrations: Managing the Schema

Our database structure (the schema) is tracked entirely in code. You will find
our migration files and database configuration inside the `supabase/` directory.
**Do not make manual, untracked changes directly to the production database.**

We use two primary tools to manage database changes:

### The Supabase CLI

The Command Line Interface (CLI) is what you will use locally to create and
manage migrations.

- When you need to alter a table or add a new one, you will use the CLI to
  generate a new migration file in the `supabase/migrations/` folder.
- This ensures that your database changes are committed to Git, allowing other
  developers to sync their local databases with your changes.

### The Supabase Dashboard (Web Page)

The web-based dashboard is a powerful visual interface provided by Supabase.

- It is excellent for viewing data quickly, testing SQL queries in the SQL
  Editor, checking auth logs, or visually prototyping a table design.
- **Workflow Best Practice:** You can use the local web dashboard to prototype
  your tables visually, but you must use the CLI to capture those changes into a
  migration file before pushing your code.

---

## Summary Checklist for Developers

When you are assigned a task, keep this workflow in mind:

- **Need a new page?** Add a folder/file to the Next.js `app/` router.
- **Need to build a basic UI element?** Use React + Tailwind CSS.
- **Need a complex UI element (like a popover or select menu)?** Look in
  `components/ui` for our ShadCN/BaseUI components.
- **Need to build a form?** Wire it up with React Hook Form and validate the
  inputs using a Zod schema.
- **Need to update the database?** Check the `supabase/` folder, use the
  Supabase CLI to create a migration, and make sure Row Level Security (RLS) is
  strictly enabled.

---

## Special Mention: tsconfig.json

Please, **do not** change `compilerOptions.jsx`! Next.js _requires_
this value to be `"react-jsx"`, and will overwrite it if you change it! If you
write a commit that changes this option, it **will be rejected**!

## Officer dashboard

The officer dashboard, on its own host (for example
`https://dashboard.responsiblecomputing.club`), manages the public Events and Opportunities
pages. Both listings and Better Auth accounts are stored in the project's
Supabase Postgres database and accessed through Drizzle ORM. The SQL migration
creates the tables and their access controls. The existing Supabase Auth integration for student
features uses its own accounts.

1. For an existing deployment, stop traffic to the old officer application
   before migrating. Run the migration with a database owner that can create
   roles and policies. Supply `RCC_MIGRATION_DATABASE_URL` from a terminal or
   secret store available only to the migration process.

   For a new database, set `RCC_FIRST_ADMIN_EMAIL` to an invited officer's
   `@sjsu.edu` address or `rcc.sjsu@gmail.com`, then run:

   ```sh
   node scripts/migrate-officers.mjs initial
   ```

   This installs migrations 04 through 06 and imports the Fall 2026 events.
   When migrations 04 and 05 are already installed, run only:

   ```sh
   node scripts/migrate-officers.mjs harden
   ```

   Migration 06 invalidates outstanding plaintext password reset links.
   Officers with an outstanding link can request a new one after cutover.

2. Set a password for the new, narrowly scoped `rcc_officer_runtime` role
   using an interactive PostgreSQL client, then enable its login. For example,
   `psql` prompts for the password without including it in SQL history:

   ```sh
   PGDATABASE="$RCC_MIGRATION_DATABASE_URL" psql -v ON_ERROR_STOP=1 \
     -c '\password rcc_officer_runtime' \
     -c 'alter role rcc_officer_runtime login;'
   ```

   Set the server-only `RCC_DATABASE_URL` to the scoped role's PostgreSQL URI.
   Use `rcc_officer_runtime` as the direct-connection username or
   `rcc_officer_runtime.<project-ref>` with Supabase's session pooler.
   Use certificate verification with `sslmode=verify-full`; the Supabase root
   CA is built in, so no certificate file or `sslrootcert` is needed (other
   hosts can name one in `sslrootcert` or `RCC_DATABASE_CA_CERT`). The app accepts only the scoped
   runtime role. Keep `RCC_MIGRATION_DATABASE_URL` and the owner password out of
   the deployed application environment and client bundle.

3. Set `BETTER_AUTH_URL` to the app origin, generate a unique
   `BETTER_AUTH_SECRET` with `openssl rand -base64 32`, and configure the
   Google OAuth client with `<BETTER_AUTH_URL>/api/auth/callback/google`
   as its authorized redirect URI. The expected SJSU Google Workspace hosted
   domain is `sjsu.edu` by default. Set `RCC_GOOGLE_WORKSPACE_DOMAIN` only
   if the institution confirms its authorized tenant uses a different primary
   hosted domain. Campus Google accounts must present that claim. Eligible
   officers can use mailbox-based setup when Google sign-in is unavailable.

   The dashboard lives only on its own host, served from the root
   (`https://dashboard.…/events/12`). Add that domain to the Vercel project
   and set `NEXT_PUBLIC_RCC_DASHBOARD_URL` to it (inlined at build time, so
   per environment; a build without it has no dashboard). `BETTER_AUTH_URL`
   defaults to the same origin and must match it if set. Add the origin to the
   Google OAuth client's authorized JavaScript origins and
   `<origin>/api/auth/callback/google` to its redirect URIs. `src/proxy.ts`
   maps the host's paths to `app/(workspace)/dashboard` and answers 404 for
   `/dashboard`, `/officers`, `/api/auth` and `/api/officers` on every other
   host. Sign-in cookies stay on the dashboard host; the site's footer links
   to it. Locally the dashboard is at `http://dashboard.localhost:3000`.

4. Set `RESEND_API_KEY` and `RCC_AUTH_EMAIL_FROM` from a Resend account with a
   verified sending domain. Without a verified domain, Resend delivers only to
   the account owner. In local development, leaving either value unset enables
   a console fallback that prints the recipient domain and action URL for
   clicking locally; production disables this fallback. Setup and reset emails
   share a one-minute cooldown per address. Reset links
   expire in 15 minutes and can be redeemed once. To preserve per-IP limits,
   set `RCC_AUTH_TRUSTED_IP_HEADER` to the header your ingress always replaces
   with the actual client IP and block direct access to the origin. With no
   trusted header configured, Better Auth uses a shared endpoint limit in
   production. Keep request bodies and query strings out of auth logs.
   Password setup links use a one-time token in the query string.

5. Start only the updated app and restore traffic. Verify that the scoped role
   can read published listings, an invited officer can sign in and update a
   test listing, and an admin can grant and revoke editor access. Verify a
   real invited SJSU Workspace account and a reset-email delivery using the
   deployed OAuth and mail configuration.

Admins grant access to individual `@sjsu.edu` addresses or the exact address
`rcc.sjsu@gmail.com`, then share the dashboard's `/sign-in` page. Invited editors can
continue with Google or request a setup link and choose a password. To use both
methods, connect Google or set up password sign-in from the same dashboard
account. Admins can revoke editor access on the dashboard. Admin role changes
are made through Postgres.

Editors can save a draft or publish directly from the listing editor.
Events move to the past schedule after they pass, and the upcoming list shows events
through their final day. Opportunities with deadlines stay visible through
the deadline. Both use Pacific calendar dates.

To run the officer security checks with synthetic data, use Bun and point
`RCC_EMBEDDED_POSTGRES_PATH` at the entry file of an `embedded-postgres`
installation outside the app. The script creates a disposable database and
uses synthetic Google and email responses.

```sh
RCC_EMBEDDED_POSTGRES_PATH=/absolute/path/to/embedded-postgres/dist/index.js \
  bun run scripts/test-officer-security.ts
```
