# Habits Together · 毛孩與我們

A shared tracker for cat care, household chores and personal habits, installed on iPhone as a full-screen PWA. We use it daily for our three cats and the housework.

貓咪照護、家事和個人習慣的打卡 App，裝在 iPhone 主畫面上，每天照顧家裡三隻貓時都在用。

> The live app is login-only, so there is no public demo. This repository is the full source.

---

## Why I built this

With three cats and two people, it was easy to lose track: has anyone brushed the cats' teeth this week? When was the bathroom last cleaned? I wanted one place that shows what was done, who did it, and what is overdue, and that reminds us before things slip.

## Features

- **Today screen:** a card for each cat (brushing, teeth, treats, play…) plus household chores; tap to tick, and each tick shows who did it
- **"Every N days" schedules** per item; overdue items turn red with a "N days" badge
- **Habits section** for personal habits (running, badminton…) with start time, minutes and distance
- **Optional items** that are never marked overdue
- **History:** a month calendar shaded by how much was done, filters per cat / chores / habits, monthly stats per person and per item, and a habit log
- **Backfill** for the last 7 days, marked as such
- **Push notifications:**
  - when one person finishes tasks, the other gets one combined message (ticks within 20 seconds are batched)
  - every night at 8 pm, one reminder of everything overdue, skipped when nothing is
- **Roles:** an editor can tick and change settings; a viewer can only watch
- **Settings:** add or archive cats, edit items, icons and schedules
- **Face ID login** (passkeys), with a Google sign-in fallback

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | Vanilla JavaScript, HTML, CSS, no framework; installable PWA with a service worker |
| Backend | Cloudflare Pages Functions (serverless) |
| Scheduled job | Cloudflare Worker with a cron trigger for the nightly reminder |
| Database | Cloudflare D1 (SQLite) |
| Auth | WebAuthn passkeys (`@simplewebauthn/server`), Cloudflare Access JWT check (`jose`) |
| Push | Web Push written from scratch with WebCrypto (VAPID + `aes128gcm`) |
| Hosting | Cloudflare free tier, running at zero cost |

## Engineering notes

- **One API shape:** every write returns the full app state (`lib/state.js`), so the screen always matches the database without extra requests.
- **Push batching:** after a tick, the request waits 20 seconds with `waitUntil`; only the newest tick sends, listing everything done since the last push.
- **Cron outside Pages:** Pages Functions can't run on a schedule, so a separate Worker (`cron/`) shares the same D1 database and reminder code.
- **Taiwan time throughout:** dates are calculated in UTC+8 so "today" and "overdue" match the user's day, not the server's.
- **Security:** strict Content-Security-Policy, HTTP-only session cookies, one-time WebAuthn challenges, server-side role checks for viewers.
- **Safe schema changes on live data:** all changes are additive and kept in `migrations/`.

## Project structure

```
functions/   API routes: state, logs, entries, cats, tasks, history, push, login…
lib/         shared server code: auth, sessions, state, reminders, Web Push, Taiwan time
cron/        the nightly reminder Worker
public/      the PWA: index.html, js/, css/, icons, service worker
migrations/  SQL changes to existing tables
schema.sql   database schema
```

## Run locally

Needs Node.js and a Cloudflare account (free).

```bash
npm install
npm run db:local     # create the local D1 database
npm run dev          # http://localhost:8797
```

Secrets go in `.dev.vars` (not committed): `ALLOWED_EMAILS` and `VAPID_PRIVATE_JWK`.

Deploy the app with `npm run deploy` and the reminder with `npx wrangler deploy --config cron/wrangler.toml`.

## Credits

The cat illustration used for the app icon is licensed artwork.
