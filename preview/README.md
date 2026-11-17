# SecureVault — UI Preview

See **every UI page** (login, credentials panel, forgot-password, popup, options) without
Chrome, without the Java backend, and without the database.

## Quick start (recommended)

1. Double-click **`start-server.cmd`** (uses Python, PHP or Node — whichever is installed).
2. Your browser opens `http://localhost:8137/index.html` — the **UI preview gallery**.

Why a server? `http://localhost` is a *secure context*, which is required for WebCrypto
(`crypto.subtle`). That's what lets the mock decrypt and reveal the demo passwords, exactly
like the real extension does.

> You can also just double-click `index.html` — the UI still renders, but saved passwords
> show as `••••••••` dots and clipboard copy fails (browsers block those APIs on `file://`).

## What's in the gallery

| Card | What it shows |
|---|---|
| **Login & Registration** | Side panel login screen + "Create Account" modal. Any password works; known usernames map to their real database users (`maya_patel`, `daniel_kim`, … — 20 users total). After login, the frame follows the real redirect to the credentials panel. |
| **Credentials Panel** | The main vault UI — tabs, search, category chips, add form, detail modal, theme toggle. Serves Maya Patel's 8 credentials straight from the database export (one per category). When logged out it shows the login page (the real auth guard at work). |
| **Forgot Password** | The 3-step reset flow (identity → security questions → new password). Real usernames show that user's security questions; any answers are accepted. |
| **Toolbar Popup** | The 350px browser-action popup: recent credentials (latest `date_added`), quick search, export. |
| **Options / Settings** | Account, Security (questions, master key, login history), Preferences and Data tabs. |

Toolbar buttons:

- **🔓 Simulate Login / 🔒 Simulate Logout** — instantly switch the auth state of every frame
  to `maya_patel` / logged out (the session lives in `localStorage`, so the login form works too).
- **🔄 Reload All** — reload every frame.
- **🗑️ Reset Demo Data** — restore the seeded demo database (straight from the SQL export:
  20 users, 160 credentials, 40 sites, 8 categories, login history) and clear anything you
  added while clicking around.

## How it works

```
preview/
├── index.html        ← the gallery (start here)
├── demo-data.js      ← demo database, GENERATED from password_manager_export_final.sql
├── mock.js           ← chrome.* shim + fake API backend (serves demo-data.js)
├── refresh.ps1       ← re-generates demo data + re-syncs the page copies below
├── tools/
│   └── generate-demo-data.js   ← the SQL-export → demo-data.js parser
├── start-server.cmd  ← one-click local server
├── server.js         ← Node fallback server (used by start-server.cmd)
└── panels/ popup/ options/ utils/ icons/   ← copies of the real UI
                                             (with demo-data.js + mock.js injected first)
```

- `demo-data.js` is **generated from the real database export** (`password_manager_export_final.sql`).
  It mirrors the MySQL schema row for row — 20 users, 8 categories, 40 sites, 160 usernames,
  160 credentials, 180 security questions, 240 password-history rows and 501 login-history rows.
- `mock.js` is injected **before** every other script in the preview copies. It:
  - fakes `chrome.storage.local`, `chrome.runtime`, `chrome.tabs`, `chrome.sidePanel`
  - intercepts every `fetch()` to `API_CONFIG.BASE_URL` and answers with that data:
    - logins map known usernames to their real `user_id` (`maya_patel` → 1, `daniel_kim` → 2, …)
      and every list query is **scoped to that user**, just like the real API
    - the `/credentials` route performs the same JOIN as the app's query #1
      (credential × site × category × username)
    - adding a credential follows the `add_credential()` stored procedure
      (find-or-create site + username rows, then insert)
    - editing a password fires a `trg_password_history`-style password-history row
  - stores the master key after login — the real `login.js` never calls
    `SecureStorage.setMasterKey()`, which is why the credentials panel currently
    bounces straight back to login even with a working backend
- The **real extension files are never modified** — only these copies.
- Demo data (plus anything you add/delete in the preview) is kept in browser
  `localStorage`; "Reset Demo Data" wipes it. When the data itself changes (new
  `dataVersion`), every browser re-seeds automatically on the next reload.

## Keeping the preview in sync

The page copies are snapshots, and the demo data is a snapshot of the database. After you
edit the real UI **or** update the database export, regenerate everything:

```powershell
powershell -ExecutionPolicy Bypass -File preview\refresh.ps1
```

This:

1. regenerates `preview/demo-data.js` from `password_manager_export_final.sql` (needs Node;
   skipped with a note if Node isn't installed),
2. re-copies `panels/`, `popup/`, `options/`, `utils/`, `icons/`,
3. re-injects `demo-data.js` + `mock.js` into the five preview pages.

To regenerate only the demo data: `node preview\tools\generate-demo-data.js`.

### "The demo still shows the old UI!"

That's the browser's cache, not the files — the preview is served from disk fresh on every
request. Three safeguards are in place:

- `start-server.cmd` prefers the **Node** server, which sends `Cache-Control: no-store`.
- The gallery loads every iframe with a unique `?v=<timestamp>` URL, so cached pages can
  never be reused — even on `file://` or the Python fallback server.
- The mock database auto-reseeds whenever `DB_VERSION` or the demo data's `dataVersion`
  changes, so stale demo data in `localStorage` fixes itself.

If your browser still shows old pages (e.g. a tab that was open during an update), do one
hard refresh: **Ctrl+F5** (Windows) / **Cmd+Shift+R** (Mac).

## What is *not* previewable here

- The **content script** UI (`content/` — the in-page autofill bar and login-form
  detection), because it only runs inside real web pages.
- The **background service worker** (`background/background.js`).
- Real encryption-at-rest and the Java/MySQL backend — replaced by the mock.
