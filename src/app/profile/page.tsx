"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";

/** /profile with no id (defect 6 side-finding: it used to 404). A signed-in
 * player goes to their own profile, by username so the URL is shareable;
 * anyone else goes to /login. */
export default function ProfileIndexPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  useEffect(() => {
    if (loading) return;
    if (user) router.replace(`/profile/${encodeURIComponent(user.username)}`);
    else router.replace("/login");
  }, [router, user, loading]);
  return <p className="text-center py-20 text-[#9CA3AF]">Loading profile…</p>;
}
