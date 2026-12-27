# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

"Sacada" is a multi-user speed-reading trainer (UI, prompts, error messages and docs are in Brazilian Portuguese — keep new user-facing text in pt-BR). A Node HTTP server serves a vanilla single-page app, stores users, preferences, texts, and results in MySQL (`mysql2/promise`), and calls OpenRouter to generate texts and comprehension quizzes.

## Commands

- `npm install` — install dependencies (`mysql2`, `web-push`). `mysql2` is pinned to 3.25.0: from 3.26 on it refuses `caching_sha2_password` logins without TLS (the MySQL 8 default used in `docker-compose.yml`) unless `allowPublicKeyRetrieval` is set
- `npm start` — run the server (`node server.js`), default http://localhost:3000 (binds to 127.0.0.1 only)
- `npm run dev` — same with `node --watch` auto-restart
- Requires Node >= 18 and a running MySQL 8+ / MariaDB database. There is no build step, no linter and no test suite.
- `docker compose up -d --build` — runs MySQL 8 + Sacada together (`docker-compose.yml`).
- `Dockerfile` copies `package.json`, `package-lock.json`, `server.js`, `db.js`, `push.js`, `public/` and `seed/`. New top-level runtime files need a `COPY` line.
- `data/resultados.json`, `data/.auth-secret`, `node_modules/` and `.env` are gitignored.

Config comes from `.env` (see `.env.example`): `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` (default `google/gemini-2.5-flash`), `QUIZ_PERGUNTAS` (clamped 5–15), `GOOGLE_BOOKS_API_KEY` (optional, book search), `VAPID_SUBJECT` (push contact), `PORT`, `HOST` (default `127.0.0.1`; `0.0.0.0` in containers), MySQL (`MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`, or `MYSQL_URL` / `DATABASE_URL`, plus `MYSQL_SSL`), initial admin (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`), `AUTH_SECRET`, plus undocumented `OPENROUTER_BASE_URL`. `server.js` has its own tiny `.env` parser; real environment variables take precedence. Without an OpenRouter API key the app still works with existing texts; only AI generation is disabled. Restart after editing `.env` (`--watch` does not watch it).

## Architecture

- `db.js` — MySQL pool (`mysql2/promise`), connection retry on startup, schema initialization (`app_config`, `users`, `texts`, `results`, `books`, `reading_logs`, `push_subs`, `reminder_log`), async `crypto.scrypt` password hashing (`scrypt$salt$hash`), `auth_secret` persistence in `app_config`, automatic initial admin creation from `ADMIN_EMAIL`/`ADMIN_PASSWORD` when no admin exists, and one-time import of `data/textos.json` (or `seed/textos.json`) and `data/resultados.json` into MySQL when empty.
- `server.js` — plain `http` server. `/api/*` goes to the `api()` router (manual `if` matching on pathname/method); everything else is static from `public/` with a path-traversal guard. Errors are thrown via `httpErr(status, msg)` and the message is returned to the browser as `{error}`, so messages must be user-readable; errors without a status become a generic 500 and are logged.
- `public/index.html`, `public/styles.css`, `public/app.js` — vanilla SPA (no framework, no build step). Hash routing switches between `<section class="view" id="v-<name>">` (`#inicio`, `#fundamentos`, `#teste`, `#guia`, `#rsvp`, `#schulte`, `#flash`, `#periferia`, `#busca`, `#treino`, `#livros`, `#biblioteca`, `#historico`, and admin-only `#usuarios`) inside a collapsible sidebar shell (`.sidebar`, state in `sacada_sidebar`) with a mobile slide-over drawer. Helpers `$`/`$$` are querySelector shortcuts; each exercise keeps state in a one-letter global object (`G` guia, `R` rsvp, `S` schulte, `F` flash, `P` periferia, `B` busca, `TS` teste, `LB` biblioteca, `BK` livros) with prefix-named functions (`gdTick`, `rsLoad`, `scStart`…). User UI preferences (`theme`, `sidebar`, `read`, `pf_w`, `tr_bpm`, `tr_lvl`, `tr_help`) are persisted per user in MySQL (`users.prefs` via `PATCH /api/me/prefs`) and cached in `localStorage` (`sacada_*`). Styling uses CSS tokens under `:root`, `:root[data-theme="sepia"]`, and `:root[data-theme="dark"]` with editorial warm paper neutrals, Focus Mode (`body.focus-mode`, shortcut `F`/`Esc`), playback dimming (`body.is-playing`), Geist/Geist Mono for UI, and Literata (`--read`) for reading text and editorial headings.

### Multi-user Auth & Permissions

- Closed system: no public sign-up. Only active users created by an admin (plus the initial admin bootstrapped from env vars) can log in via `POST /api/login` (`{ email, senha }`).
- Tokens have the format `uid.tokenVersion.exp36.hmac` signed with HMAC-SHA256 (`AUTH_SECRET` or `app_config.auth_secret`). `getAuthUser()` validates the signature, expiration, `users.active === 1`, and `users.token_version` on every authenticated request. Password changes, role changes, and deactivation bump `token_version`, revoking existing sessions immediately.
- Login failures are rate-limited in memory per IP (5 attempts -> 15 min block), using `X-Forwarded-For` behind reverse proxies.
- `results` are strictly scoped to `user_id`.
- `texts` support shared base/admin texts (`is_seed = 1, user_id = NULL`) and private user texts (`is_seed = 0, user_id = owner`). Regular users see shared texts + their own private texts and can only edit/regenerate quizzes/delete texts they own; admins can manage any text and mark new texts as shared.

### Books & Reading Goal

- A book's current page is never stored: it is always `books.start_page + SUM(reading_logs.pages)`. `start_page` (where the user was when registering the book) does not count toward the goal. Changes that depend on it go through `withBook()` (transaction + row lock).
- `reading_logs.day` is the user's local date (`YYYY-MM-DD`) sent by the browser; read it with `DATE_FORMAT` to avoid timezone shifts. Weeks run Monday to Sunday.
- `books.finished_day` (DATE) is required when `status = 'concluido'`: the latest log day when the last page is logged, or the date the user enters in the form. The yearly counter is based on it. `migrateFinishedDay()` in `db.js` converts the legacy `finished_at` column, which is no longer used.
- The goal lives in `users.prefs.goal` (`{ period: 'dia' | 'semana', pages }`) and sums all books. The reading streak is separate from the exercise streak, and clearing results does not touch books.
- Catalog search runs through the server (`searchBooks()`): Google Books first when `GOOGLE_BOOKS_API_KEY` is set, Open Library as fallback and to fill a missing cover/page count on ISBN lookups. Catalog covers are referenced as `{ gb: volumeId }` or `{ ol: coverId }`, never by client-supplied URL. Covers are stored as blobs in `books.cover` (300 KB max) and need the auth header, so the client loads them with `fetch` + object URLs.

### PWA & Boot

- `<body class="locked booting">`: `#splash` covers everything until `boot()` resolves the session, so the login form never flashes for logged-in users. `showSplash()` / `hideSplash()` / `failSplash()` control it.
- `public/sw.js` serves the interface cache-first; `/api` is never cached. `serveWorker()` replaces `__VERSAO__` with a hash of `public/`, so any change there produces a new worker and the client offers "Atualizar". While developing, click it (or bypass the service worker in DevTools) to see changes. New files needed offline go in `SHELL`.
- Icons in `public/icons/` are derived from `logo.png`; the splash redraws the logo as inline SVG.

### Reminders (Web Push)

- `push.js`: VAPID keys live in `app_config.vapid_keys` (changing them invalidates every subscription). `tick()` runs every minute and compares each user's local time (`users.prefs.notif`: `{ tz, leitura: {on,time}, treino: {on,time} }`) with a 10-minute window; it skips activities already done that day. `reminder_log`'s primary key guarantees one send per kind and day.
- Endpoints are client-supplied URLs the server POSTs to, so they are restricted to known push services (`PUSH_HOSTS`). `createPush(pool, deliver)` accepts a fake sender for testing.
- Permission can only be requested from a user gesture (saving the "Lembretes" dialog). Logging out unsubscribes the device on the server.

### API

`GET /api/health` · `GET /api/auth` · `POST /api/login` · `GET /api/me` · `PATCH /api/me/prefs` · `POST /api/me/password` · `GET /api/status` · `GET|POST /api/textos` · `DELETE /api/textos/:id` · `POST /api/textos/gerar` · `POST /api/textos/:id/questionario` · `GET|POST|DELETE /api/resultados` · `GET|POST /api/livros` · `PATCH|DELETE /api/livros/:id` · `GET /api/livros/busca?q=` · `GET /api/livros/:id/capa` · `POST /api/livros/:id/leituras` · `DELETE /api/leituras/:id` · `GET /api/push` · `POST|DELETE /api/push/aparelho` · `POST /api/push/teste` · Admin only: `GET|POST /api/admin/users` · `GET /api/admin/users/:id/stats` · `PATCH|DELETE /api/admin/users/:id`. Text limits: 80–6000 words, request body 1 MB.
