# SPYDEXDRAFTX — Battle Room Lobby UI

Responsive React JSX/CSS visual recreation of the provided reference. Requires React and `lucide-react` (`npm install lucide-react` if not already installed). Copy the folder into your frontend and import `BattleLobby` from `./BattleLobby`. Supports modern bundlers that import CSS and WebP assets (e.g. Vite). For Next.js, place in a client component and adapt image imports to `.src` or your existing public assets convention.

## Integrate without changing game behavior
- Pass `roomTitle` (e.g. `Keelxxy4x’s`, without the final word Battle), `roomCode`, `mode`, `universe`, `teamSize`, `turnSeconds`, `players`, `capacity`, `onlineCount`, `isLive`, `isHost`, `canStart`, `busy`, and `notice` from your existing room state and permissions. Each player: `{ id, name, avatar, isHost, online }`. No mock room data is used by the component.
- Wire `onBack`, `onSettings`, `onLeave`, `onCopyCode`, `onCopyInvite`, `onInvite`, `onShowQR`, `onStart` to your existing handlers. These are intentionally not reimplemented. Missing handlers disable the relevant button. `canStart` defaults to false; preserve actual start eligibility and server-side validation. The example below assumes your existing application exposes the named variables; adapt to the actual interface.

```jsx
<BattleLobby
  roomTitle={`${hostName}’s`}
  roomCode={room.code}
  mode={room.modeLabel}
  universe={room.universeLabel}
  teamSize={room.teamSize}
  turnSeconds={room.turnSeconds}
  players={players}
  capacity={room.capacity}
  onlineCount={onlineCount}
  isLive={isLive}
  isHost={isHost}
  canStart={canStart}
  busy={isStarting}
  notice={existingNotice}
  logoSrc={existingLogo}
  onBack={handleBack}
  onSettings={handleSettings}
  onLeave={handleLeaveRoom}
  onCopyCode={handleCopyCode}
  onCopyInvite={handleCopyInviteLink}
  onInvite={handleInviteFriends}
  onShowQR={handleShowQR}
  onStart={handleStartDraft}
/>
```

Keep existing modals, toast notifications, realtime connections, authentication, join limits, and navigation outside or around this presentation component. If your lobby has extra actions, keep them too. Do not replace your actual lobby state with the screenshot values. Host avatar and logo should use existing user/brand assets; a cropped host-avatar sample is provided only as an optional design reference.

## Artwork and fidelity
The decorative WebP crops come from the generated reference; the moon, gradients, borders and all text and controls are actual CSS/JSX. Crops are approximate, not original clean layered artwork; replace with suitable licensed clean art for production. The phone status bar and browser address bar are not part of the site. Exact pixel matching depends on actual font assets, screen sizes and integrating with the existing site. No existing website repository was supplied, so this is not a deployed or end-to-end tested patch.

## Checks before deploy
Verify all existing handlers, room capacity and live updates, disabled start for non-eligible hosts, invite clipboard and QR contents, leave confirmation, settings permissions, keyboard focus and mobile/desktop layout. Existing server authorization must stay unchanged.
