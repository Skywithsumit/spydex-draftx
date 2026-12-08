import type { Metadata } from "next";
import { Sora, Inter, Rajdhani } from "next/font/google";
import "./globals.css";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

// Premium AAA gaming type system: Sora for headings, Inter for body text,
// Rajdhani for ratings, countdowns and numerical values.
const sora = Sora({ variable: "--font-sora", subsets: ["latin"], weight: ["600", "700", "800"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], weight: ["400", "500", "600", "700"] });
const rajdhani = Rajdhani({ variable: "--font-rajdhani", subsets: ["latin"], weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  title: "SPYDEX DRAFTX — Draft Your Legends. Dominate the Multiverse.",
  description: "Create rooms, draft legendary anime characters, build your ultimate team and compete in simulated anime battles. Free points-based play — no cash, no betting.",
  openGraph: { title: "SPYDEX DRAFTX", description: "Draft Your Legends. Dominate the Multiverse.", type: "website" },
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sora.variable} ${inter.variable} ${rajdhani.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-[#080810] text-[#F8FAFC]">
        <Navbar />
        <main className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
