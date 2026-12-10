// Seed character database — SPYDEX DRAFTX
// Original game stats (game-balancing estimates, not canonical measurements).
// Artwork: original gradient/initial avatars only — no scraped copyrighted images.
import type { Stats } from "./rating";
import { overallRating, priceOfStats } from "./rating";

export interface Universe { id: string; name: string; color: string; tagline: string; }
export interface Character {
  id: string; name: string; universe: string; form: string; description: string;
  stats: Stats; abilities: string[]; strengths: string[]; weaknesses: string[];
  /** Original AI portrait at /public/characters/<id>.jpg (see data.ts header). */
  image?: string;
  /** $20 Draft Challenge price ($2–$9, from rating — see priceOf in rating.ts). */
  price: number;
  // ---------- §18 expansion (Worker 3, 2026-12-10) ----------
  /** Real Defense rating (0–100) — §20 "Defense and Durability" uses this
   * instead of durability when present. Absent = durability (fallback). */
  defense?: number;
  /** Real Hax rating (0–100) — §20 "Abilities and Hax" averages abilities
   * + hax when present. Absent = abilities alone (fallback). */
  hax?: number;
  /** Power tier (Common/Rare/Epic/Legendary/Mythic). Derived from the
   * overall rating when absent (see powerTierOf below). */
  powerTier?: string;
  /** Rarity (Common/Rare/Epic/Legendary/Mythic, §18). Derived from the
   * overall rating when absent (see rarityNameOf below). */
  rarity?: "Common" | "Rare" | "Epic" | "Legendary" | "Mythic";
  /** Team synergy attributes — tags the §20 synergy + team-building UI
   * can match on (e.g. "Wind Magic", "Leadership"). Absent = universe +
   * ability keywords (the existing teamSynergy fallback). */
  synergy?: string[];
  /** Character thumbnail — the same original portrait file as `image`,
   * rendered small (portraits are square; no separate crop is stored). */
  thumbnail?: string;
}

export const UNIVERSES: Universe[] = [
  { id: "naruto", name: "Naruto", color: "#F97316", tagline: "Chakra, shinobi clans and the Will of Fire." },
  { id: "dragon-ball", name: "Dragon Ball", color: "#F59E0B", tagline: "Saiyans, ki blasts and universe-shaking power." },
  { id: "one-piece", name: "One Piece", color: "#EF4444", tagline: "Pirates, Devil Fruits and the Grand Line." },
  { id: "bleach", name: "Bleach", color: "#38BDF8", tagline: "Soul Reapers, Bankai and the Soul Society." },
  { id: "jujutsu-kaisen", name: "Jujutsu Kaisen", color: "#8B5CF6", tagline: "Cursed energy, domains and sorcerers." },
  { id: "demon-slayer", name: "Demon Slayer", color: "#EC4899", tagline: "Breathing styles against the demons." },
  { id: "attack-on-titan", name: "Attack on Titan", color: "#A16207", tagline: "Titans, ODM gear and the walls." },
  { id: "one-punch-man", name: "One Punch Man", color: "#FACC15", tagline: "Heroes, monsters and one punch." },
  { id: "my-hero-academia", name: "My Hero Academia", color: "#22C55E", tagline: "Quirks, heroes and UA High." },
  { id: "hunter-x-hunter", name: "Hunter x Hunter", color: "#14B8A6", tagline: "Nen, Hunters and the Chimera Ants." },
  { id: "black-clover", name: "Black Clover", color: "#84CC16", tagline: "Magic knights and grimoires." },
  { id: "solo-leveling", name: "Solo Leveling", color: "#A78BFA", tagline: "Hunters, gates and the Shadow Monarch." },
  { id: "chainsaw-man", name: "Chainsaw Man", color: "#F97316", tagline: "Devils, contracts and devil hunters." },
  { id: "tokyo-ghoul", name: "Tokyo Ghoul", color: "#DC2626", tagline: "Ghouls, kagune and the wards of Tokyo." },
  { id: "fairy-tail", name: "Fairy Tail", color: "#FB7185", tagline: "Dragon Slayers and the Fairy Tail guild." },
  { id: "death-note", name: "Death Note", color: "#818CF8", tagline: "Gods of death, notebooks and genius minds." },
  { id: "fullmetal-alchemist", name: "Fullmetal Alchemist", color: "#C2410C", tagline: "Alchemy, sacrifice and the Philosopher's Stone." },
  { id: "pokemon", name: "Pokémon", color: "#FBBF24", tagline: "Pocket monsters, trainers and legendary battles." },
  { id: "evangelion", name: "Evangelion", color: "#9333EA", tagline: "EVAs, Angels and the fate of humanity." },
  { id: "assassination-classroom", name: "Assassination Classroom", color: "#65A30D", tagline: "A classroom, an unkillable teacher and 3-E." },
  { id: "berserk", name: "Berserk", color: "#991B1B", tagline: "Swords, demons and the Brand of Sacrifice." },
  { id: "jojos-bizarre-adventure", name: "JoJo's Bizarre Adventure", color: "#DB2777", tagline: "Stands, Hamon and bizarre adventures." },
  // --- §18 expansion (Worker 3, 2026-12-10): the 7 missing spec universes ---
  { id: "boruto", name: "Boruto", color: "#38BDF8", tagline: "The next generation of shinobi — Karma, Otsutsuki and the new Team 7." },
  { id: "fate", name: "Fate Series", color: "#F59E0B", tagline: "Heroic Spirits, Masters and the Holy Grail War." },
  { id: "magi", name: "Magi", color: "#F97316", tagline: "Djinn, kings and the labyrinths of Sindria." },
  { id: "umineko", name: "Umineko", color: "#8B5CF6", tagline: "Witches, the endless witch's game and red truth." },
  { id: "re-zero", name: "Re:Zero", color: "#EC4899", tagline: "Return by Death, spirits and the royal selection." },
  { id: "overlord", name: "Overlord", color: "#7C3AED", tagline: "The undead king and the Great Tomb of Nazarick." },
  { id: "mob-psycho-100", name: "Mob Psycho 100", color: "#22C55E", tagline: "Psychic power, 100% explosion and self-control." },
];

type Row = [id: string, name: string, universe: string, form: string, desc: string, atk: number, spd: number, dur: number, abl: number, int: number, exp: number, abilities: string, strengths: string, weaknesses: string];

const ROWS: Row[] = [
  ["naruto-base", "Naruto Uzumaki", "naruto", "Base", "The hyperactive ninja of Konoha who never gives up, carrying the Nine-Tails' chakra.", 86, 82, 80, 88, 76, 85, "Shadow Clone Jutsu, Rasengan, Nine-Tails Chakra", "Huge chakra reserves, relentless stamina", "Reckless charges, limited long-range finesse"],
  ["naruto-kcm", "Naruto Uzumaki", "naruto", "Kurama Chakra Mode", "Naruto in full synchronisation with Kurama — blazing speed and overwhelming chakra.", 95, 96, 90, 94, 82, 90, "Kurama Chakra Mode, Tailed Beast Bomb, Sage Sensing", "Blinding speed, massive energy output", "Chakra drain over long fights"],
  ["sasuke-base", "Sasuke Uchiha", "naruto", "Base", "The last Uchiha, master of lightning and the Sharingan's piercing insight.", 88, 88, 78, 90, 92, 88, "Chidori, Sharingan, Fireball Jutsu", "Precise counters, elite tactics", "Lower durability than brawlers"],
  ["sasuke-rinnegan", "Sasuke Uchiha", "naruto", "Rinnegan", "Sasuke wielding the Rinnegan — space-time ninjutsu and god-tier perception.", 95, 93, 85, 97, 95, 92, "Amenotejikara, Rinnegan, Susanoo", "Space-time control, near-perfect reads", "Heavy chakra cost per technique"],
  ["kakashi", "Kakashi Hatake", "naruto", "Base", "The Copy Ninja — over a thousand techniques and a strategist's mind.", 84, 86, 76, 90, 97, 95, "Chidori, Kamui, Copy Technique", "Tactical genius, technique variety", "Limited chakra reserves"],
  ["madara", "Madara Uchiha", "naruto", "Final", "The legendary Uchiha whose name alone ended wars.", 97, 92, 94, 97, 94, 99, "Perfect Susanoo, Limbo, Wood Release", "Overwhelming in every stat", "Arrogance invites traps"],
  ["sakura-haruno", "Sakura Haruno", "naruto", "Base", "The kunoichi of Team 7 — monstrous strength and the finest medical ninjutsu in Konoha.", 88, 84, 86, 90, 88, 82, "Cherry Blossom Impact, Hundred Healings, Medical Ninjutsu", "Monster strength, elite medical ninjutsu", "Limited long-range options"],
  ["jiraiya", "Jiraiya", "naruto", "Base", "The Toad Sage — one of the Legendary Sannin, master of Sage Mode and the Rasengan.", 90, 88, 88, 95, 92, 97, "Sage Mode, Rasengan, Toad Summons", "Sage Mode power, vast jutsu arsenal", "Sage Mode takes time to enter"],
  ["goku-base", "Goku", "dragon-ball", "Base", "The cheerful Saiyan who grows stronger with every fight.", 90, 90, 88, 88, 70, 95, "Kamehameha, Instant Transmission, Spirit Bomb", "Limitless growth, fight instinct", "Lets opponents power up"],
  ["goku-ui", "Goku", "dragon-ball", "Ultra Instinct", "Goku's body reacting on its own — the angels' technique.", 99, 99, 93, 97, 78, 97, "Ultra Instinct, Autonomous Dodge, Kamehameha", "Near-untouchable reflexes", "Stamina burn, hard to sustain"],
  ["vegeta-base", "Vegeta", "dragon-ball", "Base", "The proud Prince of all Saiyans, driven by rivalry.", 92, 89, 90, 87, 82, 96, "Galick Gun, Final Flash, Big Bang Attack", "Relentless pride-fuelled power", "Pride can be exploited"],
  ["vegeta-ue", "Vegeta", "dragon-ball", "Ultra Ego", "Vegeta embracing destruction itself — stronger the more damage he takes.", 98, 92, 96, 95, 84, 96, "Ultra Ego, Hakai, Damage Conversion", "Grows stronger when hurt", "Takes hits on purpose"],
  ["frieza", "Frieza", "dragon-ball", "Golden", "The galactic tyrant in his golden form.", 96, 90, 88, 92, 88, 90, "Death Beam, Golden Form, Planet Destroyer", "Ruthless efficiency, huge ki", "Underestimates opponents"],
  ["broly", "Broly", "dragon-ball", "Legendary Super Saiyan", "The Legendary Super Saiyan whose power has no ceiling.", 99, 88, 97, 90, 55, 70, "Legendary Power, Eraser Cannon, Berserker Rage", "Raw power beyond measure", "Uncontrolled rage"],
  ["luffy-gear5", "Monkey D. Luffy", "one-piece", "Gear 5", "Luffy awakened — freedom itself, bending reality like rubber.", 97, 94, 92, 98, 74, 88, "Gear 5, Toon Force, Conqueror's Haki", "Reality-bending freedom", "Drains stamina fast"],
  ["luffy-base", "Luffy", "one-piece", "Base", "The future Pirate King, stretching toward his dream.", 85, 84, 86, 84, 68, 82, "Gum-Gum Pistol, Gear Second, Haki", "Creative fighting, huge willpower", "Impulsive, simple tactics"],
  ["zoro", "Roronoa Zoro", "one-piece", "Base", "The three-sword swordsman chasing the world's greatest title.", 90, 85, 88, 82, 80, 90, "Three Sword Style, Asura, Conqueror's Haki", "Devastating swordsmanship", "Gets lost, literally"],
  ["sanji", "Sanji", "one-piece", "Base", "The Black Leg cook whose kicks burn hotter than fire.", 86, 92, 82, 84, 88, 88, "Diable Jambe, Ifrit Jambe, Sky Walk", "Blazing speed kicks", "Won't fight women"],
  ["shanks", "Shanks", "one-piece", "Base", "The red-haired Emperor whose Haki splits the sky.", 95, 90, 90, 94, 92, 97, "Conqueror's Haki, Divine Departure, Future Sight", "Supreme Haki mastery", "Fights rarely, few feats"],
  ["kaido", "Kaido", "one-piece", "Hybrid", "The Strongest Creature, a dragon that cannot die.", 97, 85, 99, 93, 78, 95, "Dragon Form, Thunder Bagua, Conqueror's Coating", "Near-indestructible body", "Slow to take fights seriously"],
  ["ichigo-bankai", "Ichigo Kurosaki", "bleach", "Bankai", "The substitute Soul Reaper in Bankai — blinding speed, crushing Getsuga.", 92, 96, 88, 90, 74, 86, "Bankai, Getsuga Tensho, Hollow Mask", "Explosive speed bursts", "Inconsistent control"],
  ["ichigo-final", "Ichigo Kurosaki", "bleach", "Final Form", "Ichigo's true power — every bloodline unleashed at once.", 98, 97, 94, 97, 80, 90, "True Bankai, Getsuga, Quincy-Schinigami Power", "Overwhelming all-round power", "Burns out fast"],
  ["byakuya", "Byakuya Kuchiki", "bleach", "Bankai", "The noble captain whose petals cut a thousand ways.", 88, 90, 82, 93, 90, 92, "Senbonzakura, Bankai, Kido Mastery", "Elegant, precise control", "Pride in tradition"],
  ["kenpachi", "Kenpachi Zaraki", "bleach", "Bankai", "The captain who lives only for the thrill of battle.", 97, 82, 95, 88, 60, 92, "Bankai, Nozarashi, Battle Frenzy", "Monstrous raw strength", "No strategy, pure brawl"],
  ["aizen", "Sosuke Aizen", "bleach", "Final", "The mastermind who planned everything from the start.", 94, 90, 92, 99, 99, 97, "Kyoka Suigetsu, Hogyoku, Complete Hypnosis", "Perfect illusions, genius planning", "Overconfidence in plans"],
  ["gojo", "Satoru Gojo", "jujutsu-kaisen", "Base", "The Strongest sorcerer — Infinity keeps the world at arm's length.", 94, 92, 90, 99, 94, 92, "Infinity, Limitless, Domain Expansion", "Functionally untouchable", "Domain can be countered"],
  ["sukuna", "Ryomen Sukuna", "jujutsu-kaisen", "True Form", "The King of Curses, with twenty fingers of malice.", 97, 90, 94, 98, 92, 99, "Malevolent Shrine, Cleave, Dismantle", "Devastating domain, vast experience", "Arrogant, toys with prey"],
  ["yuji", "Yuji Itadori", "jujutsu-kaisen", "Base", "A boy with superhuman strength carrying Sukuna inside.", 84, 86, 90, 78, 76, 78, "Divergent Fist, Black Flash, Superhuman Strength", "Absurd physical toughness", "Limited technique range"],
  ["megumi", "Megumi Fushiguro", "jujutsu-kaisen", "Base", "The Ten Shadows user who summons shikigami to fight.", 82, 84, 76, 92, 86, 82, "Ten Shadows, Domain Expansion, Mahoraga", "Versatile summons", "Fragile body"],
  ["tanjiro", "Tanjiro Kamado", "demon-slayer", "Base", "The kind-hearted slayer mastering Sun Breathing.", 84, 88, 82, 88, 84, 80, "Sun Breathing, Water Breathing, Hinokami Kagura", "Adaptive breathing, sharp senses", "Human limits"],
  ["nezuko", "Nezuko Kamado", "demon-slayer", "Awakened", "The demon girl who fights to protect humans.", 86, 90, 92, 88, 70, 72, "Blood Demon Art, Exploding Blood, Regeneration", "Rapid regeneration", "Sunlight weakness"],
  ["rengoku", "Kyojuro Rengoku", "demon-slayer", "Base", "The Flame Hashira, burning bright to the very end.", 89, 87, 86, 88, 82, 88, "Flame Breathing, Ninth Form, Rengoku", "Blazing offence, unbreakable will", "No demon regeneration"],
  ["muzan", "Muzan Kibutsuji", "demon-slayer", "Final", "The first demon, progenitor of all demons.", 95, 93, 96, 96, 90, 99, "Blood Demon Art, Regeneration, Demon Control", "Near-immortal regeneration", "Sunlight is fatal"],
  ["eren-founding", "Eren Yeager", "attack-on-titan", "Founding Titan", "The boy who became the Rumbling itself.", 95, 70, 96, 97, 88, 86, "Founding Titan, Rumbling, Titan Control", "Army-scale destruction", "Slow, huge target"],
  ["levi", "Levi Ackerman", "attack-on-titan", "Base", "Humanity's Strongest Soldier, a blur of blades.", 84, 97, 78, 86, 92, 94, "ODM Mastery, Ackerman Power, Blade Storm", "Fastest human alive", "Human durability"],
  ["mikasa", "Mikasa Ackerman", "attack-on-titan", "Base", "The Ackerman protector, flawless with ODM gear.", 82, 94, 78, 82, 88, 90, "ODM Mastery, Ackerman Power, Dual Blades", "Elite speed and precision", "Overprotective focus"],
  ["saitama", "Saitama", "one-punch-man", "Base", "A hero for fun — one punch is all it ever takes.", 100, 96, 100, 90, 82, 90, "Serious Punch, Serious Series, Limitless Power", "Unmatched raw power", "Bored, holds back"],
  ["genos", "Genos", "one-punch-man", "Base", "The cyborg disciple chasing the perfect upgrade.", 88, 86, 82, 90, 84, 80, "Incineration Cannon, Machine Gun Blows, Boosters", "Heavy firepower", "Overheats, breaks down"],
  ["garou", "Garou", "one-punch-man", "Cosmic", "The Hero Hunter who became a cosmic terror.", 97, 95, 94, 96, 88, 90, "Cosmic Fear Mode, Martial Arts, Radiation", "Copies any technique", "Losing his humanity"],
  ["deku", "Izuku Midoriya", "my-hero-academia", "Base", "Deku, inheritor of One For All and six Quirks.", 90, 88, 86, 94, 88, 82, "One For All, Danger Sense, Blackwhip", "Versatile Quirk stack", "Body strain"],
  ["bakugo", "Katsuki Bakugo", "my-hero-academia", "Base", "The explosive rival who refuses to lose.", 88, 86, 84, 90, 86, 86, "Explosion, Howitzer Impact, Cluster", "Explosive mobility and power", "Reckless temper"],
  ["all-might", "All Might", "my-hero-academia", "Base", "The Symbol of Peace in his prime.", 98, 92, 95, 90, 84, 97, "One For All, Detroit Smash, United States of Smash", "Peak heroic power", "Time-limited form"],
  ["shigaraki", "Tomura Shigaraki", "my-hero-academia", "Awakened", "The decay villain who wants to destroy everything.", 94, 88, 92, 96, 80, 84, "Decay, All For One, Regeneration", "Touch = total decay", "Unstable body"],
  ["gon", "Gon Freecss", "hunter-x-hunter", "Base", "The cheerful Hunter with boundless potential.", 82, 86, 80, 84, 78, 74, "Jajanken, Enhanced Senses, Nen", "Explosive growth", "Inexperienced"],
  ["killua", "Killua Zoldyck", "hunter-x-hunter", "Base", "The ex-assassin with lightning in his veins.", 86, 97, 78, 90, 92, 80, "Godspeed, Lightning Palm, Assassin Arts", "Fastest Nen user alive", "Low raw durability"],
  ["hisoka", "Hisoka Morow", "hunter-x-hunter", "Base", "The magician who hunts strong opponents for fun.", 88, 90, 84, 95, 94, 90, "Bungee Gum, Texture Surprise, Card Throw", "Deceptive, brilliant tactician", "Fights for fun, not to win"],
  ["netero", "Isaac Netero", "hunter-x-hunter", "Base", "The chairman whose prayer outspeeds sound itself.", 92, 98, 84, 94, 96, 99, "100-Type Guanyin, Zero Hand, Nen Mastery", "Fastest hands alive", "Ageing body"],
  ["asta", "Asta", "black-clover", "Devil Union", "The boy with no magic who cuts magic itself.", 88, 90, 86, 94, 76, 84, "Anti-Magic, Devil Union, Demon-Slayer Sword", "Cancels all magic", "No magic of his own"],
  ["yuno", "Yuno Grinberryall", "black-clover", "Spirit Dive", "The wind prodigy blessed by the spirits.", 90, 92, 82, 94, 84, 86, "Wind Magic, Spirit Dive, Star Magic", "Massive mana, spirit power", "Mana drain"],
  ["yami", "Yami Sukehiro", "black-clover", "Base", "The Dark Magic captain who surpasses his limits.", 92, 88, 88, 90, 86, 92, "Dark Magic, Dimension Slash, Ki Sensing", "Cuts through dimensions", "Reckless charges"],
  ["jinwoo", "Sung Jinwoo", "solo-leveling", "Shadow Monarch", "The weakest hunter who became the Shadow Monarch.", 97, 94, 92, 98, 88, 90, "Shadow Army, Ruler's Reach, Monarch Power", "An army that never dies", "Army needs shadows"],
  ["denji", "Denji", "chainsaw-man", "Chainsaw Man", "The devil hunter with chainsaws for a head and arms.", 88, 84, 94, 86, 60, 74, "Chainsaw Form, Regeneration, Devil Contract", "Near-immortal regeneration", "Needs blood to heal"],
  ["makima", "Makima", "chainsaw-man", "Base", "The Control Devil — everyone is her puppet.", 92, 84, 90, 99, 97, 92, "Control, Bang, Contract Manipulation", "Controls anyone weaker", "Arrogant control"],
  ["power", "Power", "chainsaw-man", "Base", "The Blood Fiend with wild, bloody power.", 84, 86, 84, 88, 58, 70, "Blood Manipulation, Blood Hammer, Regeneration", "Creative blood weapons", "Chaotic, selfish"],
  ["kaneki", "Ken Kaneki", "tokyo-ghoul", "Kakuja", "The One-Eyed King in his full kakuja form.", 92, 90, 92, 90, 84, 86, "Kagune, Kakuja, Regeneration", "Devastating kagune", "Mental instability"],
  ["touka", "Touka Kirishima", "tokyo-ghoul", "Base", "The ghoul waitress with a razor wing.", 82, 90, 78, 84, 82, 80, "Ukaku Kagune, Wing Blades, Speed", "High-speed wing attacks", "Limited stamina"],
  ["natsu", "Natsu Dragneel", "fairy-tail", "Dragon Force", "The Fire Dragon Slayer of Fairy Tail.", 90, 86, 88, 90, 74, 86, "Fire Dragon Roar, Dragon Force, Fire Eating", "Eats fire to power up", "Motion sickness"],
  ["erza", "Erza Scarlet", "fairy-tail", "Base", "Titania, the requip knight with a hundred armours.", 88, 86, 90, 92, 88, 90, "Requip, Heaven's Wheel, Nakagami Armour", "Endless armour options", "Mana-heavy requips"],
  ["gray", "Gray Fullbuster", "fairy-tail", "Base", "The Ice-Make mage of Fairy Tail.", 86, 84, 84, 90, 86, 86, "Ice-Make, Devil Slayer Magic, Ice Shell", "Creative ice constructs", "Emotional triggers"],
  // --- Death Note ---
  ["light-yagami", "Light Yagami", "death-note", "Base", "The genius student who found the Death Note and became Kira.", 55, 70, 50, 85, 100, 80, "Death Note, Kira's Judgement, God Complex", "Unmatched intellect, perfect planning", "Physically ordinary, needs the Note"],
  ["l-lawliet", "L", "death-note", "Base", "The world's greatest detective, hunting Kira from the shadows.", 50, 65, 55, 80, 100, 95, "Deduction, Surveillance, Mind Games", "Sees through any lie", "Physically weak, sugar-fuelled"],
  ["ryuk", "Ryuk", "death-note", "Base", "The Shinigami who dropped the Death Note into the human world for fun.", 80, 85, 90, 88, 82, 99, "Death Note, Shinigami Eyes, Flight", "Immortal death god", "Bored, won't help directly"],
  // --- Fullmetal Alchemist ---
  ["edward-elric", "Edward Elric", "fullmetal-alchemist", "Base", "The Fullmetal Alchemist, seeking the Philosopher's Stone.", 82, 86, 80, 92, 90, 84, "Alchemy, Transmutation, Automail Arm", "Alchemy without circles", "Short temper, short height"],
  ["alphonse-elric", "Alphonse Elric", "fullmetal-alchemist", "Base", "Edward's brother, a gentle soul bound to a suit of armour.", 84, 80, 95, 88, 84, 82, "Alchemy, Armour Body, Soul Binding", "Near-indestructible armour body", "Cannot eat or sleep"],
  ["roy-mustang", "Roy Mustang", "fullmetal-alchemist", "Base", "The Flame Alchemist, a colonel with a snap of his fingers.", 88, 78, 76, 94, 92, 90, "Flame Alchemy, Snap Ignition, Tactics", "Devastating flame control", "Useless in the rain"],
  // --- Pokémon ---
  ["pikachu", "Pikachu", "pokemon", "Base", "The electric mouse Pokémon and Ash's best friend.", 70, 95, 65, 88, 75, 90, "Thunderbolt, Quick Attack, Iron Tail", "Blinding speed, huge voltage", "Fragile, ground-type weakness"],
  ["charizard", "Charizard", "pokemon", "Base", "The flame Pokémon whose fire burns hotter than any forge.", 88, 85, 82, 86, 72, 88, "Flamethrower, Fire Blast, Fly", "Soaring flame power", "Weak to water and rock"],
  ["mewtwo", "Mewtwo", "pokemon", "Base", "The genetically engineered legendary Pokémon.", 96, 92, 88, 97, 95, 85, "Psystrike, Psychic, Aura Sphere", "Overwhelming psychic power", "Arrogant, lonely"],
  // --- Evangelion ---
  ["shinji-ikari", "Shinji Ikari", "evangelion", "Base", "The reluctant pilot of EVA-01.", 78, 80, 85, 82, 70, 72, "EVA-01, AT Field, Berserk Mode", "EVA-01's godlike power", "Crippling self-doubt"],
  ["asuka-langley", "Asuka Langley Soryu", "evangelion", "Base", "The fiery pilot of EVA-02.", 82, 84, 82, 85, 78, 80, "EVA-02, Progressive Knife, AT Field", "Fierce, proud combat style", "Pride hides deep wounds"],
  ["rei-ayanami", "Rei Ayanami", "evangelion", "Base", "The quiet pilot of EVA-00.", 76, 78, 84, 86, 82, 76, "EVA-00, AT Field, Clone Resilience", "Calm under any pressure", "Emotionally distant"],
  // --- Assassination Classroom ---
  ["koro-sensei", "Koro-sensei", "assassination-classroom", "Base", "The unkillable octopus teacher of Class 3-E.", 90, 100, 92, 95, 96, 98, "Mach 20 Speed, Tentacles, Absolute Defence", "Faster than any weapon", "Must never harm his students"],
  ["karma-akabane", "Karma Akabane", "assassination-classroom", "Base", "The sadistic genius of Class 3-E.", 80, 88, 72, 86, 94, 82, "Assassination Arts, Strategy, Knife Skills", "Brilliant sadistic tactics", "Overconfident show-off"],
  ["nagisa-shiota", "Nagisa Shiota", "assassination-classroom", "Base", "The quiet boy with a killer's instinct.", 78, 90, 70, 88, 90, 84, "Bloodlust, Stun Clap, Assassination", "Undetectable killing intent", "Small and physically weak"],
  // --- Berserk ---
  ["guts", "Guts", "berserk", "Base", "The Black Swordsman, marked by the Brand of Sacrifice.", 96, 85, 94, 88, 78, 92, "Dragonslayer, Berserker Armour, Cannon Arm", "Inhuman willpower and strength", "The Brand attracts demons"],
  ["griffith", "Griffith", "berserk", "Base", "The charismatic leader of the Band of the Hawk.", 88, 90, 84, 92, 96, 94, "Sword Mastery, Femto Power, Charisma", "Brilliant leader and tactician", "Ambition above all else"],
  ["casca", "Casca", "berserk", "Base", "The swordswoman who fought beside Guts.", 82, 88, 78, 84, 86, 88, "Sword Mastery, Tactics, Falcon Sword", "Elite swordswoman", "Haunted by the Eclipse"],
  // --- JoJo's Bizarre Adventure ---
  ["jotaro-kujo", "Jotaro Kujo", "jojos-bizarre-adventure", "Base", "The delinquent with the unstoppable Star Platinum.", 92, 98, 90, 94, 88, 90, "Star Platinum, Ora Ora Rush, Time Stop", "Fastest Stand alive", "Short temper, few words"],
  ["giorno-giovanna", "Giorno Giovanna", "jojos-bizarre-adventure", "Base", "The gang-star with a dream of Gold Experience.", 88, 86, 84, 96, 90, 84, "Gold Experience, Life Creation, Requiem", "Creates life from anything", "Overthinks his ideals"],
  ["dio-brando", "Dio Brando", "jojos-bizarre-adventure", "Base", "The vampire who declared himself the World.", 94, 90, 96, 95, 90, 99, "The World, Time Stop, Vampirism", "Stops time itself", "Arrogant to the core"],
  // --- Extra legends in existing universes ---
  ["itachi", "Itachi Uchiha", "naruto", "Base", "The prodigy who carried the Uchiha's burden alone.", 92, 92, 82, 96, 98, 95, "Tsukuyomi, Amaterasu, Susanoo", "Genjutsu beyond measure", "Dying body, failing eyes"],
  ["beerus", "Beerus", "dragon-ball", "Base", "The God of Destruction, who naps between universes.", 99, 96, 95, 97, 90, 99, "Hakai, God Ki, Destruction", "Can erase anything", "Lazy, loves good food"],
  ["ace", "Portgas D. Ace", "one-piece", "Base", "The fire-fist pirate, Whitebeard's second division commander.", 90, 88, 84, 90, 82, 86, "Flame-Flame Fruit, Fire Fist, Haki", "Burning logia power", "Reckless loyalty"],
  // --- §18 expansion: the 5 reference-video/image characters first ---
  // (Magi/Sinbad, Umineko/Featherine, Fate/Artoria, HxH/Chrollo,
  // Bleach/Ichibe — all appear in the supplied auction video/images),
  // then one anchor character per remaining missing universe.
  ["sinbad", "Sinbad", "magi", "Base", "The King of Sindria — the man who conquered seven labyrinths and commands seven Djinn.", 93, 90, 88, 96, 95, 94, "Djinn Equip, Magoi Manipulation, Bararaq Saiqa", "Seven Djinn, unmatched charisma", "Overuses Magoi in long wars"],
  ["featherine", "Featherine Augustus Aurora", "umineko", "Witch of Theatergoing", "The Witch of Theatergoing — an author-god who edits the story itself.", 99, 95, 92, 100, 100, 100, "Plot Manipulation, Red Truth, Memory Device", "Rewrites the narrative itself", "Boredom is her only weakness"],
  ["artoria", "Artoria Pendragon", "fate", "Saber", "The King of Knights — Excalibur's light, a sword sworn to protect Britain.", 94, 90, 90, 95, 88, 95, "Excalibur, Mana Burst, Instinct", "Holy sword, peerless honour", "Mana-hungry Noble Phantasm"],
  ["chrollo", "Chrollo Lucilfer", "hunter-x-hunter", "Base", "Leader of the Phantom Troupe — he steals the Nen of others and turns it against them.", 90, 92, 84, 97, 96, 92, "Skill Hunter, Indoor Fish, Fun Fun Cloth", "Steals any ability he sees", "Needs the book open to use stolen skills"],
  ["ichibe", "Ichibe Hyosube", "bleach", "Base", "Leader of the Royal Guard — the monk who named all things in the Soul Society.", 95, 93, 90, 98, 94, 99, "Ichimonji, Name Manipulation, Futen Daisatsuryo", "Names and erases power itself", "Power sealed by his own rules"],
  // --- One anchor per remaining missing universe ---
  ["boruto", "Boruto Uzumaki", "boruto", "Base", "Naruto's son — a prodigy carrying the Karma seal and the Jogan's hidden eye.", 84, 88, 80, 90, 82, 78, "Karma, Rasengan, Jogan", "Prodigy speed, Karma power", "Karma can take him over"],
  ["emilia", "Emilia", "re-zero", "Base", "The half-elf royal candidate — spirit arts and the ice of the frozen forest.", 86, 84, 84, 93, 82, 76, "Spirit Arts, Ice Magic, Puck Contract", "Vast mana, spirit bond", "Mana drain in long fights"],
  ["ainz", "Ainz Ooal Gown", "overlord", "Base", "The undead king of Nazarick — a supreme being wielding death itself.", 96, 88, 94, 99, 96, 97, "The Goal of All Life is Death, Grasp Heart, Time Stop", "Instant-death magic, vast arsenal", "Overthinks every move"],
  ["mob", "Shigeo Kageyama", "mob-psycho-100", "100% Explosion", "Mob — the quiet psychic whose power erupts at 100%.", 97, 90, 92, 98, 74, 80, "Telekinesis, ???%, Psychic Explosion", "Overwhelming psychic force", "Must never lose control"],
  // --- Low-tier expansion (Worker 1, 2026-12-10): 10 genuinely weaker
  // characters so tier-balanced pools can split 4/4/4 (12 lots) and
  // 6/6/6 (18 lots). Before this the roster held only 2 low-tier
  // (< 78) characters (Light, L), so 12/18-lot pools topped up from
  // high/mid. All ten are supporting / side / early-series characters
  // with honest stats — NOT nerfed versions of top-tier characters.
  // Every rating below is < 78 (overall = Atk×.25 + Spd×.15 + Dur×.15
  // + Abl×.20 + Int×.10 + Exp×.15), so all ten price at $2.
  ["konohamaru", "Konohamaru Sarutobi", "naruto", "Base", "The Third Hokage's grandson — a loud, determined young ninja still learning his signature Rasengan.", 62, 68, 60, 66, 70, 55, "Rasengan, Shadow Clone Jutsu, Fireball Jutsu", "Fearless determination, fast learner", "Still a genin, low chakra reserves"],
  ["tenten", "Tenten", "naruto", "Base", "The weapons mistress of Team Guy — a hundred tools summoned in a single scroll.", 66, 72, 62, 70, 72, 68, "Summoning Scrolls, Twin Rising Dragons, Weapon Barrage", "Master of every ninja tool", "No elemental ninjutsu of her own"],
  ["krillin", "Krillin", "dragon-ball", "Base", "Goku's oldest friend — Earth's strongest human, brave enough to stand beside gods.", 70, 74, 66, 72, 76, 82, "Destructo Disc, Kamehameha, Solar Flare", "Clever tactics, unbreakable courage", "Human limits against gods"],
  ["usopp", "Usopp", "one-piece", "Base", "The Straw Hats' sniper — a coward with perfect aim and a marksman's nerve.", 62, 70, 58, 74, 86, 72, "Pop Greens, Sniper King Aim, Kabuto Slingshot", "Perfect long-range aim, trick shots", "Runs from close combat"],
  ["chopper", "Tony Tony Chopper", "one-piece", "Base", "The Straw Hats' reindeer doctor — small, kind and able to transform his body.", 64, 68, 66, 76, 84, 66, "Rumble Ball, Monster Point, Medical Knowledge", "Brilliant doctor, versatile transformations", "Small and easily scared"],
  ["orihime", "Orihime Inoue", "bleach", "Base", "The kind-hearted healer whose Shun Shun Rikka reject any wound.", 55, 66, 60, 78, 74, 62, "Soten Kisshun, Shun Shun Rikka, Santen Kesshun", "Healing that rejects reality", "Hates fighting, fragile in battle"],
  ["nobara", "Nobara Kugisaki", "jujutsu-kaisen", "Base", "The grade 3 sorcerer who hammers nails through curses — and anyone's patience.", 68, 72, 64, 76, 74, 66, "Straw Doll Technique, Resonance, Hairpin", "Long-range cursed strikes", "Reckless and hot-headed"],
  ["zenitsu", "Zenitsu Agatsuma", "demon-slayer", "Base", "The cowardly slayer who becomes lightning itself when he falls asleep.", 70, 92, 60, 72, 62, 64, "Thunder Breathing, Thunderclap and Flash, Godspeed", "Lightning-fast first form", "Terrified while awake"],
  ["inosuke", "Inosuke Hashibira", "demon-slayer", "Base", "The boar-headed wild child who charges first and thinks never.", 76, 80, 70, 68, 58, 70, "Beast Breathing, Dual Swords, Spatial Awareness", "Wild strength, beast instincts", "No strategy, charges blindly"],
  ["armin", "Armin Arlert", "attack-on-titan", "Base", "The strategist whose mind outwits Titans — the brains behind every victory.", 50, 62, 55, 70, 96, 72, "Tactical Genius, Colossal Titan, ODM Gear", "Brilliant battle plans", "Weakest fighter physically"],
];

/** Characters that have a generated portrait in /public/characters/.
 * The rest keep the gradient-initial avatar until their portrait is made. */
const WITH_IMAGE = new Set([
  "goku-ui", "naruto-kcm", "luffy-gear5", "gojo",
  "saitama", "sukuna", "ichigo-bankai", "vegeta-ue",
  "sasuke-rinnegan", "madara", "aizen", "tanjiro",
  "eren-founding", "levi", "deku", "all-might",
  "light-yagami", "l-lawliet", "ryuk", "edward-elric",
  "alphonse-elric", "roy-mustang", "pikachu", "charizard",
  "mewtwo", "shinji-ikari", "asuka-langley", "rei-ayanami",
  "koro-sensei", "karma-akabane", "nagisa-shiota", "guts",
  "griffith", "casca", "jotaro-kujo", "giorno-giovanna",
  "dio-brando", "itachi", "beerus", "ace",
  // Daily Draft (2026-12-08): Sakura + Jiraiya complete the 9-card Naruto deck.
  "sakura-haruno", "jiraiya",
  // Batch 3 (2026-12-07): the remaining 41 — every character now has a portrait.
  "naruto-base", "sasuke-base", "kakashi", "goku-base",
  "vegeta-base", "frieza", "broly", "luffy-base",
  "zoro", "sanji", "shanks", "kaido",
  "ichigo-final", "byakuya", "kenpachi", "yuji",
  "megumi", "nezuko", "rengoku", "muzan",
  "mikasa", "genos", "garou", "bakugo",
  "shigaraki", "gon", "killua", "hisoka",
  "netero", "asta", "yuno", "yami",
  "jinwoo", "denji", "makima", "power",
  "kaneki", "touka", "natsu", "erza", "gray",
  // §18 expansion (Worker 3): original portraits generated for the 9 new
  // characters (public/characters/<id>.jpg) — never supplied crops or
  // copyrighted art.
  "sinbad", "featherine", "artoria", "chrollo", "ichibe",
  "boruto", "emilia", "ainz", "mob",
  // Low-tier expansion (Worker 1, 2026-12-10): original portraits for the
  // 10 new low-tier characters (public/characters/<id>.jpg).
  "konohamaru", "tenten", "krillin", "usopp", "chopper",
  "orihime", "nobara", "zenitsu", "inosuke", "armin",
]);

// ---------- §18 expansion values (Worker 3) ----------
// Explicit defense / hax / power tier / rarity / synergy for the 9 §18
// characters + the 10 low-tier characters. These are configurable game-balancing values (spec §18),
// NOT fixed auction purchase prices — characters never have a price in
// auction (lots start at $0). The original 83 characters have NO explicit
// values here: their defense falls back to durability and their hax to
// abilities (see defenseOf/haxOf + auctionCharacterScore), their tier /
// rarity derive from the overall rating (powerTierOf / rarityNameOf),
// and their synergy derives from universe + ability keywords
// (teamSynergy in rating.ts). Adding explicit values for the original 83
// is future work — the fallback keeps every existing score identical.
export interface CharacterExpansion {
  defense: number;
  hax: number;
  powerTier: string;
  rarity: "Common" | "Rare" | "Epic" | "Legendary" | "Mythic";
  synergy: string[];
}

export const CHARACTER_EXPANSION: Record<string, CharacterExpansion> = {
  sinbad: { defense: 88, hax: 90, powerTier: "Legendary", rarity: "Legendary", synergy: ["Wind Magic", "King's Vessel", "Leadership"] },
  featherine: { defense: 92, hax: 100, powerTier: "Mythic", rarity: "Mythic", synergy: ["Reality Warping", "Story Control", "Witchcraft"] },
  artoria: { defense: 90, hax: 85, powerTier: "Legendary", rarity: "Legendary", synergy: ["Holy Sword", "Mana Burst", "Knight's Honour"] },
  chrollo: { defense: 84, hax: 92, powerTier: "Legendary", rarity: "Legendary", synergy: ["Ability Theft", "Troupe Tactics", "Nen Mastery"] },
  ichibe: { defense: 90, hax: 95, powerTier: "Legendary", rarity: "Legendary", synergy: ["Name Power", "Royal Guard", "Kido Mastery"] },
  boruto: { defense: 80, hax: 82, powerTier: "Epic", rarity: "Epic", synergy: ["Karma", "Prodigy", "Team 7"] },
  emilia: { defense: 84, hax: 88, powerTier: "Epic", rarity: "Epic", synergy: ["Spirit Arts", "Ice Magic", "Royal Candidate"] },
  ainz: { defense: 94, hax: 96, powerTier: "Mythic", rarity: "Mythic", synergy: ["Death Magic", "Undead Army", "Supreme Being"] },
  mob: { defense: 92, hax: 90, powerTier: "Mythic", rarity: "Mythic", synergy: ["Psychic Power", "100% Explosion", "Self-Control"] },
  // Low-tier expansion (Worker 1, 2026-12-10): defense = durability and
  // hax = abilities, so the §20 score is identical to the fallback —
  // the explicit values only make the tier/rarity/synergy visible.
  // All ten are Common (overall < 78).
  konohamaru: { defense: 60, hax: 66, powerTier: "Common", rarity: "Common", synergy: ["Rasengan", "Shadow Clones", "Team Konohamaru"] },
  tenten: { defense: 62, hax: 70, powerTier: "Common", rarity: "Common", synergy: ["Weapon Summoning", "Scroll Mastery", "Team Guy"] },
  krillin: { defense: 66, hax: 72, powerTier: "Common", rarity: "Common", synergy: ["Destructo Disc", "Earth's Strongest Human", "Turtle School"] },
  usopp: { defense: 58, hax: 74, powerTier: "Common", rarity: "Common", synergy: ["Sniper", "Pop Greens", "Straw Hat Crew"] },
  chopper: { defense: 66, hax: 76, powerTier: "Common", rarity: "Common", synergy: ["Medicine", "Rumble Ball", "Straw Hat Crew"] },
  orihime: { defense: 60, hax: 78, powerTier: "Common", rarity: "Common", synergy: ["Healing", "Shun Shun Rikka", "Rejection"] },
  nobara: { defense: 64, hax: 76, powerTier: "Common", rarity: "Common", synergy: ["Straw Doll", "Cursed Tools", "Jujutsu High"] },
  zenitsu: { defense: 60, hax: 72, powerTier: "Common", rarity: "Common", synergy: ["Thunder Breathing", "Godspeed", "Demon Slayer Corps"] },
  inosuke: { defense: 70, hax: 68, powerTier: "Common", rarity: "Common", synergy: ["Beast Breathing", "Dual Swords", "Demon Slayer Corps"] },
  armin: { defense: 55, hax: 70, powerTier: "Common", rarity: "Common", synergy: ["Strategy", "Colossal Titan", "Survey Corps"] },
};

/** Power tier from the overall rating (§18; unified scale — the audit's
 * Phase 1 calls for Common/Rare/Epic/Legendary/Mythic, so rarity and
 * tier share these cutoffs). */
export function powerTierOf(rating: number): string {
  if (rating >= 95) return "Mythic";
  if (rating >= 90) return "Legendary";
  if (rating >= 85) return "Epic";
  if (rating >= 78) return "Rare";
  return "Common";
}

/** Rarity name from the overall rating (same cutoffs as powerTierOf). */
export function rarityNameOf(rating: number): "Common" | "Rare" | "Epic" | "Legendary" | "Mythic" {
  return powerTierOf(rating) as "Common" | "Rare" | "Epic" | "Legendary" | "Mythic";
}

/** Resolved Defense rating: explicit §18 value, else durability. */
export function defenseOf(c: Character): number {
  return c.defense ?? c.stats.durability;
}

/** Resolved Hax rating: explicit §18 value, else abilities. */
export function haxOf(c: Character): number {
  return c.hax ?? c.stats.abilities;
}

/** Resolved power tier: explicit value, else derived from the rating. */
export function resolvedPowerTier(c: Character): string {
  return c.powerTier ?? powerTierOf(ratingOf(c));
}

/** Resolved rarity: explicit value, else derived from the rating. */
export function resolvedRarity(c: Character): "Common" | "Rare" | "Epic" | "Legendary" | "Mythic" {
  return c.rarity ?? rarityNameOf(ratingOf(c));
}

export const CHARACTERS: Character[] = ROWS.map(([id, name, universe, form, description, attack, speed, durability, abilities, intelligence, experience, ab, st, wk]) => {
  const stats: Stats = { attack, speed, durability, abilities, intelligence, experience };
  const ext = CHARACTER_EXPANSION[id];
  if (ext) {
    // §18 ratings live ON the stats object too, so every consumer that
    // already passes c.stats through (room page fighters, §20 scoring)
    // picks them up with no call-site change.
    stats.defense = ext.defense;
    stats.hax = ext.hax;
  }
  return {
    id, name, universe, form, description,
    image: WITH_IMAGE.has(id) ? `/characters/${id}.jpg` : undefined,
    thumbnail: WITH_IMAGE.has(id) ? `/characters/${id}.jpg` : undefined,
    price: priceOfStats(stats),
    stats,
    abilities: ab.split(", ").map((s) => s.trim()),
    strengths: st.split(", ").map((s) => s.trim()),
    weaknesses: wk.split(", ").map((s) => s.trim()),
    ...(ext ? { defense: ext.defense, hax: ext.hax, powerTier: ext.powerTier, rarity: ext.rarity, synergy: ext.synergy } : {}),
  };
});

export function getCharacter(id: string): Character | undefined { return CHARACTERS.find((c) => c.id === id); }
export function ratingOf(c: Character): number { return overallRating(c.stats); }
export function universeName(id: string): string { return UNIVERSES.find((u) => u.id === id)?.name || id; }
/** Room-page search: a query matches a character by name, form ("Ultra
 * Instinct") or universe name ("Dragon Ball") — case-insensitive. An empty
 * query matches everything. (The characters page searches more fields; this
 * is the picker used inside draft/auction rooms.) */
export function matchesCharacterSearch(c: Character, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return c.name.toLowerCase().includes(q) || c.form.toLowerCase().includes(q) || universeName(c.universe).toLowerCase().includes(q);
}
export function universeColor(id: string): string { return UNIVERSES.find((u) => u.id === id)?.color || "#f2a0bc"; }
export function topCharacters(n = 8): Character[] { return [...CHARACTERS].sort((a, b) => ratingOf(b) - ratingOf(a)).slice(0, n); }
