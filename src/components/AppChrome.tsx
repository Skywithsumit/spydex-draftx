"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import MinimalFooter from "@/components/MinimalFooter";
import { isEntered } from "@/lib/entered";

// App chrome switch for the minimalist overhaul: the clean landing ("/"
// before Play) gets NO navbar and the minimal link-free footer; every
// other view — "/" after Play, plus all other routes — gets the full
// Navbar + full Footer. Navbar/Footer internals are untouched.
export default function AppChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // Start un-entered (matching the server render) and sync from
  // sessionStorage in the effect below. Reading sessionStorage in the
  // initialiser would hydrate-mismatch: the server always renders
  // un-entered, but an entered tab's client would render the full app.
  const [entered, setEntered] = useState<boolean>(false);

  useEffect(() => {
    const sync = () => setEntered(isEntered());
    sync();
    window.addEventListener("sdx-entered-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("sdx-entered-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const isLanding = pathname === "/";
  const showMinimal = isLanding && !entered;
  return (
    <>
      {!showMinimal && <Navbar />}
      <main className="flex-1">{children}</main>
      {showMinimal ? <MinimalFooter /> : <Footer />}
    </>
  );
}
