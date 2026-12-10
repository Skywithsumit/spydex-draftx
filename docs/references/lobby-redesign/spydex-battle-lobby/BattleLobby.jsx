import React from 'react';
import { ArrowLeft, Settings, LogOut, Crown, Copy, Zap, Layers, Users, Timer, Info, Plus, Share2, QrCode, Play, ChevronsRight } from 'lucide-react';
import './battle-lobby.css';
import leftWarrior from './assets/left-warrior.webp';
import rightWarrior from './assets/right-warrior.webp';
import sakura from './assets/sakura.webp';
import landscape from './assets/landscape.webp';
import torii from './assets/torii.webp';
import logo from './assets/logo.webp';

// Presentation only. Supply authoritative room state, permissions and existing callbacks.
export default function BattleLobby({ roomTitle, roomCode, mode, universe, teamSize, turnSeconds, players = [], capacity, onlineCount, isLive, canStart = false, isHost = false, busy = false, notice, logoSrc = logo, onBack, onSettings, onLeave, onCopyCode, onCopyInvite, onInvite, onShowQR, onStart }) {
  const unavailable = (fn) => typeof fn !== 'function';
  return <section className="sd-lobby" aria-label="Battle room lobby" style={{'--sd-landscape':`url(${landscape})`}}>
    <header className="sd-top">
      <button className="sd-icon sd-green" aria-label="Back" onClick={onBack} disabled={unavailable(onBack)}><ArrowLeft/></button>
      <img className="sd-logo" src={logoSrc} alt="Spydex"/>
      <span className="sd-spacer"/>
      <button className="sd-icon sd-green" aria-label="Room settings" onClick={onSettings} disabled={unavailable(onSettings)}><Settings/></button>
      <button className="sd-leave sd-pink" onClick={onLeave} disabled={unavailable(onLeave)}><LogOut/> Leave Room</button>
    </header>
    <div className="sd-hero">
      <img className="sd-warrior sd-left" src={leftWarrior} alt=""/>
      <img className="sd-warrior sd-right" src={rightWarrior} alt=""/>
      <img className="sd-sakura" src={sakura} alt=""/>
      <img className="sd-torii" src={torii} alt=""/>
      <div className="sd-moon" aria-hidden="true"/>
      <div className="sd-hero-content">
        <Crown className="sd-crown" aria-hidden="true"/>
        <h1>{roomTitle} <em>Battle</em></h1>
        <button className="sd-code sd-pink" onClick={onCopyCode} disabled={unavailable(onCopyCode)} aria-label={`Copy room code ${roomCode}`}><span>Room Code:</span> <strong>{roomCode}</strong><Copy/></button>
        <div className="sd-meta"><span><Zap/>{mode}</span><span><Layers/>{universe}</span><span><Users/>Team Size: {teamSize}</span><span><Timer/>Turn: {turnSeconds}s</span></div>
        <div className="sd-live sd-green" role="status"><b><i className={isLive?'sd-dot':'sd-dot sd-off'}/>{isLive?'Live Room':'Room Offline'}</b><span>·</span><span>{onlineCount} Online</span></div>
      </div>
    </div>
    <main className="sd-panel">
      <img className="sd-panel-sakura" src={sakura} alt=""/>
      <h2><Users/> Players <span>({players.length}/{capacity})</span></h2>
      {notice && <p className="sd-notice"><Info/>{notice}</p>}
      <div className="sd-line"/>
      <div className="sd-players">
        {players.map(p => <article key={p.id} className={'sd-player '+(p.isHost?'sd-host':'')}>
          {p.avatar ? <img className="sd-avatar" src={p.avatar} alt=""/> : <div className="sd-avatar sd-avatar-fallback">{String(p.name||'?').slice(0,1).toUpperCase()}</div>}
          <div className="sd-player-info"><strong>{p.isHost && <Crown className="sd-mini-crown"/>}{p.name} {p.isHost && <span>(Host)</span>}</strong><div className={p.online?'sd-status':'sd-status sd-off-status'}><i className={p.online?'sd-dot':'sd-dot sd-off'}/>{p.online?'Online':'Offline'}</div></div>
        </article>)}
        {players.length < capacity && <button className="sd-invite-slot" onClick={onInvite} disabled={unavailable(onInvite)}><span className="sd-plus"><Plus/></span><span><strong>Invite a Player</strong><small>Share the room code to join</small></span></button>}
      </div>
      <div className="sd-line"/>
      <div className="sd-actions">
        <button className="sd-green" onClick={onCopyInvite} disabled={unavailable(onCopyInvite)}><Copy/>Copy Invite Link</button>
        <button className="sd-green" onClick={onInvite} disabled={unavailable(onInvite)}><Share2/>Invite Friends</button>
        <button className="sd-green sd-wide" onClick={onShowQR} disabled={unavailable(onShowQR)}><QrCode/>Show QR Code</button>
      </div>
      {isHost && <button className="sd-start sd-pink" onClick={onStart} disabled={!canStart || busy || unavailable(onStart)}><Play/><span>{busy?'STARTING…':'START DRAFT'}</span><ChevronsRight/></button>}
    </main>
  </section>;
}
