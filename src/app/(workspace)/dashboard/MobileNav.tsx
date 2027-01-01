'use client';

import { useState } from 'react';
import { Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

/** Phone/tablet navigation: a menu button that opens the sidebar as a drawer. */
export default function MobileNav({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={<Button type="button" variant="ws-ghost" size="ws-icon" aria-label="Open workspace navigation" />}
      >
        <Menu aria-hidden className="size-5" />
      </SheetTrigger>
      <SheetContent
        data-workspace=""
        className="bg-ws-sidebar"
        onClick={(event) => {
          // close after picking a destination (the dashboard re-renders in place, so state would persist)
          if ((event.target as HTMLElement).closest('a[href]')) setOpen(false);
        }}
      >
        <SheetTitle className="sr-only">Workspace navigation</SheetTitle>
        {children}
      </SheetContent>
    </Sheet>
  );
}
