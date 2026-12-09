"use client";

import { Crown, Users } from "lucide-react";
import { G } from "@/lib/game-ui-tokens";

export type LobbyPlayer = {
  id: string;
  name: string;
  /** Hex colour for the initials avatar circle + ring (e.g. "#8B5CF6"). */
  avatarColor?: string;
  /** Optional photo URL — initials circle is used when absent. */
  avatarUrl?: string;
  isHost?: boolean;
  /** Online presence. true = green "Online" pill, false = grey "Offline"
   * pill, undefined = no pill (presence unknown — e.g. a live room with
   * no presence channel yet; never guess). */
  isOnline?: boolean;
  isYou?: boolean;
  /** Extra line under the name, e.g. a role or status. */
  subtitle?: string;
};

export type LobbyPlayersProps = {
  players: LobbyPlayer[];
  maxPlayers: number;
  title?: string;
};

/** Two-or-more-letter initials for an initials avatar. No character art. */
function initials(name: string): string {
  const parts = name.trim().split(/[\s\-_]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Lobby player card matching the reference: "Players (n/max)" header,
 * green "Lobby Active" pill once 2+ players are in, one row per player
 * (initials avatar, gold crown for the host, Online/Offline pill).
 * Renders exactly the players passed — no fake filler rows. */
export default function LobbyPlayers({ players, maxPlayers, title = "Players" }: LobbyPlayersProps) {
  const active = players.length >= 2;

  return (
    <section className={`${G.panel} p-5`} aria-label="Lobby players">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Users className="text-violet" size={28} />
          <div>
            <h2 className="text-2xl font-extrabold leading-none text-white">
              {title}{" "}
              <span className="text-violet">
                ({players.length}/{maxPlayers})
              </span>
            </h2>
            <p className="mt-1 text-sm text-fog">
              {active ? "Your lobby is ready!" : "Waiting for players to join…"}
            </p>
          </div>
        </div>
        {active ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-[#22C55E]/50 bg-[#22C55E]/10 px-3 py-1.5 text-sm font-bold text-leaf">
            <span className="h-2.5 w-2.5 rounded-full bg-[#22C55E] shadow-[0_0_8px_rgba(34,197,94,0.9)]" />
            Lobby Active
          </span>
        ) : (
          <span className="inline-flex items-center gap-2 rounded-full border border-[#9AA3C7]/40 bg-white/5 px-3 py-1.5 text-sm font-bold text-fog">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#9AA3C7]" />
            Waiting for players…
          </span>
        )}
      </div>

      {players.length === 0 ? (
        <p className="mt-5 rounded-xl border border-dashed border-[#A855F7]/40 bg-[#0B0B1E]/60 px-4 py-6 text-center text-sm text-fog">
          No players yet.
        </p>
      ) : (
        <ul className="mt-5 space-y-3">
          {players.map((player) => {
            const color = player.avatarColor ?? "#8B5CF6";
            const online = player.isOnline === true;
            return (
              <li
                key={player.id}
                className={
                  player.isHost
                    ? "flex items-center gap-3 rounded-xl border border-[#F59E0B]/60 bg-gradient-to-r from-[#F59E0B]/10 via-[#151528] to-[#A855F7]/10 px-4 py-3 shadow-[0_0_20px_rgba(245,158,11,0.15)]"
                    : "flex items-center gap-3 rounded-xl border border-[#A855F7]/30 bg-[#1A1A35]/80 px-4 py-3"
                }
              >
                <span className="relative shrink-0">
                  {player.isHost && (
                    <Crown
                      size={18}
                      className="absolute -left-1.5 -top-2.5 z-10 rotate-[-20deg] fill-[#F59E0B] text-amber drop-shadow-[0_0_6px_rgba(245,158,11,0.8)]"
                      aria-label="Host"
                    />
                  )}
                  {player.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={player.avatarUrl}
                      alt=""
                      width={44}
                      height={44}
                      className="h-11 w-11 rounded-full object-cover"
                      style={{ boxShadow: `0 0 0 2px ${color}` }}
                    />
                  ) : (
                    <span
                      className="flex h-11 w-11 items-center justify-center rounded-full text-sm font-extrabold text-white"
                      style={{ backgroundColor: color, boxShadow: `0 0 0 2px ${color}, 0 0 16px ${color}66` }}
                      aria-hidden="true"
                    >
                      {initials(player.name)}
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-bold text-white">
                      {player.name}
                      {player.isYou ? " (You)" : ""}
                    </span>
                    {player.isHost && (
                      <span className={G.badgeHost}>
                        <Crown size={11} className="mr-1" />
                        Host
                      </span>
                    )}
                  </span>
                  {player.subtitle ? <span className="mt-0.5 block truncate text-xs text-fog">{player.subtitle}</span> : null}
                </span>
                {online ? (
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#22C55E]/50 bg-[#22C55E]/10 px-3 py-1 text-xs font-bold text-leaf">
                    <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                    Online
                  </span>
                ) : player.isOnline === false ? (
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#9AA3C7]/40 bg-white/5 px-3 py-1 text-xs font-bold text-fog">
                    <span className="h-2 w-2 rounded-full bg-[#9AA3C7]" />
                    Offline
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
