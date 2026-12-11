# Abhyasa Vidyalayam PTM Relay

Slot booking and live meeting relay for the PTM on Saturday 12 December 2026.
Parents pick one zero-wait route through all their children's teachers; teachers tap **Start meeting** to run a shared 5:00 timer; the office watches all 16 desks.

## Two ways to run it

- **Hostinger Premium (PHP + MySQL):** the `hostinger/` folder. Follow `HOSTINGER.md`. Rebuild the screens with `npm run build:php`; check the PHP side with `npm run test:php`.
- **Any Node 22 host:** `server/` and `client/` as described below.

## Run it (Node version)

```bash
npm install
cp .env.example .env        # then set SESSION_SECRET (openssl rand -hex 32) and ADMIN_MASTER_PIN
npm run seed:demo           # optional: 5 made-up children to try (PINs 301223, 802223, 601922, 002001, 101002)
npm run dev                 # server :4000, client :5173
```

Production on Hostinger: see `DEPLOY.md`. Elsewhere: `npm run build && npm start`; behind a proxy set `TRUST_PROXY=1`.

- `npm test` (also `PTM_SQLITE_DRIVER=node npm test` for the built-in driver) runs 25 server tests (PINs, siblings, 16-teacher roster, bundle buffers, 20-way booking race, relay rules).
- Server hosting steps: see `DEPLOY.md`.
- `npm run typecheck` checks the client.
- `e2e/ptm-relay.e2e.cjs` is a two-window Playwright check (parent and teacher). Run with `ADMIN_PIN=<your pin> node e2e/ptm-relay.e2e.cjs` while the server runs.

## How it differs from the blueprint

- Server is plain JavaScript (Node 22 ES modules), the client is React + TypeScript with plain CSS tokens (Wayfind theme), not Tailwind.
- Teacher desk PINs are random 4-digit codes made on first start; the office page lists them. Nothing secret is in the code.
- Sockets join rooms from the signed token on connect, so there is no `room:join` event to spoof.
- Extras: Telugu/English switch on parent pages, "Undo start" for a mistaken tap, a pause-desk switch, login rate limits, spreadsheet-formula-safe CSV export.
- Live updates use HTTP long-polling (Hostinger web plans have no WebSockets). SQLite uses better-sqlite3 when it installs, else Node 22 built-in `node:sqlite`.
- The Google font (Chivo Mono) loads from the internet. On a LAN with no internet the page falls back to the system monospace.
