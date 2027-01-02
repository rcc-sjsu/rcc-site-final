import { siteHref } from '@/lib/officers/dashboard-url';
import Image from 'next/image';
import { ArrowLeft } from 'lucide-react';
import { LinkButton } from '@/components/ui/button';

/** Centered card layout shared by the officer sign-in and password screens. */
export default function AuthShell({
  title,
  description,
  back = { href: siteHref('/'), label: 'Website home' },
  headerAction,
  icon,
  footer,
  children,
}: {
  /** omit when the content renders its own h1 (e.g. sign-in, whose heading follows the active mode) */
  title?: string;
  description?: React.ReactNode;
  back?: { href: string; label: string };
  /** replaces the back link, e.g. a sign-out button on a screen that must be finished first */
  headerAction?: React.ReactNode;
  icon?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-svh flex-col bg-ws-canvas">
      <header className="flex h-14 items-center px-2 sm:px-4">
        {headerAction ?? (
          <LinkButton href={back.href} variant="ws-ghost" size="ws">
            <ArrowLeft aria-hidden /> {back.label}
          </LinkButton>
        )}
      </header>

      <main className="flex flex-1 flex-col items-center px-4 pt-6 pb-16 sm:justify-center sm:pt-0">
        <div className="ws-panel w-full max-w-[380px] px-5 py-6 sm:px-7 sm:py-8">
          <div className="mb-6 grid justify-items-center gap-3 text-center">
            {icon ?? (
              <Image
                src="/rcc-logo-transparent.png"
                alt=""
                width={36}
                height={36}
                className="rounded-[var(--ws-radius)] border border-ws-border bg-white"
              />
            )}
            {title && (
              <div className="grid gap-1">
                <h1 className="text-xl leading-7 font-semibold tracking-tight text-ws-text">{title}</h1>
                {description && <p className="text-[13px] leading-5 text-ws-muted">{description}</p>}
              </div>
            )}
          </div>
          {children}
        </div>
        {footer && <p className="mt-4 max-w-[380px] text-center text-xs leading-4 text-ws-muted">{footer}</p>}
      </main>
    </div>
  );
}
