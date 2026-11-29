# Releasing Spritecrew

The version lives in `package.json` (the server, web and desktop packages follow it). The app shows it in **Settings › About** (and the ⚙ button's tooltip), with the commit it was built from, so you can always tell what's running.

## Every pull request

Add a line under `## Unreleased` in `CHANGELOG.md`, written for the person using the app ("Pick a color when you hire a teammate"), not for the code. Start a line with "For developers:" when it only matters to people working on Spritecrew; the app's What's new list leaves those out.

## Cutting a release

1. On a fresh branch from `main`: `npm run release -- patch` (fixes), `minor` (features) or `major` (breaking changes to data, the API or `sbot`).
2. Check the diff: every `package.json`, the lockfile, and `CHANGELOG.md` with today's date.
3. Commit it as `Release X.Y.Z`, open a PR, and merge it once CI passes.
4. The Release workflow then tags the release commit `vX.Y.Z` and publishes a GitHub release with that version's changelog section. It does nothing when the version already has a tag.

## Deploying

Only `main` goes to the home Sprite. `npm run deploy -w server` refuses to run unless the checkout is on `main`, has no uncommitted changes and matches `origin/main`, so a branch can't overwrite a release. It passes the commit and build time to the server, which reports them in `/api/config`.

`-- --allow-branch` skips that check, for a throwaway Sprite only (set `HOME_SPRITE` to something other than your real home Sprite).

An open tab notices when the server it talks to is updated and offers **Reload**.

The deploy script runs commands on the Sprite over a WebSocket. If that can't connect (some sandboxes only proxy plain HTTPS), it stops with "failed on the Sprite" before changing anything that matters; deploy from a machine with direct network access instead.
