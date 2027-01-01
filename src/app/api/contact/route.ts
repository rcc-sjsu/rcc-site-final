import { NextResponse } from 'next/server';

import { contactFormSchema } from '@/lib/contact';
import { CONTACT_WINDOW_SECONDS, takeContactQuota } from '@/lib/contact-rate-limit';
import { readBodyWithLimit, RequestBodyError } from '@/lib/request-body';

const CONTACT_MAX_BODY_BYTES = 16 * 1024;
const CONTACT_UPSTREAM_TIMEOUT_MS = 10_000;

export async function POST(request: Request) {
  const scriptUrl = process.env.GOOGLE_SCRIPT_URL;
  const scriptSecret = process.env.GOOGLE_SCRIPT_SECRET;

  if (!scriptUrl || !scriptSecret) {
    console.error('Contact email is missing required environment variables.');
    return NextResponse.json({ error: 'Contact email is not configured.' }, { status: 503 });
  }

  let body: unknown;

  try {
    const raw = await readBodyWithLimit(request, CONTACT_MAX_BODY_BYTES);
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch (error) {
    if (error instanceof RequestBodyError && error.status === 413) {
      return NextResponse.json({ error: 'The message is too large.' }, { status: 413 });
    }
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const result = contactFormSchema.safeParse(body);

  if (!result.success) {
    return NextResponse.json({ error: 'Please check the form and try again.' }, { status: 400 });
  }

  const { fullName, email, subject, message, website } = result.data;

  // Bots commonly fill hidden fields. Return success without sending so they do not retry.
  if (website) {
    return NextResponse.json({ ok: true });
  }

  try {
    if (!(await takeContactQuota(request.headers))) {
      return NextResponse.json(
        { error: 'Too many messages. Try again in a few minutes.' },
        { status: 429, headers: { 'Retry-After': String(CONTACT_WINDOW_SECONDS) } }
      );
    }
  } catch {
    console.error('Contact email rate limit is unavailable.');
    return NextResponse.json({ error: 'Contact email is temporarily unavailable.' }, { status: 503 });
  }

  try {
    const response = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: scriptSecret, fullName, email, subject, message }),
      cache: 'no-store',
      redirect: 'follow',
      signal: AbortSignal.timeout(CONTACT_UPSTREAM_TIMEOUT_MS),
    });

    const responseText = await response.text();
    let responseBody: unknown;

    try {
      responseBody = JSON.parse(responseText);
    } catch {
      // The body can echo the submission; log only the status.
      console.error('Google Apps Script returned a non-JSON response.', response.status);
      return NextResponse.json({ error: 'We could not send your message. Please try again.' }, { status: 502 });
    }

    const succeeded =
      response.ok &&
      typeof responseBody === 'object' &&
      responseBody !== null &&
      'ok' in responseBody &&
      responseBody.ok === true;

    if (!succeeded) {
      console.error('Google Apps Script failed to send contact email.', response.status);
      return NextResponse.json({ error: 'We could not send your message. Please try again.' }, { status: 502 });
    }
  } catch (error) {
    console.error('Google Apps Script request failed.', error instanceof Error ? error.name : 'unknown error');
    return NextResponse.json({ error: 'We could not send your message. Please try again.' }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
