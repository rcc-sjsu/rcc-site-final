import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import type { EventData } from '@/app/(public)/events/data/Events';

const timestampWithZone = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable('rcc_auth_user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('emailVerified').notNull(),
  image: text('image'),
  createdAt: timestampWithZone('createdAt').notNull(),
  updatedAt: timestampWithZone('updatedAt').notNull(),
});

export const sessions = pgTable(
  'rcc_auth_session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestampWithZone('expiresAt').notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestampWithZone('createdAt').notNull(),
    updatedAt: timestampWithZone('updatedAt').notNull(),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (table) => [index().on(table.userId)]
);

export const accounts = pgTable(
  'rcc_auth_account',
  {
    id: text('id').primaryKey(),
    accountId: text('accountId').notNull(),
    providerId: text('providerId').notNull(),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text('accessToken'),
    refreshToken: text('refreshToken'),
    idToken: text('idToken'),
    accessTokenExpiresAt: timestampWithZone('accessTokenExpiresAt'),
    refreshTokenExpiresAt: timestampWithZone('refreshTokenExpiresAt'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestampWithZone('createdAt').notNull(),
    updatedAt: timestampWithZone('updatedAt').notNull(),
  },
  (table) => [index().on(table.userId), unique().on(table.providerId, table.accountId)]
);

export const verifications = pgTable(
  'rcc_auth_verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestampWithZone('expiresAt').notNull(),
    createdAt: timestampWithZone('createdAt').notNull(),
    updatedAt: timestampWithZone('updatedAt').notNull(),
  },
  (table) => [index().on(table.identifier)]
);

export const emailCooldowns = pgTable('rcc_auth_email_cooldown', {
  recipient: text('recipient').primaryKey(),
  availableAt: timestampWithZone('available_at').notNull(),
});

export const rateLimits = pgTable('rcc_auth_rate_limit', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('lastRequest', { mode: 'number' }).notNull(),
});

export const authSchema = {
  user: users,
  session: sessions,
  account: accounts,
  verification: verifications,
  rateLimit: rateLimits,
};

export const editors = pgTable(
  'rcc_editors',
  {
    email: text('email').primaryKey(),
    role: text('role', { enum: ['admin', 'editor', 'visitor'] })
      .notNull()
      .default('editor'),
  },
  (table) => [
    check(
      'rcc_editors_valid_email',
      sql`${table.email} = lower(btrim(${table.email})) and char_length(${table.email}) <= 254 and ${table.email} ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+[.][^@[:space:][:cntrl:].]+$'`
    ),
    check(
      'rcc_editors_protected_admins',
      sql`${table.email} not in ('om.shah@sjsu.edu', 'rcc.sjsu@gmail.com') or ${table.role} = 'admin'`
    ),
  ]
);

export const listings = pgTable('rcc_listings', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  kind: text('kind', { enum: ['event', 'opportunity'] }).notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  start_date: date('start_date', { mode: 'string' }),
  end_date: date('end_date', { mode: 'string' }),
  time_label: text('time_label').notNull().default(''),
  location: text('location').notNull().default(''),
  link: text('link').notNull().default(''),
  image_url: text('image_url').notNull().default(''),
  published: boolean('published').notNull().default(false),
  event_details: jsonb('event_details')
    .$type<Partial<Pick<EventData, 'id' | 'kind' | 'team' | 'partners' | 'highlights' | 'zoomURL' | 'tentative'>>>()
    .notNull()
    .default({}),
});
