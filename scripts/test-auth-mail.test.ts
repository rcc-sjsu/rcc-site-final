// @ts-expect-error Bun provides this test module at runtime.
import { afterEach, describe, expect, test } from 'bun:test';

const originalEnvironment = {
  NODE_ENV: process.env.NODE_ENV,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  RCC_AUTH_EMAIL_FROM: process.env.RCC_AUTH_EMAIL_FROM,
};

function setEnvironment(nodeEnv: string | undefined, apiKey: string | undefined, from: string | undefined) {
  const env = process.env as Record<string, string | undefined>;
  if (nodeEnv === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = nodeEnv;
  if (apiKey === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = apiKey;
  if (from === undefined) delete process.env.RCC_AUTH_EMAIL_FROM;
  else process.env.RCC_AUTH_EMAIL_FROM = from;
}

afterEach(() => {
  setEnvironment(
    originalEnvironment.NODE_ENV,
    originalEnvironment.RESEND_API_KEY,
    originalEnvironment.RCC_AUTH_EMAIL_FROM
  );
});

describe('officer auth email delivery', () => {
  test('selects resend when both settings are present', async () => {
    setEnvironment('development', 'key', 'auth@example.com');
    const mail = await import('../lib/officers/auth-mail');
    expect(mail.emailDeliveryMode()).toBe('resend');
    expect(mail.emailDeliveryAvailable()).toBe(true);
  });

  test('selects dev-console in non-production when either setting is missing', async () => {
    const mail = await import('../lib/officers/auth-mail');
    for (const [key, from] of [
      [undefined, undefined],
      ['key', undefined],
      [undefined, 'auth@example.com'],
    ]) {
      setEnvironment('development', key, from);
      expect(mail.emailDeliveryMode()).toBe('dev-console');
      expect(mail.emailDeliveryAvailable()).toBe(true);
    }
  });

  test('production never selects dev-console', async () => {
    const mail = await import('../lib/officers/auth-mail');
    setEnvironment('production', undefined, undefined);
    expect(mail.emailDeliveryMode()).toBe('off');
    expect(mail.emailDeliveryAvailable()).toBe(false);
    setEnvironment('production', 'key', undefined);
    expect(mail.emailDeliveryMode()).toBe('off');
    setEnvironment('production', 'key', 'auth@example.com');
    expect(mail.emailDeliveryMode()).toBe('resend');
  });

  test('dev-console log masks the recipient local part', async () => {
    // @ts-expect-error Bun provides this test module at runtime.
    const { mock } = await import('bun:test');
    mock.module('../lib/officers/db', () => ({ editorRole: async () => 'editor' }));
    const mail = await import('../lib/officers/auth-mail');
    setEnvironment('development', undefined, undefined);
    const info = mock(() => {});
    const oldInfo = console.info;
    console.info = info;
    try {
      await mail.queueOfficerAuthEmail({
        email: 'private.person@sjsu.edu',
        secret: 'test-only-secret',
        kind: 'reset',
        siteUrl: 'http://localhost',
        url: 'http://localhost/reset?token=test-token',
      });
      expect(info).toHaveBeenCalledTimes(1);
      expect(info.mock.calls[0]?.[0]).toBe(
        '[rcc-auth dev email] ***@sjsu.edu Reset your RCC officer password http://localhost/reset?token=test-token'
      );
      expect(String(info.mock.calls[0]?.[0])).not.toContain('private.person');
    } finally {
      console.info = oldInfo;
    }
  });
});
