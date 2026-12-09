"use client";
import { usePathname } from "next/navigation";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

// App chrome: every view — "/" included — gets the full Navbar + full
// Footer. The minimalist landing (no navbar, minimal footer) was removed
// 2026-12-09 (Sumit: the site opens directly on the home page), so
// there is no chrome switch any more — except the Battle Room Lobby:
// the supplied lobby design carries its own topbar (back + logo +
// share/settings/leave), so rendering the global Navbar above it would
// show two headers. On /room/* the lobby topbar is the sole header and
// the pt-[66px] navbar offset is dropped; the supplied anime footer
// (LobbyFooter, exact mode) renders at the bottom of the room page
// itself, so the global Footer is hidden there too to avoid duplication.
// Every other route is unchanged.
export default function AppChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isRoom = pathname?.startsWith("/room/") ?? false;
  return (
    <>
      {!isRoom && <Navbar />}
      {/* pt-66px offsets the fixed navbar (64px bar + 2px gradient strip)
          so page content never hides underneath it. Room pages have no
          navbar, so they need no offset. */}
      <main className={`flex-1 ${isRoom ? "" : "pt-[66px]"}`}>{children}</main>
      {!isRoom && <Footer />}
    </>
  );
}
