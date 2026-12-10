import React from 'react';
import './battle-cards.css';

// Pass the existing handlers from the parent. Do not replace the game logic.
export default function BattleCards({ onCreateRoom, onJoinRoom }) {
  return (
    <section className="spydex-room-cards" aria-label="Multiplayer game options">
      <article className="spydex-room-card spydex-room-card--play">
        <div className="spydex-room-content">
          <div className="spydex-room-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8.5 16a5.5 5.5 0 0 1 7 0M12 20h.01"/></svg></div>
          <h2 className="spydex-room-title">Play <span>Online</span></h2>
          <p className="spydex-room-description">Make a room. Friends join with a code.</p>
          <button className="spydex-room-button" type="button" onClick={onCreateRoom}>Start a Room</button>
        </div>
      </article>
      <article className="spydex-room-card spydex-room-card--join">
        <div className="spydex-room-content">
          <div className="spydex-room-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 18h.01"/></svg></div>
          <h2 className="spydex-room-title">Join a <span>Room</span></h2>
          <p className="spydex-room-description">Got a party code? Jump straight in.</p>
          <button className="spydex-room-button" type="button" onClick={onJoinRoom}>Enter Code &amp; Join</button>
        </div>
      </article>
    </section>
  );
}
