# Spritecrew

**An open alternative to Grok Bot: a crew of always-on AI teammates, each living on its own [Fly.io Sprite](https://fly.io/sprites/).**

You "hire" a teammate, give it a role, and message it like a coworker. Each teammate is a real Linux computer (a Sprite) running the coding agent you already pay for (Claude Code, Codex or Gemini CLI). It can clone repos, run code and keep files between messages. When it wants to touch the outside world (open a GitHub issue, post to Slack) it **stops and asks you first**.

Built for [Fly.io Hacksgiving 2026](https://fly.io/hacksgiving/). Landing page: [mccre110.github.io/spritecrew](https://mccre110.github.io/spritecrew/) (source in `site/`, built with React and shadcn/ui; images and the demo video live in `docs/img/`).

<p align="center">
  <img src="docs/screenshots/approval.png" alt="A teammate asks before filing a GitHub issue: the approval card shows the request and Approve, Always allow and Deny buttons" width="66%">
  <img src="docs/screenshots/phone.png" alt="The same thread on a phone after approving, with a link to the new issue" width="22%">
</p>
<p align="center">
  <img src="docs/screenshots/welcome.png" alt="First run: hire a ready-made teammate from the marketplace or build your own" width="66%">
</p>

## Why it's different

- **Your agents never hold your keys.** Bots call GitHub, Kagi and Slack through [Sprites Connectors](https://docs.fly.io/sprites/concepts/connectors). The Sprite sends no token; the Connector adds it on the way to the provider. Spritecrew goes one step further: the Connectors only trust a separate *approval desk* Sprite, so a bot can't reach them at all except through you.
- **Bring your own model.** Each teammate runs a CLI agent that ships on Sprites. Log in once on the Sprite with your existing subscription, or pass a key.
- **Open source, open marketplace.** Teammates are plain JSON templates (`marketplace/`): twelve built in, from a PR fixer and a QA tester with its own desktop to a docs writer, a data analyst and a code tutor. A template can set its profile color and turn on a desktop. Share yours with a PR, or host a registry and add it in **Settings › Marketplace**.

## Deploy it

The whole crew runs on Fly: one "home" Sprite hosts the server and approval queue, and every teammate gets its own Sprite. Your laptop or phone is just a browser. You need Node 24+ and a [Sprites](https://sprites.dev) account.

```bash
git clone https://github.com/mccre110/spritecrew && cd spritecrew
npm install
echo "SPRITES_TOKEN=<your token>" > .env   # from sprites.dev/account, or `sprite org auth`
npm run deploy -w server                   # add `-- --public` to open the URL beyond your Fly org
```

The script creates the `crew-home` Sprite, uploads the app, builds it, starts it as a Sprites service and prints the link to open (your Sprite's URL plus `?token=...`). Open it and keep it private: the token is what lets you approve your bots' actions. Re-run the same command to update; the link stays the same.

Then, in the app:

1. **Hire a teammate** and pick its agent (Claude Code, Codex or Gemini CLI).
2. **Sign it in** once: open its **Terminal** tab and run `claude` (or `codex`, `gemini`) to log in with your subscription.
3. **Add connectors** from **+ Add connector** in the sidebar (GitHub, Slack, Kagi, ...). The approval desk Sprite is created for you, and new connectors are locked to it automatically.

The deploy only ships a clean checkout of `main` that matches `origin/main`, and it needs a direct network connection to the Sprite (see `RELEASING.md`).

## How it works

```
 you ── chat UI (React) ── Spritecrew server ──┬── Sprite "crew-octo"   (Claude Code + role prompt)
                                              ├── Sprite "crew-herald" (Codex + role prompt)
                                              └── Sprite "crew-desk"   ── Connector gateway ── GitHub / Slack
```

1. **Teammate = Sprite.** Creating a bot creates a Sprite, writes its role into `~/work/CLAUDE.md` / `AGENTS.md` / `GEMINI.md`, and installs `sbot`.
2. **Turn loop.** Each message you send becomes one agent run (`claude -p ... --continue`) in `~/work`. Output streams back into the thread.
3. **`sbot` is the only door out.** `sbot github POST /repos/o/r/issues '{...}' --why "..."` drops a request in `~/.crew/outbox` and waits.
4. **Approvals.** The server sees the request. Reads (`GET`) run immediately; anything else shows an approval card. On **Approve**, the request runs from the desk Sprite through the Connector and the response goes back to the waiting `sbot`. On **Deny**, the bot gets your reason.

## Run it locally

For development, or to try it without any accounts. Needs Node 24+.

```bash
npm install
cp .env.example .env

npm run dev:mock     # no accounts: bots are local folders, mock agent, canned GitHub/Slack replies
npm run dev:docker   # each bot is a Docker container that mimics a Sprite
npm run dev          # real Sprites from your laptop: set SPRITES_TOKEN in .env
```

The server prints a link like `http://localhost:5173/?token=...`. Open it once; the browser remembers the token. Every API call needs it, so a bot (or anyone else on your network) can't approve its own requests. The server listens on 127.0.0.1 unless you set `HOST`. In `npm run dev`, bots sign in and connectors are added the same way as in [Deploy it](#deploy-it); you can also list `ANTHROPIC_API_KEY` in `AGENT_ENV_PASSTHROUGH` instead of logging in on each Sprite.

### Desktop app

`desktop/` is a thin Electron window onto your crew. On first launch it asks where your crew lives: paste the link `npm run deploy` printed (your home Sprite), or run a local crew from this checkout. Links open in your browser, and you get a notification when a teammate needs your OK.

```bash
cd desktop && npm install && npm start
```

### Terminal and connectors

Each teammate has a **Terminal** tab: a real shell on its Sprite (Docker container or local folder in the other modes), over a WebSocket guarded by the crew token. Use it to poke around `~/work`, or run `claude` once to sign a bot in. Opening a terminal is noted in the bot's thread.

**+ Add connector** in the sidebar adds GitHub or Slack (OAuth in a new tab), Kagi or OpenRouter (paste a key), or any HTTPS API with a token. New connectors are locked to the approval desk; older ones show **Lock to desk** until they are.

### Routines

**Routines** (in a teammate's settings) schedules messages to a bot: every day, weekdays, once a week, or every few hours, in your time zone (DST-aware). The server fires them, so when the crew runs on its home Sprite they keep going with your laptop closed; while any routine is on, the server holds a Sprite task so the machine isn't suspended between runs. A run missed while the server was down fires once on restart, then goes back on schedule. Routine messages are tagged in the thread, and anything with side effects still waits for your approval. **Run now** tries one immediately.

### Memory and checkpoints

Each bot keeps long-term notes in `~/work/MEMORY.md`: its role doc tells it to read the file every turn and add what it learns (Claude Code also imports it via `@MEMORY.md` in `CLAUDE.md`). **Memory** in its settings shows the file so you can correct or teach it. **Checkpoints** snapshot the bot's whole machine (files, installs, memory) using Sprite checkpoints, or a copy of the bot's folder in local/Docker mode. **Roll back** restores one, after first saving the current state so the roll back can be undone. Chat history is left as it is.

### Handoffs between teammates

A bot can hand work to another bot: `sbot handoff <teammate-id> "message" --why "..."` (or `sbot crew GET /bots` to see who's on the crew). You get an approval card showing exactly what will be sent and to whom. Once approved, the teammate gets it as a message tagged with who sent it, works in its own thread, and its reply goes back to the first bot when the turn ends. Replies never trigger another reply, and every new handoff needs your OK, so bots can't ping-pong on their own.

### Group chats

**Groups** in the sidebar are shared conversations with several teammates. **# Crew room** has everyone (new hires join it); **+** makes another group with the members you pick, and **⚙** in its header renames it, adds or removes members, or deletes it. `@mention` who should answer (`@Octo`, `@all`), with autocomplete; in a one-teammate group you don't need to, and with more than one member a message without a mention isn't sent until you add one. Mentioned bots take turns, in the order you mention them (`@Denver @Comet` means Denver first): each gets your message, the recent conversation and the replies of the ones before it, works on its own Sprite, and its reply is posted back to the group. A teammate that's busy elsewhere answers when it's free without holding up the rest. Approvals still show up in that bot's own thread. Only your messages wake bots: a bot mentioning another bot in a reply does nothing, which keeps groups from looping. Use a handoff for bot-to-bot work; a handoff made from a group keeps the work there, so the teammate's answer and the reply to it are posted in the group, not in a direct thread.

Every prompt opens with where it came from (`[Direct message]`, `[Group chat "Ops"]`, `[Routine "…"]`, `[Handoff from …]`), so a bot answering you one to one never thinks it's in a group.

### Routines, rules and memory from chat

Ask a bot in chat ("send me the weather every day at 9") and it asks to add a routine with `sbot crew POST /routines`; you get a plain-language approval card, and once you approve it the routine shows under **Routines** in its settings. Bots can list, change, pause and remove their own routines the same way, and propose always-allow rules (`sbot crew POST /rules`), which always need a card: a rule can never cover changes to rules. Routines use your time zone (see below). Memory is the bot's own `MEMORY.md`, which it edits directly when you ask it to remember or forget something. Claude Code's in-session cron tools are turned off for bots, since those jobs vanish when the session ends.

### Live preview

Bots are told to serve anything with a web UI on `$PORT` (8080 on a Sprite) in the background. An app that picks its own port (Vite on 5173, Rails on 3000) can keep it: set **Preview port** in the teammate's Profile settings and `$PORT`, the probe and the Sprite's URL all move there. On a Sprite this adds a do-nothing `crew-preview` service whose `http_port` routes the URL; clearing the field removes it and goes back to 8080. Docker mode always uses 8080. The **Preview** tab checks whether something is listening and shows it live in a frame, with Reload and Open. On Sprites it uses the bot Sprite's own URL, which stays private (signed-in Sprites users only) until you choose **Make link public** and confirm. That change is noted in the bot's thread. Local mode gives each bot its own localhost port; Docker publishes 8080 on a random localhost port.

### Desktop (optional)

Some work needs a screen: clicking through a web app, filling in a form, watching a browser test run. Switch on **Desktop** (under Profile in a teammate's settings, or **Give it a desktop** when you hire one) gives that teammate a screen with a browser and adds a **Desktop** tab. It's off by default, so only teammates that need a screen pay for one: about 60 MB of memory while it runs, plus a one-time install of a minute or two.

The tab opens in **Watch**, which only shows the screen. **Take control** (or double-click the screen) sends your mouse and keyboard; press F6 to move focus back out. **Full screen** fills the window. Right-click the desktop for a menu with Browser and Terminal. The teammate gets `DISPLAY=:1` in its turns and terminal, and its role doc tells it how to open apps there.

On a Sprite, turning it on installs Xvfb, the openbox window manager, x11vnc and Google Chrome, and runs them as three Sprite services (`crew-xvfb`, `crew-wm`, `crew-vnc`) that come back by themselves when the Sprite wakes. Sprites have no built-in desktop, so this is all there is to it. VNC listens only inside the Sprite. The tab connects to the Spritecrew server over a WebSocket that needs the crew token, and the server reaches port 5900 through the Sprites proxy API. The desktop is never on the Sprite's own URL, so **Public link** in Preview doesn't expose it. Switching it off asks first, then closes what's open and removes the services (the packages stay, so turning it back on is quick). Docker mode installs the same packages in the container. Local mode shows a small stand-in desktop drawn by the server and installs nothing on your machine.

### Picking connectors

When you hire a teammate you tick its connectors (a marketplace template ticks its own list, among the ones you've connected). Reads from those run without asking. A few safe reads run for every teammate whatever you tick: GitHub reads, Kagi search and page extraction, and Slack's list and history methods. Every write and delete, on every connector, still gets an approval card; **Always allow…** on a card pre-approves that one kind of write (see below). The bot can still ask for unpicked connectors, and you approve each request. Slack performs writes over `GET`, so Slack GETs only skip the card for its read methods. Change the picks under **Access** in its settings.

### Always-allow rules

On any approval card, **Always allow…** turns your yes into a rule for that bot: same provider, method and path (with `*` for one path part, or a trailing `**`), optionally pinned to body fields such as `channel=#standup`. Where-it-goes fields are pinned by default; what-it-says fields are not. Matching requests then run without a card, marked "Allowed by your rule". Anything already waiting that the rule covers is approved at once. Rules are per bot and only exist once you approve them (a bot can propose one, but always with a card), refuse wildcard-only paths, and are listed with usage counts under **Access** in its settings, where you can remove them.

### Chat, sidebar and colors

Bot replies render Markdown (lists, bold, code, tables). Tool calls fold into one "N steps" line you can open. Each teammate has a profile color: pick one when you hire it (a random one is preselected), or change it later in its settings. Drag the sidebar's right edge to resize it, or click it to step between narrow, normal and wide (double-click resets). Messages show their time, with a divider for each day. A failed agent run shows a short note with the raw output under **Details**. **+** beside **Teammates** builds a new one from scratch or picks one from the **Marketplace** (the big **+ New teammate** button only shows while the crew is empty). **⚙** at the bottom left (or Ctrl/Cmd+,) opens **Settings** as a window over whatever you were doing: **General** (time zone, notifications), **Agent keys**, **Usage & cost** and **About** (version and changelog).

### Links and keyboard shortcuts

Every place has its own link: `#/t/<teammate>` (plus `/preview` or `/terminal`), `#/g/<group>`, `#/new`, `#/market`, and `?settings=…` or `?mate=…` for an open settings window. Reload keeps your place, Back and Forward work, and Back closes a settings window. The tab title shows how many approvals are waiting.

| Keys | Does |
| --- | --- |
| Ctrl/Cmd+K | Go to a teammate or group (type a few letters; waiting approvals sort first) |
| Alt+↑ / Alt+↓ | Previous or next teammate |
| Alt+A | Next teammate waiting for your OK |
| / | Write a message |
| Ctrl/Cmd+, | Settings |
| F6 | Leave the terminal (it takes every other key) |
| ? | The list of shortcuts |

### Teammate settings

A thread has three tabs: **Chat**, **Preview** and **Terminal**, plus **Desktop** for a teammate with its desktop on. Everything you change less often is behind **⚙** in the thread header (or click the teammate's avatar), in a panel on the right so the chat stays in view:

- **Profile**: name, color and role prompt, saved together with **Save changes** (the role applies from the next message); turn its desktop on or off; export as a template, or delete. Names are unique: hiring a marketplace teammate you already have adds a number ("Scout 2").
- **Access**: the connectors it may read from without asking, and its always-allow rules.
- **Routines** and **Memory** (with checkpoints), described below.

### Time zone

Routines and teammates use your time zone. Until you pick one in **Settings › General**, it follows the browser you last messaged from; once picked, it stays put. If another browser changed it, General says so and offers yours.

### Marketplace registries

A registry is a JSON array of templates (see [marketplace/README.md](marketplace/README.md)) at any http(s) URL. Add one under **Settings › Marketplace** and its teammates show up in the Marketplace, labelled with its host. Spritecrew checks the URL when you add it and shows how many teammates each registry lists, or why it can't load. Whoever runs the server can also list registries in `CREW_REGISTRY_URLS` (comma-separated); those show as **Set on server** and can only be removed there.

### Activity and cost

**Settings › Usage & cost** shows, per teammate over 7, 14 or 30 days: turns, average turn time, tokens, cost, connector calls (and how many you denied), and when it last worked, plus crew totals. Tokens and cost come from the agent CLI's own report: Claude Code gives both, Codex gives tokens, Gemini neither. Counts are kept on the bot as running totals plus 30 days of daily buckets.

### Versions and releases

**Settings › About** shows the running version and commit, and the changelog. If the server is updated while a tab is open, the sidebar offers **Reload**. `npm run deploy` only deploys a clean `main` that matches GitHub. Release steps are in [RELEASING.md](RELEASING.md), and changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Security model

- Bots hold no GitHub/Slack credentials. In real mode every Connector is locked to the desk Sprite (new ones automatically, older ones with **Lock to desk**), so a bot Sprite can't call the gateway even if it tries.
- Everything a bot asks for goes through `sbot` and is validated server-side: request ids come from filenames, paths can't contain traversal, globs, `@` or encoded slashes, and the gateway URL must stay under `/v1/gateway/<provider>/<connection>/`. One approval is exactly one request.
- Only reads skip approval, and only on connectors you picked for that bot (GitHub `GET`s, Slack `*.list/history/info/replies`, and so on) or under an always-allow rule you approved. Slack accepts writes over `GET`, so `GET /chat.postMessage` still asks you.
- Requests are consumed on pickup (no replay after restart), and pending approvals expire when the bot stops waiting.
- The bot's LLM credentials do live on its Sprite if you pass them via `AGENT_ENV_PASSTHROUGH`. Logging in to the CLI on the Sprite keeps them off your laptop, but they are still on the bot's machine.
- Local mock mode runs bots as plain processes on your machine (with a scrubbed environment). Use Docker mode for isolation.

## Tests and CI

```bash
npm run format:check                                 # Prettier (npm run format fixes it)
npm test                                             # server tests: validation, approvals, auth API, routines, rules, Docker integration (skips without a daemon)
npx playwright install chromium && npm run test:e2e  # browser e2e tests: approvals, routines, groups, handoffs, preview, desktop, rules, activity, phone layout, restart recovery
cd desktop && npm i && xvfb-run -a node smoke.test.mjs  # Electron smoke test (drop xvfb-run on a Mac)
```

GitHub Actions (`.github/workflows/ci.yml`) runs the format check, the server tests (with Docker, so the integration test really runs) and the e2e tests on every pull request and every push to `main`. If e2e fails, the Playwright traces are uploaded as an artifact on the run. Coding agents: see [`AGENTS.md`](AGENTS.md).

## Next steps (not built yet)

- **Phone access.** Slack as a second chat surface: message a bot from anywhere.
