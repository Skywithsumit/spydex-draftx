"use client";
import { initials } from "@/lib/store";

/** User avatar: the profile photo when one exists, otherwise the colour
 * initials — the same look as before. Uses a plain <img> for user photos
 * (not next/image) so no remote-domain config is needed for Storage URLs
 * or local data URLs. */
export default function UserAvatar({
  name, color, avatarUrl, size = 40, rounded = "rounded-full", className = "",
}: {
  name: string; color: string; avatarUrl?: string | null; size?: number;
  rounded?: string; className?: string;
}) {
  if (avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt={`${name}'s profile photo`}
        width={size}
        height={size}
        className={`${rounded} shrink-0 object-cover ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className={`${rounded} flex shrink-0 items-center justify-center font-black ${className}`}
      style={{ width: size, height: size, background: color, fontSize: Math.max(10, size * 0.32) }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
