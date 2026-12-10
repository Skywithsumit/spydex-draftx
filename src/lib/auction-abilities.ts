// Anime Auction special abilities + cosmetic interactions — CONFIG ONLY.
// Spec §12–§17 (Sumit-approved Classic rules 2026-12-10 03:42 IST):
//   - Steal, +5 Draft Cash, Flashbang, Tomato, Fat Seal and Filter exist as
//     VISIBLE buttons in the auction UI, but stay DISABLED in Classic (and
//     Ranked) matches. They are enabled only in Chaos Auction / custom
//     matches — that enablement, and every ability's EFFECT, is the modes
//     worker's scope (Worker 3), not this file's.
//   - The cosmetic interactions (Flashbang / Tomato / Fat Seal / Filter)
//     must NEVER affect the timer, any budget, character ownership, or the
//     match result — they are pure presentation. This file carries no
//     behaviour at all: it only describes the six buttons and, per mode,
//     whether each one is usable and why not. The component
//     (src/components/AuctionAbilities.tsx) renders from this config, so
//     the modes worker enables Chaos by changing `enabledModes` / the
//     `abilitiesForMode` mapping here and wiring `onUse` — no UI rewrite.

export type AuctionAbilityKind = "ability" | "interaction";

export interface AuctionAbilityDef {
  /** Stable id — the modes worker keys effects off this, never the label. */
  id: "steal" | "plus5" | "flashbang" | "tomato" | "fat-seal" | "filter";
  label: string;
  /** One-line description shown under the button / in its tooltip. */
  blurb: string;
  kind: AuctionAbilityKind;
  /** Modes in which this button is ENABLED. Classic + Ranked are never
   * in this list: the spec keeps every ability disabled there. */
  enabledModes: string[];
}

/** The six buttons, in the order the reference video shows them. */
export const AUCTION_ABILITIES: AuctionAbilityDef[] = [
  {
    id: "steal",
    label: "Steal",
    blurb: "Take one character from the opponent's drafted team (1 per match).",
    kind: "ability",
    enabledModes: ["chaos", "custom"],
  },
  {
    id: "plus5",
    label: "+5 Draft Cash",
    blurb: "Add $5 to your budget once per match (max $25).",
    kind: "ability",
    enabledModes: ["chaos", "custom"],
  },
  {
    id: "flashbang",
    label: "Flashbang",
    blurb: "Brief soft flash on the opponent's screen. Cosmetic only.",
    kind: "interaction",
    enabledModes: ["chaos", "custom"],
  },
  {
    id: "tomato",
    label: "Tomato",
    blurb: "Toss a tomato at the opponent's avatar. Cosmetic only.",
    kind: "interaction",
    enabledModes: ["chaos", "custom"],
  },
  {
    id: "fat-seal",
    label: "Fat Seal",
    blurb: "A funny seal pops up near the opponent. Cosmetic only.",
    kind: "interaction",
    enabledModes: ["chaos", "custom"],
  },
  {
    id: "filter",
    label: "Filter",
    blurb: "A funny filter on the opponent's avatar, briefly. Cosmetic only.",
    kind: "interaction",
    enabledModes: ["chaos", "custom"],
  },
];

/** Auction mode ids the UI knows about. "classic" is the only live mode
 * today; the rest are the spec §27 modes the modes worker adds. */
export type AuctionModeId = "classic" | "ranked" | "chaos" | "speed" | "mega" | "legendary" | "single" | "custom" | "practice";

export interface AuctionAbilityState {
  def: AuctionAbilityDef;
  /** True only when the mode enables this button AND the caller says it
   * is still unused this match (usesLeft > 0). */
  enabled: boolean;
  /** Plain-language reason shown on the disabled button. Never empty
   * when enabled is false — a disabled button must say why. */
  disabledReason: string;
}

/**
 * Resolve the six buttons for a mode. `usesLeft` (per ability id) is how
 * many uses the player still has this match — Classic passes nothing, so
 * every button resolves disabled with the Chaos reason. The modes worker
 * passes real remaining uses for Chaos/custom.
 */
export function abilitiesForMode(
  mode: AuctionModeId | string,
  usesLeft?: Partial<Record<AuctionAbilityDef["id"], number>>,
): AuctionAbilityState[] {
  return AUCTION_ABILITIES.map((def) => {
    const modeEnabled = def.enabledModes.includes(mode);
    const remaining = usesLeft?.[def.id];
    if (!modeEnabled) {
      return { def, enabled: false, disabledReason: "Available in Chaos Auction" };
    }
    if (remaining !== undefined && remaining <= 0) {
      return { def, enabled: false, disabledReason: "Already used this match" };
    }
    return { def, enabled: true, disabledReason: "" };
  });
}
