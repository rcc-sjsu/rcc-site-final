import type { Metadata } from 'next';
import { Toaster } from '@/components/ui/sonner';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/** Officer workspace + auth screens. `data-workspace` opts this subtree into the product UI tokens in globals.css. */
export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-workspace="" className="min-h-svh grow bg-ws-surface text-ws-text antialiased">
      {/* before the page, so it is listening before any page effect shows a toast on load */}
      <Toaster variant="workspace" />
      {children}
    </div>
  );
}
