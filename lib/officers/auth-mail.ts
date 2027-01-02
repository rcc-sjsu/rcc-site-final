import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { after } from 'next/server';
import { editorRole, officerDatabase } from './db';
import { normalizeOfficerEmail } from './email';
import { INLINE_EMAIL_IMAGES, renderOfficerEmail, type OfficerEmailKind } from './email-templates';
import { emailCooldowns } from './schema';

export function emailDeliveryMode(): 'resend' | 'dev-console' | 'off' {
  if (process.env.RESEND_API_KEY && process.env.RCC_AUTH_EMAIL_FROM) return 'resend';
  return process.env.NODE_ENV !== 'production' ? 'dev-console' : 'off';
}

export function emailDeliveryAvailable(): boolean {
  return emailDeliveryMode() !== 'off';
}

/** The keyed, non-reversible cooldown key for a recipient address. */
export function emailCooldownKey(email: string, secret: string) {
  return createHmac('sha256', secret).update('rcc-auth-email:').update(email).digest('hex');
}

async function reserveEmailDelivery(email: string, secret: string) {
  const recipient = emailCooldownKey(email, secret);
  const availableAt = sql`statement_timestamp() + interval '60 seconds'`;
  const [reservation] = await officerDatabase()
    .insert(emailCooldowns)
    .values({ recipient, availableAt })
    .onConflictDoUpdate({
      target: emailCooldowns.recipient,
      set: { availableAt },
      setWhere: sql`${emailCooldowns.availableAt} <= statement_timestamp()`,
    })
    .returning({ recipient: emailCooldowns.recipient });

  return Boolean(reservation);
}

export async function queueOfficerAuthEmail({
  email,
  secret,
  kind,
  url,
  siteUrl,
  expiresAt,
  eligible,
}: {
  email: string;
  secret: string;
  /** which designed template to send (lib/officers/email-templates.ts) */
  kind: OfficerEmailKind | ((email: string) => Promise<OfficerEmailKind>);
  url: string;
  /** public site origin, used for the email's images and sign-in link */
  siteUrl: string;
  /** when the link stops working, shown in setup and invitation emails */
  expiresAt?: Date;
  eligible?: (email: string) => Promise<boolean>;
}) {
  const deliver = async () => {
    try {
      const recipient = normalizeOfficerEmail(email);
      const mode = emailDeliveryMode();
      if (mode === 'off') return;
      const role = await editorRole(recipient);
      if (!role) return;
      if (eligible && !(await eligible(recipient))) return;
      const template = typeof kind === 'function' ? await kind(recipient) : kind;
      const message = renderOfficerEmail({ kind: template, url, siteUrl, role, expiresAt });
      if (mode === 'dev-console') {
        const domain = recipient.split('@')[1] ?? 'invalid';
        console.info(`[rcc-auth dev email] ***@${domain} ${message.subject} ${url}`);
        return;
      }
      const apiKey = process.env.RESEND_API_KEY;
      const from = process.env.RCC_AUTH_EMAIL_FROM;
      if (!apiKey || !from) return;
      if (!(await reserveEmailDelivery(recipient, secret))) return;

      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [recipient],
          subject: message.subject,
          html: message.html,
          text: message.text,
          // The painted header and meadow travel with the message (cid:), so
          // they show in every inbox wherever the site is running.
          attachments: INLINE_EMAIL_IMAGES,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) console.error('Officer authentication email delivery failed.');
    } catch {
      // Suppress delivery and database details, including auth URLs, from
      // responses and logs.
      console.error('Officer authentication email delivery failed.');
    }
  };

  try {
    after(deliver);
  } catch {
    // Standalone auth handlers have no Next.js request lifecycle.
    await deliver();
  }
}
