"use client";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

// App chrome: every view — "/" included — gets the full Navbar + full
// Footer. The minimalist landing (no navbar, minimal footer) was removed
// 2026-12-09 (Sumit: the site opens directly on the home page), so
// there is no chrome switch any more.
export default function AppChrome({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Navbar />
      {/* pt-66px offsets the fixed navbar (64px bar + 2px gradient strip)
          so page content never hides underneath it. */}
      <main className="flex-1 pt-[66px]">{children}</main>
      <Footer />
    </>
  );
}
