# Base Rush

A small browser arcade prototype for the Base ecosystem.

## Run locally
```bash
npm install
npm run dev
```

## Build
```bash
npm run build
```

## Current MVP
- Endless runner gameplay
- Keyboard (Space / Arrow Up / W) and touch controls
- Blue token collection and red obstacle collision
- Score and local personal best
- No wallet connection or onchain transaction required

## Next milestones
1. Add server-side score validation and a global leaderboard using Cloudflare Workers + D1.
2. Add optional wallet sign-in.
3. Consider onchain achievement attestations after gameplay and anti-cheat rules are tested.

Do not store private keys or request seed phrases. Never submit unvalidated client scores as onchain achievements.
