# AGENTS.md

Notes for coding agents working on this repo. See `README.md` for what Spritecrew does.

## Layout

- `server/` Node 24 Express + WebSocket server (ES modules, no build step). `src/crew.js` runs bots and the approval queue; `src/backends/` has the `sprites`, `docker` and `local` backends.
- `web/` React 19 + Vite chat UI, built with Tailwind v4 and [shadcn/ui](https://ui.shadcn.com) (plain JSX, `web/components.json`). shadcn components live in `web/src/components/ui/`; add new ones with `npx shadcn add <name>` from `web/` (check its imports still use `@/lib/utils`). Style with Tailwind utilities in the JSX; recipes the thread and the group room share (bubbles, approval cards, avatars) are in `web/src/lib/styles.js`, and `web/src/styles.css` holds only the theme tokens and base rules. Dialogs and the teammate panel go through `web/src/Modal.jsx`. `npm run build` writes `web/dist`, which the server serves.
- `bot/` files copied onto each bot: `sbot` (the only way out), `ROLE_TEMPLATE.md`, and `mock-agent.mjs` for local mode.
- `e2e/` Playwright tests, `server/test/` `node:test` tests, `marketplace/` built-in teammate templates (extra registries come from Settings › Marketplace and `CREW_REGISTRY_URLS`, see `server/src/marketplace.js`), `desktop/` Electron wrapper, `docker/` the Sprite stand-in image.

## Run

Needs Node 24+. `npm install`, then `npm run dev:mock` (no accounts needed). `npm run dev:docker` and `npm run dev` use Docker and real Sprites.

## Check your work

Run all three before you open a PR. CI runs the same on every PR and on `main`.

```bash
npm run format        # Prettier; CI runs npm run format:check
npm test              # server tests; the Docker one skips without a daemon, but runs in CI
npx playwright install chromium && npm run test:e2e   # browser tests against a local-mode server on :8790
```

There is no linter or typechecker. Plain JavaScript, single quotes, 160-column lines (`.prettierrc.json`).

## Conventions

- Add a server test for server behaviour and a Playwright test for anything you can click. Tests use temp `CREW_DATA` dirs (`server/test/helpers.js`); never write to `data/`.
- Every outside-world call from a bot must go through `sbot` and the approval queue. Don't add a path that skips it, and keep server-side validation in `src/requests.js` strict.
- Update `README.md` when you add or change a user-facing feature, and add a line under `## Unreleased` in `CHANGELOG.md` (see `RELEASING.md`).
- Only `main` is deployed to the home Sprite (`npm run deploy` enforces it). Never deploy a branch there.
- Never commit `.env` or anything under `data/`.
