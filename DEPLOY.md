# Deploying

The recommended route for a Hostinger Premium plan is **HOSTINGER.md** (PHP + MySQL, no extra cost).
The notes below are for a host that can run Node.js (`server/` + `client/`).

This version uses HTTP long-polling or WebSockets as the host allows. The screens are committed in `client/dist`, so
the host does not need to build them. Run `npm run build` and commit `client/dist` whenever the screens change.

## 1. Create the web app
1. In your host's panel, create a **Node.js app** (Hostinger shows this only on some paid plans).
2. Connect GitHub and pick the repo `abhyasa-ptm-relay` and the branch `main`.
3. Leave the **root directory** empty (the app is the whole repo).
4. Choose Node.js **22.x** (or 24.x).
5. Entry file: `server/src/index.js`. Start command: `npm start`.
6. Use the subdomain `ptm.abhyasahub.com` (create it as its own Web App, then deploy here).

## 2. Environment variables (in the app's settings)
| Name | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `SESSION_SECRET` | a long random text, 64 characters or more |
| `ADMIN_MASTER_PIN` | your 6-digit office PIN |
| `DATABASE_PATH` | an absolute path **outside** the deployed folders, for example `/home/<your-hostinger-user>/ptm-data/ptm.db` |
| `TRUST_PROXY` | `1` |

Redeploys overwrite the app folder, so the database must live outside it. Create the `ptm-data` folder once in
File Manager (your home folder, next to `public_html`).

## 3. Check it
- Open `https://ptm.abhyasahub.com/api/health`. It should show `{"ok":true}`.
- The app log should say `SQLite driver: ...`. Either driver is fine: `better-sqlite3` if it installed,
  otherwise Node's built-in `node:sqlite` (the app switches by itself).
- Do the test run in the README before PTM day. Back up `ptm.db` from File Manager before and during the day.
