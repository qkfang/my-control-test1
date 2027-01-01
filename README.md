# Brick Show

A small, friendly catalog where kids share what they built with bricks. Visitors add a build (title, nickname, description, story and a photo); an adult reviews it before it appears in the public catalog.

Plain Node ESM, no dependencies.

## Running

```
npm start
```

Then open http://localhost:3000/.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` | `./data` | Where data is kept |
| `ADULT_PASSWORD` | unset | Password adults use to sign in |

## Adult password

Adults publish builds directly and review what others have added. They sign in at `/sign-in` with the password in `ADULT_PASSWORD`. There is no default password: if it is unset or blank, adult sign-in is switched off and the page says so.

```bash
ADULT_PASSWORD='choose-something-long' npm start
```

```powershell
$env:ADULT_PASSWORD = 'choose-something-long'; npm start
```

Sessions are kept in memory for 12 hours, so restarting the server signs everyone out.

## Data

Build records are JSON files in `DATA_DIR/builds/` and photos are files in `DATA_DIR/photos/`, both named by random UUID. Writes are atomic and serialised. `data/` is git-ignored.

## Code layout

- `src/server.js`: `createApp({ dataDir, adultPassword })`, routing, static files (`public/` under `/static/`), 404/500 pages, security headers. `server.context` is `{ store, sessions, adultPassword }`.
- `src/routes/`: `catalog.js`, `add.js`, `auth.js`, `review.js`; each exports an array of `{ method, pattern, handler(request, response, params, context) }`.
- `src/store.js`: build storage (`create`, `get`, `list`, `approve`, `remove`, `readPhoto`).
- `src/sessions.js`: adult sessions (`isAdult(request)`).
- `src/layout.js`: `escapeHtml` and `page`.
- `public/styles.css`: the design system.

## Tests

```
npm test
```
