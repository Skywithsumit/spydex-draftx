SPYDEXDRAFTX — ROOM CARDS

Includes React JSX, scoped CSS, and two WebP artwork crops from the approved visual reference.
Copy BattleCards.jsx, battle-cards.css and assets/ into the same folder in your project.
Import BattleCards and render it in place of the existing Play Online and Join a Room cards.

<BattleCards onCreateRoom={existingCreateRoomHandler} onJoinRoom={existingJoinRoomHandler} />

The handler names above are examples, not new functions. Connect to the actual existing callbacks or routes. If your app uses Next.js App Router, render this in an existing client component or add 'use client' where needed. For Next.js configurations that restrict global CSS imports, import battle-cards.css from the permitted layout or entry file.

This is a visual component, not a complete application. It does not implement or change room creation, code validation, networking, auth or backend. No existing source code was provided; integration and visual testing on the live website are still required. The artwork is cropped from the reference, so it is a close recreation rather than a pixel-perfect copy. The surrounding navbar, counters, background and browser chrome are intentionally not modified.
