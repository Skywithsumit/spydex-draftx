// Auction abilities + cosmetic interactions — PRESENTATION ONLY.
// Renders the six buttons from src/lib/auction-abilities.ts. In Classic
// (and Ranked) every button is DISABLED with a visible reason — never
// fake-active, never clickable, never greyed-out without explanation.
// Cosmetic interactions (Flashbang / Tomato / Fat Seal / Filter) must
// NEVER affect the timer, any budget, character ownership, or the match
// result: this component calls no auction RPC, touches no auction state,
// and its only callback (`onUse`, wired by the modes worker for Chaos)
// is never invoked while a button is disabled. Until the modes worker
// wires effects, `onUse` is simply absent and every enabled-state button
// is inert by construction.
"use client";
import { Hand, Banknote, Zap, Apple, Fish, Filter, Lock } from "lucide-react";
import {
  abilitiesForMode,
  type AuctionAbilityDef,
  type AuctionModeId,
} from "@/lib/auction-abilities";

const ICONS: Record<AuctionAbilityDef["id"], typeof Hand> = {
  steal: Hand,
  plus5: Banknote,
  flashbang: Zap,
  tomato: Apple,
  "fat-seal": Fish,
  filter: Filter,
};

export default function AuctionAbilities({
  mode,
  usesLeft,
  onUse,
}: {
  /** Auction mode id — "classic" today; the modes worker passes "chaos" etc. */
  mode: AuctionModeId | string;
  /** Remaining uses per ability this match (modes worker supplies these). */
  usesLeft?: Partial<Record<AuctionAbilityDef["id"], number>>;
  /** Called ONLY for an enabled button. Absent in Classic — no handler,
   * no effect, no way for a click to reach the game. */
  onUse?: (id: AuctionAbilityDef["id"]) => void;
}) {
  const abilities = abilitiesForMode(mode, usesLeft);
  const anyDisabled = abilities.some((a) => !a.enabled);
  return (
    <div className="sdx-auc-abilities" data-testid="auction-abilities">
      <h4 className="sdx-auc-abilities-title">SPECIAL ABILITIES &amp; ITEMS</h4>
      <div className="sdx-auc-abilities-grid">
        {abilities.map(({ def, enabled, disabledReason }) => {
          const Icon = ICONS[def.id];
          return (
            <button
              key={def.id}
              type="button"
              disabled={!enabled}
              aria-disabled={!enabled}
              data-ability={def.id}
              data-enabled={enabled ? "true" : "false"}
              title={enabled ? def.blurb : `${def.blurb} ${disabledReason}.`}
              aria-label={enabled ? `${def.label} — ${def.blurb}` : `${def.label} — disabled. ${disabledReason}.`}
              onClick={enabled && onUse ? () => onUse(def.id) : undefined}
              className="sdx-auc-ability"
            >
              <Icon size={18} aria-hidden />
              <span>{def.label}</span>
              {!enabled && (
                <small>
                  <Lock size={11} aria-hidden /> {disabledReason}
                </small>
              )}
            </button>
          );
        })}
      </div>
      {/* When the MODE disables abilities (Classic/Ranked) the note says
          where they unlock. When the mode allows them but some are used
          up (e.g. +5 Cash after one use in Chaos), the note must NOT say
          "Disabled in chaos" — they are unlocked, just spent. */}
      {anyDisabled && (
        <p className="sdx-auc-abilities-note">
          {abilities.some((a) => a.enabled)
            ? "Used-up abilities stay disabled for the rest of the match."
            : `Disabled in ${mode === "classic" ? "Classic" : mode} — abilities & items unlock in Chaos Auction.`}{" "}
          Cosmetic items never affect the timer, budgets, or the result.
        </p>
      )}
    </div>
  );
}
