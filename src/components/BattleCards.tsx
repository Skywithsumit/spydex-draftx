import Link from "next/link";

// Homepage hero room cards — the supplied BattleCards visual component
// (docs/references/card-redesign/spydex-card-ui), adapted to the Next.js
// App Router. The whole card is a link, exactly like the hero cards it
// replaces: Play Online -> /create, Join a Room -> /join. The pill
// "button" is a visual span inside the link — no handler, route, backend,
// auth or API change. The party-code form below these cards is untouched.
// Artwork is Sumit's own supplied webp crops (public/images/card-*.webp).
export default function BattleCards() {
  return (
    <section className="spydex-room-cards" aria-label="Multiplayer game options">
      <Link href="/create" data-hero-card="play-online" aria-label="Play Online — Make a room. Friends join with a code." className="spydex-room-card spydex-room-card--play">
        <div className="spydex-room-content">
          <div className="spydex-room-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8.5 16a5.5 5.5 0 0 1 7 0M12 20h.01" /></svg></div>
          <h2 className="spydex-room-title">Play <span>Online</span></h2>
          <p className="spydex-room-description">Make a room. Friends join with a code.</p>
          <span className="spydex-room-button">Start a Room</span>
        </div>
      </Link>
      <Link href="/join" data-hero-card="join-room" aria-label="Join a Room — Got a party code? Jump straight in." className="spydex-room-card spydex-room-card--join">
        <div className="spydex-room-content">
          <div className="spydex-room-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M12 18h.01" /></svg></div>
          <h2 className="spydex-room-title">Join a <span>Room</span></h2>
          <p className="spydex-room-description">Got a party code? Jump straight in.</p>
          <span className="spydex-room-button">Enter Code &amp; Join</span>
        </div>
      </Link>
    </section>
  );
}
