# Spritecrew marketplace

Each `*.json` file here is a teammate anyone can add to their crew in one click.
To share yours, open a PR adding a file, or host a JSON array of these and set
`CREW_REGISTRY_URLS` (comma-separated) so the app lists it too.

| field | |
|---|---|
| `id` | unique slug |
| `name` | default display name |
| `tagline` | one line for the gallery card |
| `author` | who wrote it |
| `agent` | `claude`, `codex` or `gemini` |
| `connectors` | providers it expects, e.g. `github`, `slack_bot` |
| `role` | the role prompt (becomes CLAUDE.md / AGENTS.md on the Sprite) |
| `setup` | optional shell run once on the new Sprite |
| `starters` | optional example first messages |

Templates hold no credentials. They can only ask for Connectors, and every write still needs your approval.
