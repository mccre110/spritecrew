# Spritecrew marketplace

Each `*.json` file here is a teammate anyone can add to their crew in one click.
To share yours, open a PR adding a file, or host a JSON array of these as a
registry. Anyone can add its URL under **Settings › Marketplace**, or the server
can list it in `CREW_REGISTRY_URLS` (comma-separated).

| field | |
|---|---|
| `id` | unique slug |
| `name` | default display name |
| `tagline` | one line for the gallery card |
| `author` | who wrote it |
| `agent` | `claude`, `codex` or `gemini` |
| `color` | optional profile color, `#rrggbb` (a second copy, or a clash with a teammate you have, gets a free color) |
| `desktop` | optional `true` to give it a screen with a browser when hired |
| `connectors` | providers it expects, e.g. `github`, `slack_bot` |
| `role` | the role prompt (becomes CLAUDE.md / AGENTS.md on the Sprite) |
| `setup` | optional shell run once on the new Sprite |
| `starters` | optional example first messages |

Templates hold no credentials. They can only ask for Connectors, and every write still needs your approval.
