'use client';

import { useState } from 'react';
import { InlineAlert, type AlertTone } from '@/components/workspace/InlineAlert';

/**
 * One-time notice driven by a query flag (?updated=…, ?connected=…). Dismissing it also drops the flag
 * from the URL so a refresh doesn't bring it back.
 */
export default function DismissibleNotice({
  tone,
  children,
  clearParams,
  className,
}: {
  tone: AlertTone;
  children: React.ReactNode;
  clearParams: string[];
  className?: string;
}) {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;

  return (
    <InlineAlert
      tone={tone}
      className={className}
      onDismiss={() => {
        setVisible(false);
        const url = new URL(window.location.href);
        clearParams.forEach((param) => url.searchParams.delete(param));
        window.history.replaceState(window.history.state, '', url.pathname + url.search);
      }}
    >
      {children}
    </InlineAlert>
  );
}
