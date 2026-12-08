# VOZZA

Worldwide voice rooms with gifts, voice challenges and a short-video feed.
React + TypeScript + Vite, with **Supabase** for auth, database, storage and backend functions.

## What is in this repo

```
index.html            app shell, loads /vozza-config.js before the bundle
server.js             zero-dependency static server (PORT, SPA fallback, /healthz)
src/lib/types.ts      domain types, gift catalog, Gold pricing, country list
src/lib/api.ts        backend facade: Supabase implementation + local demo implementation
src/lib/demoDb.ts     localStorage demo store (used when Supabase is not configured)
src/lib/supabaseClient.ts  Supabase client, runtime config first, build env second
src/hooks/useMic.ts   real microphone capture with a live level meter
src/screens/          Auth, Discover, Room, Videos, Challenges, Profile
supabase/schema.sql   full schema: tables, RLS, RPCs, storage bucket, realtime
Dockerfile            multi-stage Alpine image, runs as a non-root user
```

## Features

- **Voice rooms** — create a room for a country or Worldwide, join as listener/speaker,
  request the mic, host moderation (mute, move to listener, remove).
- **Gifts** — Rose (1), Heart (5), Crown (20) Gold. Host receives 70% of every gift as earnings.
- **Trending** — rooms are ranked by Gold received, with live listener counts.
- **Chat history** — room messages are stored and reloaded when you come back.
- **Free Gold** — a rewarded-ad flow grants 2 Gold per view, capped at 10 per day.
- **Voice challenges** — join a challenge, get votes, most votes wins the prize Gold.
- **Short videos** — upload from the phone camera/gallery, lazy-loaded feed, one video plays at a time.
- **Mobile-first** — safe-area aware bottom navigation, 44px touch targets, responsive layouts.

## 1. Run locally

```bash
npm install
npm run dev        # http://localhost:3000
```

Without Supabase credentials VOZZA runs in **demo mode**: everything works locally and data is
stored in your browser. A "Demo mode" badge is shown so this is never mistaken for the real backend.

## 2. Connect your own Supabase project

1. Create a project at https://supabase.com (the free plan is enough).
2. Open **SQL Editor → New query**, paste the whole of `supabase/schema.sql` and run it.
   It creates every table, Row Level Security policy, the gift/ad/like functions, the public
   `videos` storage bucket and realtime for rooms. Re-running it is safe.
3. In **Project Settings → API** copy:
   - Project URL → `SUPABASE_URL`
   - `anon` `public` key → `SUPABASE_ANON_KEY`
4. Add both in AppJet **Settings → Environment variables** for this branch, then redeploy.

`server.js` exposes those two values to the browser through `/vozza-config.js`, so no rebuild is
needed when they change. The `anon` key is public by design — all protection comes from the RLS
policies in `supabase/schema.sql`. **Never** put the `service_role` key in this app.

For local development you can instead create `.env.local`:

```
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

### Email confirmation

Supabase requires email confirmation by default. For fast testing you can turn it off in
**Authentication → Providers → Email → Confirm email**, or keep it on and click the link
Supabase sends before signing in.

## 3. Video uploads and playback

- Uploads go straight to Supabase Storage (`videos` bucket, public read, 100 MB limit per file).
- Files are stored under `<user-id>/<timestamp>-<name>`, which the storage policy enforces.
- The app caps a single upload at 60 MB in the picker and shows real progress.
- The feed only renders the video near the viewport, only one plays at a time, videos use
  `preload="metadata"`, `playsInline` and a poster, so mobile data stays low.
- For the smoothest playback on slow networks, keep clips short (15–60s) and upload MP4 (H.264).

## 4. Deploy

The Dockerfile builds the app and serves it on `PORT` (3000) from `server.js`.
Run the checks first:

```bash
npm run build
node -e "require('http').get('http://127.0.0.1:3000/healthz')" # after npm start
```

## 5. Gold economy (all free, no paid services)

| Item | Value |
| --- | --- |
| Signup bonus | 50 Gold |
| Rose / Heart / Crown | 1 / 5 / 20 Gold |
| Host share of gifts | 70% |
| Free Gold per ad | 2 |
| Free ads per day | 10 |
| Gold price if ever enabled | ₦50 or $0.05 per Gold |

No payment provider is connected and no paid service is activated. The rewarded-ad flow is a
simulated ad modal; wiring a real ad network later only needs `api.claimAdGold()` kept as is.
