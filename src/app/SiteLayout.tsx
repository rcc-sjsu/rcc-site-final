import { Analytics } from '@vercel/analytics/next';
import Header from '@/components/header/Header';
import Footer from '@/components/footer/Footer';
import AskRcc from '@/components/AskRcc/AskRcc';
import SmoothScroll from '@/components/SmoothScroll';
import { Toaster } from '@/components/ui/sonner';
import styles from './page.module.css';

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* before the page, so it is listening before any page effect shows a toast on load */}
      <Toaster />
      <Header />
      <main className={styles.pageContent}>{children}</main>
      <Footer />
      <AskRcc />
      <SmoothScroll />
      <Analytics />
    </>
  );
}
