# Changelog

Spritecrew follows [semantic versioning](https://semver.org). Every pull request adds a line under **Unreleased**; `npm run release` turns that section into a numbered release. See [RELEASING.md](RELEASING.md).

## Unreleased

- The landing page now has full Open Graph and Twitter card tags with an absolute 1200×627 PNG preview image, so LinkedIn, X and Slack show a link preview.

## 0.5.0 - 2026-11-30

- The web app is rebuilt on [shadcn/ui](https://ui.shadcn.com) and Tailwind: the same features, screens and keyboard behavior, with shadcn's buttons, fields, switches, checkboxes, menus, dialogs and the teammate side panel, in a warm dark theme.
- The shadcn components come straight from the shadcn CLI. The view tabs are shadcn Tabs, toasts are Sonner, the range and Watch / Take control switches and the color swatches are toggle groups, steps and request bodies fold with Collapsible, and every link-style and sidebar button is a shadcn Button. The app's own styles are Tailwind utilities now, so `styles.css` holds only the theme.
- The README and landing-page screenshots show the new look.
- A landing page in `docs/`, published to GitHub Pages by a new `Pages` workflow on every push to `main` that touches it.
- The README shows screenshots of the approval card, the phone view and the first-run screen.
- The landing page borrows from the app's shadcn/ui look while staying a single HTML file: the app's colors, lucide icons, shadcn-style buttons and cards, a Tour link, screenshots that open full size, and deploy tabs for Sprites or a local mock run.

## 0.4.1 - 2026-11-29

- Fixed: work handed off between teammates in a group chat stays in that group, so the finished answer is posted there instead of in a teammate's direct thread. Teammates mentioned together now take turns in the order you mention them, and each sees the replies before it, so they build on one plan instead of both claiming the same job.
- The README opens with a short **Deploy it** guide for running the whole crew on Fly, replacing the old real-mode setup steps.

## 0.4.0 - 2026-11-29

- Teammates have a **Preview port** in Profile settings, for apps that don't run on 8080 (Vite 5173, Rails 3000). Preview, `$PORT` and the Sprite's URL follow it.
- The Desktop setting in a teammate's settings is one row with a switch, a click on the page beside the settings drawer closes it, and the arrow on dropdowns sits in from the edge like the text.

## 0.3.0 - 2026-11-29

- Toasts move out of the way instead of covering the control you are on, and the "still needs a connector" note after a marketplace hire stays until you dismiss it. Routine, agent-key and group errors are tied to the field they are about, the Always-allow path hint is read out, the time zone saves once you settle on one, the Chat / Preview / Terminal tabs stay on one row at tablet widths, moving the caret closes the @mention list, and mentioning someone outside a group says so. Registry links with a trailing slash count as the same registry.
- Fixed: picking an @mention closes the list, so the next Enter sends; arrowing back onto the Terminal tab after F6 no longer drops you into the shell, while a click on it always does; the New group "Pick at least one teammate" error points at the members; Back closes the phone menu. Hiring from the marketplace says which connectors the teammate still needs.
- Keyboard and screen readers: the chat log can be scrolled by keyboard in every browser, the @mention box is announced as a combobox, the terminal takes focus only after you click its tab, and connector errors are read out. Toasts no longer run off the edge at tablet widths. Enter in the deny reason only denies once you have typed a reason. A missing name in teammate settings is flagged under Name, and "Approve and always allow" confirms with a toast.
- Keyboard and high contrast: Esc closes the @mention list, Enter in the deny reason denies, deleting a routine or rule keeps focus in the list, arrowing onto the Terminal tab no longer drops you into the shell, and selected teammates, sections, ranges, colours and the sidebar resizer stay visible in Windows high-contrast mode. Deleting a group no longer warns that its link is out of date, and the offline bar follows the browser's own online and offline events. Toasts raised over two stacked dialogs land in the one in front, a reconnect with a dialog open no longer throws an error, removing a registry clears its stale error, and the "Press ?" hint follows the single-key setting.
- Settings › Marketplace keeps focus on the address after adding or removing a registry and checks the address before sending. Unsaved settings tabs show a dot, and "Keep editing" goes back to the edit. The highlighted @mention and the "Go to" list read in high-contrast mode, and "Go to" says how many match. Marketplace cards from other registries say where they came from.
- Clearer errors for Always-allow paths and registry addresses (a login-only or missing registry says so). The first sidebar item's focus ring is no longer cut off, and "Can't reach Spritecrew" toasts clear when the connection is back.
- Desktop view: an "in control" band and frame you can't miss, a screen-reader name for the screen, and F6 hands control back. The shortcut list says F6 leaves the desktop too.
- Fixed: after visiting a second section of a teammate's settings, the earlier section stayed on screen.
- Toasts sit at the bottom centre, clear of headers and close buttons. Approving or denying says so.
- Single-key shortcuts (/ and ?) can be turned off in Settings › General. "Desktop notifications" is now "Browser alerts".
- The Always-allow path explains spaces, empty parts and a trailing / before sending. Opening a teammate's desktop or terminal notes it in the chat once, not on every visit.
- Add marketplace registries under **Settings › Marketplace**: paste a link to a JSON list of teammates and they show up in the Marketplace. `CREW_REGISTRY_URLS` still works and shows as set on the server.
- Eight more marketplace teammates: Pixel (QA on its own desktop), Quill (docs), Juno (Linear project manager), Warden (security review), Tally (data analysis), Echo (copywriting), Sage (code tutor) and Beacon (CI on-call), across Claude Code, Codex and Gemini. Templates can set a profile `color` and turn on `desktop`.
- Optional desktop per teammate: turn on **Desktop** in its settings, or when you hire it, to give it a screen with Chrome and a **Desktop** tab where you can watch it work or take control. Off by default. The view goes through Spritecrew, never the Sprite's public link.
- Unsaved edits in a teammate's settings survive switching tabs, and Back or a shortcut asks before throwing them away. A half-written message waits for you when you switch teammates.
- Confirmations over a settings window sit at its bottom edge and are read out by screen readers.
- Clearer errors: the Always-allow path is checked on the spot, network errors aren't pinned on a field, and names need a letter or number. Deleting a teammate says what goes with it.
- Keyboard: / works in group chats, a new page puts focus on its heading, and list buttons say which routine, rule or checkpoint they act on.
- Phones: 44px approval and confirm buttons, 16px fields so the page doesn't zoom, and the view tabs stay on one row.
- Fixed: on a landscape phone the menu button was missing, so you couldn't reach other teammates or Settings.
- Unsaved edits to a teammate's profile, memory or a new routine ask before closing, even on a second Esc.
- Confirmations ("Saved.", "Routine added.") show and are read out over open windows, at the top of the screen so they never cover the composer.
- Your messages say "You"; a reply handed off from another teammate is shown as theirs.
- Clearer selected tab and teammate, readable paused routines, and the usage cards fit on a 320px screen.
- Connector errors show under the field they're about. Connector search finds near misses ("linar" finds Linear). The connector list says which reads always run without asking, and links to where you remove a connector.
- Alt+A lands on the waiting card's Approve button. The deny reason comes before Deny. Menus close when you Tab away.
- An empty Crew room or group offers to hire or add members.
- Fixed: deleting a teammate while it waited for your OK could blank the page. A page error now shows a Reload button instead of a blank screen.
- Group chats say when a mentioned teammate is waiting for your OK, with a button to open it, and show message times.
- Unsaved profile edits ask before Esc or ✕ throws them away. Esc on an inline confirm means Keep.
- Focus lands somewhere sensible when the button you pressed goes away, and the phone menu keeps focus inside it.
- Requests that never reach the server say "Can't reach Spritecrew" everywhere, not "Failed to fetch".
- One icon set for settings, close, menu and add. Plain words for connectors ("writes ask you").
- Short landscape phone screens get the phone layout; tabs and icon buttons are 44px on touch screens.
- Screen readers can read the terminal's output.
- Every view has a link: reload keeps your place, Back and Forward work, and Back closes a settings window. The tab title counts waiting approvals.
- Keyboard shortcuts: Ctrl/Cmd+K to jump to any teammate or group, Alt+↑/↓ between teammates, Alt+A to the next approval, / to write, ? for the list. F6 leaves the terminal.
- Accessibility: stronger field borders, larger checkboxes, a full keyboard tab pattern, focus that stays put after approving or deleting, a phone sidebar that's out of the way when closed, colors named for screen readers, and reduced motion respected.
- One way to confirm anything you can't undo, in place and in red, plus a short confirmation after deletes and saves. No more browser pop-ups.
- Teammate names are unique; a second marketplace hire gets a number.
- Profile saves name, color and role with one Save changes button.
- Group chats ask for an @mention before sending instead of after, and a group needs at least one member.
- When the server can't be reached, a bar over the chat says so with Retry now, and Send waits.
- Agent failures show a short note with the raw output under Details.
- Messages show their time, with a divider per day, all in your crew time zone.
- Desktop alerts are offered on the first approval card instead of when you first send a message.
- A new teammate's empty chat suggests a few first messages.
- Faster loads: compressed responses and long-cached assets.
- For developers: each release is tagged `vX.Y.Z` on GitHub with its changelog as the release notes, automatically once the release PR merges.
- For developers: `npm run deploy` stops if a command on the Sprite fails to run at all, instead of carrying on without a build or with a bad crew token.

## 0.2.0 - 2026-11-29

- Settings open in a window over the current view (⚙ or Ctrl/Cmd+,): General, Agent keys, Usage & cost and About.
- Pick your time zone in Settings › General; once picked, other browsers no longer change it.
- Teammate settings panel (⚙ in the thread header): rename, color, edit the role, connectors and rules, routines, memory, export and delete. Threads now have Chat, Preview and Terminal tabs.
- Routine times are shown and set in your crew time zone.
- The Memory tab loads while a teammate is busy.
- Pick a color when you hire a teammate; + beside Teammates hires one, and New group left the menu.
- Clearer, shorter copy across the app after a design review; "Hire" is the one word for adding a teammate, and the sidebar tagline is gone.
- + beside Teammates offers Build from scratch or the Marketplace. Marketplace cards get their own colors and aligned Hire buttons.
- Group chats say when a mentioned teammate is busy instead of going quiet. Group names are unique, and the Crew room can't be deleted.
- Deleting a teammate drops its queued messages, so a new one with the same name starts clean.
- Always allow creates the rule before approving, so a refused rule never leaves a request half done.
- Sidebar previews show direct messages only; group replies no longer take them over.
- Version number in Settings › About with the changelog, and a Reload prompt when the server is updated under an open tab.
- For developers: `npm run deploy` only deploys a clean checkout of `main` that matches GitHub, and records the commit it deployed.
- For developers: `npm run release -- patch|minor|major` bumps the version and dates the changelog.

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
