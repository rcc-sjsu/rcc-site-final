'use client';

import { createAuthClient } from 'better-auth/react';

import { magicLinkClient } from 'better-auth/client/plugins';

export const officerAuthClient = createAuthClient({ plugins: [magicLinkClient()] });
