# Changelog

Spritecrew follows [semantic versioning](https://semver.org). Every pull request adds a line under **Unreleased**; `npm run release` turns that section into a numbered release. See [RELEASING.md](RELEASING.md).

## Unreleased

- Version number in the app (☰ menu and Settings › About), a What's new list, and a Reload prompt when the server is updated under an open tab.
- `npm run deploy` only deploys a clean checkout of `main` that matches GitHub, and records the commit it deployed.
- `npm run release -- patch|minor|major` bumps the version and dates the changelog.

## 0.1.0 - 2026-11-28

- First release: hire teammates on their own Fly Sprites, chat with them, and approve every write through the approval desk.
- Connectors menu with a searchable catalog, Lock to desk, and OAuth, key and custom API connectors.
- Terminal tab with a live shell on each teammate's Sprite.
- Routines that the server fires on schedule, in your time zone.
- Memory (`MEMORY.md`) and checkpoints with roll back.
- Handoffs between teammates, with an approval card for each one.
- Group chats with @mentions; the Crew room has everyone.
- Live preview of anything a teammate serves on `$PORT`.
- Always-allow rules from an approval card, listed with usage counts in the Rules tab.
- Activity and cost per teammate.
- Connector picks: reads from picked connectors run without asking.
- Markdown replies, folded tool steps, profile colors, resizable sidebar and the ☰ menu.
- Bots can ask (with your OK) to add routines and rules from chat.
- The desk Sprite is woken before an approved request runs.
