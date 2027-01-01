import { and, eq, isNotNull, or } from 'drizzle-orm';
import { officerDatabase } from './db';
import { accounts } from './schema';

export type SignInMethod = 'google' | 'password';
export type SignInMethods = { google: boolean; password: boolean };

export function canDisconnectSignInMethod(methods: SignInMethods, target: SignInMethod) {
  if (!methods[target]) return { allowed: false as const, reason: 'not_found' as const };
  const other: SignInMethod = target === 'google' ? 'password' : 'google';
  if (!methods[other]) return { allowed: false as const, reason: 'last_method' as const };
  return { allowed: true as const };
}

export async function officerSignInMethods(userId: string): Promise<SignInMethods> {
  const linked = await officerDatabase()
    .select({ provider: accounts.providerId })
    .from(accounts)
    .where(
      and(
        eq(accounts.userId, userId),
        or(eq(accounts.providerId, 'google'), and(eq(accounts.providerId, 'credential'), isNotNull(accounts.password)))
      )
    );

  return {
    google: linked.some(({ provider }) => provider === 'google'),
    password: linked.some(({ provider }) => provider === 'credential'),
  };
}
