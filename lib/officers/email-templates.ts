import { dashboardOrigin } from './dashboard-url';
import type { OfficerRole } from './email';
import { EMAIL_IMAGES } from './email-assets';

/**
 * Officer auth emails (sent through Resend). One layout in the home page's
 * painted style: the campus tower banner, warm cream paper, a dark pill
 * button, and the meadow strip that grounds the site footer. Table layout
 * and inline styles so it renders in Gmail, Outlook and Apple Mail; every
 * message also has a plain-text part.
 */
export type OfficerEmailKind = 'invite' | 'setup' | 'reset' | 'verify';

export type OfficerEmail = { subject: string; html: string; text: string };

const ROLE_DESCRIPTIONS: Record<OfficerRole, string> = {
  admin: 'publish listings and manage who has access',
  editor: 'draft, edit and publish events, opportunities and ambassadors',
};

const COLORS = {
  paper: '#efece4',
  card: '#fbfaf6',
  ink: '#1f2a37',
  muted: '#5b6472',
  line: '#e2ddd0',
  button: '#0d2440',
  accent: '#d6428a',
};

const FONT = "'Nunito Sans', 'Segoe UI', -apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif";

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
}

const EXPIRY_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});

/**
 * “in 15 minutes” for short-lived links, otherwise the date and time in
 * campus time (“on Friday, January 8, 3:00 PM PST”).
 */
export function linkExpiryText(expiresAt: Date | undefined, now = Date.now()) {
  if (!expiresAt) return 'in 15 minutes';
  const minutes = Math.round((expiresAt.getTime() - now) / 60_000);
  if (minutes <= 60) return `in ${Math.max(minutes, 1)} minute${minutes === 1 ? '' : 's'}`;
  return `on ${EXPIRY_FORMAT.format(expiresAt)}`;
}

type Content = {
  subject: string;
  preheader: string;
  eyebrow: string;
  heading: string;
  paragraphs: string[];
  button: string;
  note: string;
};

function content(kind: OfficerEmailKind, role: OfficerRole | undefined, expiresAt?: Date): Content {
  const expires = linkExpiryText(expiresAt);
  switch (kind) {
    case 'invite': {
      const roleName = role ? role.charAt(0).toUpperCase() + role.slice(1) : 'Officer';
      return {
        subject: 'You’re invited to the RCC officer workspace',
        preheader: `You’ve been added as an ${roleName}. Set up your sign-in in one step.`,
        eyebrow: 'Officer invitation',
        heading: 'Welcome to the RCC workspace',
        paragraphs: [
          `An RCC admin added you to the officer workspace as an <strong>${escapeHtml(roleName)}</strong>${role ? `, so you can ${ROLE_DESCRIPTIONS[role]}` : ''}.`,
          'Use the button below to set up your account: choose a password, or continue with the Google account for this address. You’ll need one of them before you can open the workspace.',
        ],
        button: 'Set up my account',
        note: `This link works once and expires ${expires}. If it has expired, ask an RCC admin to resend your invitation, or open the sign-in page and choose “First time? Set up your account”.`,
      };
    }
    case 'setup':
      return {
        subject: 'Set up your RCC officer password',
        preheader: 'Your one-time link to finish setting up your officer sign-in.',
        eyebrow: 'Account setup',
        heading: 'Finish setting up your sign-in',
        paragraphs: [
          'Here’s the link you asked for. It takes you to choose a password, or to continue with the Google account for this address.',
        ],
        button: 'Set up my sign-in',
        note: `This link works once and expires ${expires}. If you didn’t ask for it, you can ignore this email.`,
      };
    case 'reset':
      return {
        subject: 'Reset your RCC officer password',
        preheader: 'Choose a new password for the RCC officer workspace.',
        eyebrow: 'Password reset',
        heading: 'Choose a new password',
        paragraphs: [
          'Someone (hopefully you) asked to reset the password for your RCC officer account. Use the button below to choose a new one. You’ll be signed out everywhere else.',
        ],
        button: 'Reset my password',
        note: 'This link works once and expires in 15 minutes. If you didn’t ask for a reset, ignore this email: your password stays the same.',
      };
    case 'verify':
      return {
        subject: 'Verify your RCC officer email',
        preheader: 'Confirm this address to finish signing in.',
        eyebrow: 'Email check',
        heading: 'Confirm your email address',
        paragraphs: ['Confirm this is your address to finish signing in to the RCC officer workspace.'],
        button: 'Verify my email',
        note: 'This link expires in 30 minutes. If you didn’t try to sign in, you can ignore this email.',
      };
  }
}

export function renderOfficerEmail({
  kind,
  url,
  siteUrl,
  role,
  expiresAt,
  images = 'inline',
}: {
  kind: OfficerEmailKind;
  /** the action link (setup, reset or verify) */
  url: string;
  /** public site origin, for images and the sign-in page */
  siteUrl: string;
  role?: OfficerRole;
  /** when an invitation or setup link stops working */
  expiresAt?: Date;
  /**
   * 'inline' (what Resend sends): images are cid: attachments from
   * INLINE_EMAIL_IMAGES, so they show in every inbox regardless of where the
   * site runs. 'url': load them from the site (browser previews).
   */
  images?: 'inline' | 'url';
}): OfficerEmail {
  const c = content(kind, role, expiresAt);
  const origin = new URL(siteUrl).origin;
  const image = (name: 'header' | 'meadow') =>
    images === 'inline' ? `cid:${EMAIL_IMAGES[name].contentId}` : `${escapeHtml(origin)}/email/${name}.jpg`;
  // the dashboard's own host (NEXT_PUBLIC_RCC_DASHBOARD_URL)
  const signIn = new URL('/sign-in', dashboardOrigin ?? origin).href;
  const href = escapeHtml(url);

  const text = [
    c.heading,
    '',
    ...c.paragraphs.map((p) => p.replace(/<[^>]+>/g, '')),
    '',
    `${c.button}: ${url}`,
    '',
    c.note,
    '',
    `Officer sign-in: ${signIn}`,
    '',
    '— Responsible Computing Club at San José State',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(c.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.paper};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(c.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.paper};">
<tr><td align="center" style="padding:32px 16px 0;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
    <tr><td style="padding:0 4px 16px;font-family:${FONT};font-size:14px;font-weight:700;letter-spacing:0.02em;color:${COLORS.ink};">
      <a href="${escapeHtml(origin)}" style="color:${COLORS.ink};text-decoration:none;">Responsible Computing Club</a>
      <span style="color:${COLORS.muted};font-weight:600;">&nbsp;·&nbsp;Officer workspace</span>
    </td></tr>
    <tr><td style="background:${COLORS.card};border:1px solid ${COLORS.line};border-radius:20px;overflow:hidden;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="line-height:0;font-size:0;">
          <img src="${image('header')}" width="600" alt="Painted San José State tower under jacaranda blossoms" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:20px 20px 0 0;background:#8fbde9;">
        </td></tr>
        <tr><td style="padding:36px 40px 8px;font-family:${FONT};">
          <p style="margin:0 0 10px;font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${COLORS.accent};">${escapeHtml(c.eyebrow)}</p>
          <h1 style="margin:0 0 18px;font-size:28px;line-height:1.2;font-weight:700;letter-spacing:-0.02em;color:${COLORS.ink};">${escapeHtml(c.heading)}</h1>
          ${c.paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${COLORS.ink};">${p}</p>`).join('\n          ')}
        </td></tr>
        <tr><td style="padding:12px 40px 8px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
            <td style="border-radius:12px;background:${COLORS.button};">
              <a href="${href}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${escapeHtml(c.button)}&nbsp;&rarr;</a>
            </td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:20px 40px 32px;font-family:${FONT};">
          <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:${COLORS.muted};">${escapeHtml(c.note)}</p>
          <p style="margin:0;font-size:13px;line-height:1.6;color:${COLORS.muted};">Button not working? Paste this link into your browser:<br><a href="${href}" style="color:${COLORS.button};word-break:break-all;">${href}</a></p>
        </td></tr>
        <tr><td style="line-height:0;font-size:0;">
          <img src="${image('meadow')}" width="600" alt="" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:0 0 20px 20px;background:#9cc46a;">
        </td></tr>
      </table>
    </td></tr>
    <tr><td style="padding:20px 8px 36px;font-family:${FONT};font-size:12px;line-height:1.6;color:${COLORS.muted};text-align:center;">
      With great tech comes <span style="color:${COLORS.accent};font-weight:700;">great responsibility.</span><br>
      Responsible Computing Club at San José State · <a href="${escapeHtml(signIn)}" style="color:${COLORS.muted};">Officer sign-in</a>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

  return { subject: c.subject, html, text };
}

/** Inline image attachments for Resend, matching the cid: references above. */
export const INLINE_EMAIL_IMAGES = Object.values(EMAIL_IMAGES).map((image) => ({
  filename: image.filename,
  content: image.base64,
  content_type: 'image/jpeg',
  content_id: image.contentId,
}));
