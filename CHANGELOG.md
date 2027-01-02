# Changelog

## [4.3.51] — 2027-01-02

- fix: force sidebar width to 600px max


## [4.3.50] — 2027-01-02

- change: sidebar width max/default 600px


## [4.3.49] — 2027-01-02

- fix: use original appearance panel code/UIUX (same as old)


## [4.3.48] — 2027-01-02

- fix: broken appearance sidebar render (undefined width) and restore original wallCard layout


## [4.3.47] — 2027-01-02

- fix: match original appearance chat-panel layout in sidebar (3-column grid, original paging)


## [4.3.46] — 2027-01-02

- fix: restore message-style card background for Appearance panel in sidebar


## [4.3.45] — 2027-01-02

- chore: version bump


## [4.3.44] — 2027-01-02

- fix: move original Appearance and Settings UI into left sidebar panels


## [4.3.43] — 2027-01-02

- fix: restore original message/panel UIUX for Appearance, Notifications, and Settings


## [4.3.42] — 2027-01-02

- fix: render settings in sidebar from settings schema (includes language options) and improve notifications sidebar header/actions


## [4.3.41] — 2027-01-02

- fix: restore original appearance content in sidebar (wallpaper grid, theme card, actions, language) and use grouped notifications model


## [4.3.40] — 2027-01-02

- fix: show original wallpaper/appearance theme card in the left sidebar panel


## [4.3.39] — 2027-01-02

- fix: make Appearance sidebar panel closer to original appearance controls


## [4.3.38] — 2027-01-02

- fix: render notifications/settings/appearance as card-style bubbles in left sidebar


## [4.3.37] — 2027-01-02

- fix: show Appearance and Settings as inline sidebar controls (no links/chat navigation)


## [4.3.36] — 2027-01-02

- fix: make Appearance and Settings left-sidebar panels use sidebar-style list rows (like shortcuts/notifications)


## [4.3.35] — 2027-01-02

- fix: prevent shortcuts/notifications/appearance/settings sidebar panel crash (clip reset)
- change: open shortcuts, notifications, appearance, and settings in the left sidebar panel (not chat/right panel)
- fix: type-safe command block image prop


## [4.3.34] — 2027-01-02

- fix: remove undefined sidebar scrollbar calls in shortcuts view


## [4.3.33] — 2027-01-02

- fix: use valid icon for shortcuts sidebar back button


## [4.3.32] — 2027-01-02

- ui: show shortcuts inside same left sidebar


## [4.3.31] — 2027-01-02

- ui: show shortcuts in sidebar/modal panel instead of chat


## [4.3.30] — 2027-01-02

- fix: show tool screenshot url/text in step result output


## [4.3.29] — 2027-01-02

- fix: pass actual daemon tool text to chat results (no more empty "(done)" when tool returned text)


## [4.3.28] — 2027-01-02

- fix: always surface a message when a run stops or fails


## [4.3.27] — 2027-01-02

- test: align hub tests with daemon-only zod tools

## [4.3.26] — 2027-01-02

- chore: remove unused zod-hooks module


## [4.3.25] — 2027-01-02

- fix: remove broken Zod tool refs from browser hub


## [4.3.21] — 2027-01-02

- chat: remove first Theme fence from Appearance narration - Removed the fence('zod-settings', { section: 'theme' }) line from wallpaper.md narration   The Theme section was already removed from the UI in 4.3.19 (Dark/Light/Auto toggles)   This narration line was the last reference to it

## [4.3.20] — 2027-01-02

- settings: remove dead theme merge code

## [4.3.19] — 2027-01-02

- appearance: remove Dark/Light/Auto theme toggles from panel

## [4.3.18] — 2027-01-02

- composer: revert glass wallpaper pills to flat style matching sidebar folder pill

## [4.3.17] — 2027-01-02

- chore: bump to 4.3.17 preparation

## [4.3.16] — 2027-01-02

- Doc: ultrafast contract notes NAVIGATE and focused index
- Appearance: a wallpaper makes its own theme by default, in one Appearance panel

## [4.3.14] — 2027-01-02

- Remove the system notifications; the in-app bell stays

## [4.3.13] — 2027-01-01

- Doc: ultrafast loop is default (no option)

## [4.3.12] — 2027-01-01

- Wallpaper: the Blur slider row now has its set handler, and its wording matches the 0 to 1 range

## [4.3.11] — 2027-01-01

- Document ultrafast browser loop contract

## [4.3.10] — 2027-01-01

- Context memory: report usage after every reply and fix the agent's stalling

## [4.3.9] — 2027-01-01

- Wallpaper: a Blur slider in Settings

## [4.3.8] — 2026-12-31

- Deck: the flip cards sit over the wallpaper, dimmed, instead of a flat fill

## [4.3.7] — 2026-12-31

- Flip through chats: flat cards that say what each chat is about

## [4.3.6] — 2026-12-31

- Compaction at the memory bar, pasted images, the plan card as a message, the splash pill

## [4.3.5] — 2026-12-31

- Reply to a message of Zod: a quote over the message box, sent as context

## [4.3.4] — 2026-12-31

- The No folder / folder switch of the composer is in the sidebar too, next to New.
- Auto-compact is a handle on the memory bar of the context message: drag it from 50% to 99%, or to the right end for Off. Compact now is under the bar. The choice you had (60, 80, 90% or none) is kept.
- The context message is shorter: its rows of compact choices, mode, folder, model and connected apps, and its suggestions, are gone.
- Hub files touched: none.

## [4.3.3] — 2026-12-31

- Attachments are paths: a + menu for files, folders, skills

## [4.3.2] — 2026-12-31

- Composer toggles: flatter and quieter

## [4.3.1] — 2026-12-31

- Relays: with a daemon that has them (API level 5), one Relays page replaces Routines and Connectors in the menus, search, the @ and / lists, the composer bar ("3 relays on") and Home. "My relays" has a card for each: its apps, what it does, when it runs, how it last went or what is wrong ("GitHub needs reconnecting"), and a switch. Opening one shows its steps (read from its script), its runs, Run now and any error. "Connected apps" lists the apps with their status, and chats can use them without a relay.
- An older daemon keeps the Routines and Connectors pages. The old names (/routines, /connectors, their pages) open the right tab.
- Hub files touched: none.

## [4.3.0] — 2026-12-31

- Choosing a folder opens your computer's own folder window. The folder browser in the chat is gone. This needs a Zod daemon with `POST /api/workspace/pick`; an older one is told to update. `/folder ~/path` still sets a folder by name, and `/folder none` (or the folder's menu in the sidebar) stops working in one.
- Ask and Auto are a switch in the bar under the message box, with the folder next to it. The "What will you use for my next message?" card is gone.
- The model is changed in Settings only: its name is no longer under the message box, and the model picker card and the shortcuts that opened just the Model settings are gone. The bar still says when no model is linked. `/model name` still works.
- Ctrl Shift A and "Switch Ask / Auto" now change the real setting. Before, they only changed the label.
- Hub files touched: none. The daemon's hub has a new route (HUB_HOST_CONTRACT.md, section 8).

## [4.2.4] — 2026-12-31

- A reply that ran no tool says "Decided how to answer" (or "Wrote the reply") once: its card, which opens to the decisions. The folded heading that repeated it above the card is gone.
- Hub files touched: none.

## [4.2.3] — 2026-12-31

- A reply's step list is quiet again: a row's model and time show on the pointer or when the row is open, so the same model name is no longer printed down every line. The picture a tool returned keeps its own room at the row's end, so the preview no longer covers the row's words or its tag.
- Hub files touched: none.

## [4.2.2] — 2026-12-31

- The Settings Key row now shows the key the daemon holds (it read the wrong field of the daemon's answer, so it stayed empty). There is one key, for the chat model and the decision model: the separate Decision key row is gone.
- Hub files touched: none.

## [4.2.1] — 2026-12-31

- Settings shows the keys and tokens it holds: the model Key and Decision key, this browser's Access token, and a Daemon password you can set, each as dots with an eye to show or hide it. The full Settings page's key rows have the eye too.
- Hub files touched: none.

## [4.2.0] — 2026-12-31

- The backup is full: every file the daemon keeps (chats, notes, routines, settings, your own pictures), the model keys and tokens, and this app's look settings, in one file. Restore puts all of it back, keys included. The file holds secrets: keep it private.
- Passwords and API keys show as dots, with an eye at the right end of the field that shows or hides the characters (Settings and the setup screen).
- Hub files touched: none.

## [4.1.19] — 2026-12-31

- Settings has a small Backup page: one button downloads a backup file (zod-backup-<date>.json: chats, notes, routines and settings; nothing key-shaped), one button chooses a backup file and puts it back. It replaces the folder backup. The data is the daemon's; the page only reads and writes it through the files API.
- Hub files touched: none.

## [4.1.18] — 2026-12-31

- The "Use the wallpaper's colours" feature is removed: the app's colours come from the theme only, never from the picture (a saved switch for it is ignored).
- Hub files touched: none.

## [4.1.17] — 2026-12-31

- The big headers over cards and settings groups ("Model", "No routines yet", "No connectors yet", "No shortcuts of your own yet", the usage line) are gone, and so are the group titles and descriptions in Settings: the rows are the page.
- Hub files touched: none.

## [4.1.16] — 2026-12-30

- The splash's inputs (login code, password, API key, addresses, model search) are lines with an icon at the left, like the sidebar's search; the browser's pale autofill box no longer paints over them.
- The waiting loader is a braille progress bar that fills from the left and then empties from the left, over and over.
- A wallpaper picture no longer has "Set as app" and "Set as desktop" buttons: pressing a picture sets it, the heart keeps it.
- The wallpaper picker has no "Wallpaper: On / Off" and no "App colours from the picture: On / Off" rows: only Show (All or Favourites) and Add your own.
- Hub files touched: none.

## [4.1.15] — 2026-12-30

- The waiting loader on the splash is a smooth braille wave (a dot riding two sine waves, about 30 frames a second) instead of a row of spinning cells.
- Hub files touched: none.

## [4.1.14] — 2026-12-30

- The log-out icon in the corner and its notch are 30% smaller.
- Hub files touched: none.

## [4.1.13] — 2026-12-30

- Tool calls look like Claude Code's: a card with a lighter border that matches the app, a code box for the command with its colours (the command, its flags, strings and operators each in the theme's own tone), the output under it, and one quiet line per decision (who decided, what, how sure) in the same opened step.
- Settings are one card (Theme and wallpaper, Language, Model with the key, a provider list and API address, and the chat and decision models).
- Updates live in the footer row only: checking, up to date, install and restart. No chat cards or toasts for them, and a page is never updated until you press it.
- The first splash lists no checks; the splash shows only what needs you, with a row of braille loaders until the way in is open.
- Themes carry danger, warning, success and info tones, and there are 14 more built-in themes.
- Hub files touched: none.

## [4.1.12] — 2026-12-30

- A reply reads like Claude Code's: the thought (folded), the tool calls as one quiet card, the words, then one line "How it was decided" (who decided and who wrote it) under them, instead of "Who did what" and the "Wrote the reply" rows above and inside. The card follows the theme in both modes.
- A third-party agent (an MCP client) can do everything the person can: every hub route (the daemon tool `zod_hub`, the admin token) and all of Zod's tools in its runs. Touches hub files `browser-hub/index.js`, `browser-hub/chat.js`, `browser-hub/caller-tools.js`, `hub-host/host.js`. The hub is to be written in Go (see CLAUDE.md); these JS changes hold until then.

## [4.1.11] — 2026-12-30

- Theme and Wallpaper on the splash show what the app really has: the daemon's settings, else this browser's own copy of them (a colour theme chosen in Settings by its name, a picture of your own as "Your picture"), else the app's default. The splash wears the colours of the theme in use, including a built-in colour theme once the app has kept it.

## [4.1.10] — 2026-12-30

- Tool calls in a chat are one quiet card: a line per step ("Ran" quiet, the command or file as the line, a chevron after it that opens it), a hairline between steps, nothing at the right end unless it failed or is running (its time and model show when you point at it or open it). Opened, a command shows as a code block with its output under it.
- Theme and Wallpaper on the splash are folded to their name and what is set; "Change" opens the choices.
- When the app opened, the splash showed its first (checking) rows for a moment as it faded: gone.

## [4.1.9] — 2026-12-30

- Nothing on the splash can be put off any more (no "Later"): the password, the extension, the chat model and the decision model are each done there. The one way out is the extension, in a browser that cannot run it (not Chrome, Edge or Brave).
- The theme is drawn like Settings' theme maker: a large line to name it (a colour, a code or a mood), the wallpaper's own colours as a strip to press, then "From the wallpaper" / "Zod's own" and a "TRY" list of phrases. The phrases are read by a small word table (nearest word wins), not by a model.

## [4.1.8] — 2026-12-30

- Clicking things on the splash no longer takes you into the app: with every check shown it says "Click here to continue to the app" (a button, or Enter when nothing else has the focus).
- The theme is set the way Settings does: a tile for Dark, Light and Like the system (page colour, text colour, three accents) a line to type a colour of your own (a name or a code), quick colour words, and "From the wallpaper" (its strongest colour), from which a theme is made. The splash wears the app's colours for the theme in use and changes as you choose; the theme, colour theme and wallpaper are written to the daemon's settings (the app opens with them). A wallpaper picked or browsed shows on the splash at once; the splash still picks a random one each time it loads. Touches hub file `browser-hub/index.js` (the `look` settings and `/api/unified` `look`).

## [4.1.7] — 2026-12-30

- The first splash (before the page's code arrives) and the setup screen are the same page now: the same rows (with Theme and Wallpaper), the same layout and the app's own colours for the theme in use (not a plain white). Wallpaper can be browsed on the splash (thumbnails, "More") besides "Another one". Log out moved to the window's bottom right corner as an icon (a door) like the plug and bell at the top.

## [4.1.6] — 2026-12-30

- Only one splash: the typed greeting and the logo's drawing stay, the second headline ("Connected.") is gone, and a lost daemon brings the same splash back (with just the daemon check and its install line) instead of a blank screen. Theme (dark, light, like the system) and wallpaper ("Another one") are set on the splash and are what the app opens with.

## [4.1.5] — 2026-12-30

- One splash: the old greeting screen and the setup screen are the same page now. The checks (daemon, login, agent, password, extension, chat model, decision model) are listed from the first moment, each spinning, and show what is connected or selected (versions, model and provider); what is missing is asked for on the spot. With all in place it says "Press any key to continue to the app". It wears the app's own colours when it has saved them.

## [4.1.4] — 2026-12-30

- The splash checks everything one by one, each row a spinner for a moment and then what it found (daemon, login, agent, password, extension, chat model, decision model), and opens the app after the last. The decision model is the base of Zod, so it is no longer off by default: when it is not set up the splash asks for it with the search over the provider's models already open (Later skips it; off in Settings stays off). Touches hub file `browser-hub/index.js` (the `off` flag of `/api/unified`).

## [4.1.3] — 2026-12-30

- The setup screen sets what is not set: a provider (a preset or any OpenAI-compatible address) and its key, then a model picked from the provider's list with a search; the decision model too. The versions of this page and the daemon are at its foot; on a small window its left side scrolls (a thin bar in the primary colour on the left edge) and the wallpaper stays put. Log out is at the bottom right of the app.

## [4.1.2] — 2026-12-30

- The setup screen no longer waits for the decision model: when the daemon does not say, or it is off, the page opens and the chat model chooses the steps. A client that writes the words is shown the screenshots a step took.

## [4.1.1] — 2026-12-30

- The agent runs in the daemon (the page has no hub of its own); the daemon fetches the runtime it needs. Needs a daemon with API level 4.
- No System 3: the decision model chooses each step and the chat model only writes words.
- Other agents (Claude Code and any MCP client) can use the decision harness (`zod_start`, `zod_next`) or answer for your chats while they listen (`zod_listen`); the window says who is answering.
- The setup screen is one page with every check: daemon, login, agent, password, extension, chat model, decision model: fill in what is missing (or Later), and the app opens.
- Screenshots show in the step; one tool search a run; the window follows the daemon live; fixes to typing in the login box.

## Unreleased

- The sidebar is open whenever the page is opened or refreshed (its width is still remembered); opened from a file the page says why it cannot run
- The page is only the daemon's front end and keeps nothing. On first meeting, what this browser already holds (chats, settings, memory, routines, model keys) is sent to the daemon, checked file by file by hash, and only then removed from the browser; after that the daemon is the one copy, the page works from memory filled from it, and changes made elsewhere arrive live
- The splash is the setup, in the website's design: install the daemon (the line for your system), log in, set a password if there is none, add the extension. It ticks each step by itself, and comes back over the app if the daemon goes away
- A daemon on another computer: address and password on the splash (https only)
- What MCP clients (Claude Code, Cursor, any) do through the daemon is kept and shown as a chat; the daemon spares them tokens (compact answers, an unchanged file not sent again, repeated web requests replayed), counted in bytes
- Daemon side (zod-daemon): password (PBKDF2), one revocable token per paired browser instead of the admin token, limits on guessing, `zod-daemon password|pairings|sessions`

## [3.3.17] — 2026-12-22

- The decisions Zod's decision model makes now show in the chat as steps ("Decided: use zod_setting · 92%"), with the reason and the time when you open one
- A used-up daily limit on the free model is said plainly, with what to do, and is no longer retried
- When a screen was shown, Zod says "Here it is." at once instead of waiting for a writing model

## [3.3.16] — 2026-12-22

- The agent answers faster: it no longer asks the model for notes it can write itself, writes a plain tool's arguments from a short prompt, and runs simple read-only steps (a setting, the notifications, the page) at once
- The desktop window opens maximized, remembers its restored size and position, and is kept on screen; drag the top bar to move it, double-click to maximize, drag an edge to resize
- The text you type in the message box and its hint no longer fade in on every key

## [3.3.15] — 2026-12-22

- The agent works in a chat that has only just started: a screen it was asked to show (notifications, wallpapers, settings) no longer fails with "does not exist"
- A message you send while Zod is still answering shows in the chat, marked Waiting, with a button to take it back
- The agent finds Zod's calls from a plain list grouped by purpose, can search it in words, and is shown the real name when it guesses a wrong one
- The agent can start a chat, write in a chat, switch between your folders and check for an update; the working folder is now yours alone to change
- Browser extension 1.17: the space key works, typing needs no target, and pictures can be taken while Chrome is behind (an optional permission you switch on in its popup)

## [3.3.14] — 2026-12-22

- The agent can show any screen of Zod in the chat, and it stays there: ask for your wallpapers, routines or settings in words
- The agent can change any setting (a custom colour theme no longer blocks it), set the desktop wallpaper, read and clear notifications, search, run the Git backup and, for the first time, list, add, switch and remove connectors (adding one always asks you)
- Feedback now goes to the notifications, which you can filter, page, mark read and clear, instead of cards in your chat
- Only one Zod backs your folder up at a time, which ends the endless "could not run" notices
- A busy or rate-limited model provider is tried again twice before Zod gives up
- Ready-made routine ideas (morning briefing, health check, connector watch, weekly review, search) work again

## [3.3.13] — 2026-12-22

- Browser extension 1.15: one click in its popup copies the setup for any other agent (Claude Code, Cursor, Claude Desktop)
- The extension no longer fills its error log when the app refuses its saved token, and no longer opens two connections to one app
- When your extension is older than Zod, Zod refreshes the extension folder and tells you to press reload
- This also restores the wallpaper hearts and desktop buttons and the several-Chrome-profiles work, which a mistaken earlier 3.3.12 build left out

## [3.3.12] — 2026-12-22

- Wallpaper pictures get a heart, a Set as app and a Set as desktop button, and the picker has numbered pages
- Favourite wallpapers and a Both choice for app and desktop
- The browser extension works in several Chrome profiles at once: name each profile in its popup and an agent can read in one while it works in another
- The extension tells you which copy is old, and one click copies the setup for another agent
- Zod can check on itself and tidy old notifications and records, and other agents can act through it when you allow it

## [3.3.11] — 2026-12-22

- Browser extension 1.14: every chat works in a window of its own, so several chats use your Chrome at the same time without taking your tab or your focus
- The extension now updates itself when Zod carries a newer one, and tells you if it cannot
- An idle chat gives its browser window back after 20 minutes

## [3.3.10] — 2026-12-22

- Browser extension 1.13: each agent works in a window of its own, in the background, so several agents can share one browser without taking your tab or your focus
- Pictures of pages still being drawn are retried instead of failing

## [3.3.9] — 2026-12-22

- Your Git backup works again: one chat with a key written in it no longer blocks everything, it is left out and named in a note, and the Backing up line always ends
- Typed and streamed text no longer flickers, and the cursor sits right against the text
- Screens like settings and shortcuts appear at once
- The message box has much less empty space above it, and your message action row sits closer under your words
- Zorphy the pet is switched off for now
- Folders keep their own custom theme and pictures, and a folder you just added no longer vanishes

## [3.3.8] — 2026-12-22

- Screens like settings, shortcuts and notifications now appear at once, and streamed words follow the model more closely
- A refresh while a chat is running now stays on Home
- Your message action row sits closer under your words, and the suggestion typed into the message box is easier to read on light themes

## [3.3.7] — 2026-12-22

- Each folder keeps its own custom theme and its own pictures, and leaving a folder always brings your main settings back
- Fixes a window that could stay stuck on a folder settings after the project list refreshed

## [3.3.6] — 2026-12-22

- Browser extension 1.12: it connects to every agent at once, and Claude Code or any MCP client can drive your Chrome through a small bridge
- A new chat you have not written in yet no longer vanishes when the chat list refreshes

## [3.3.5] — 2026-12-22

- Arabic, Hebrew, Persian and Urdu now work: the whole window mirrors and text reads in the right order
- Zod's labels are translated into the language you choose by your linked model, once, then kept
- Chats and what you type are never sent for translation
- Earlier: Zod runs on a decision model, a redesigned Context answer, tighter chat spacing, a new splash

## [3.3.4] — 2026-12-22

- Zod now runs on a decision model: it decides each step, when it is done, stuck or needs you, and the writer model only writes words
- The Context answer is redesigned and has a button on every message
- Notification count sits at the bell's top right
- Chat spacing is tighter
- Settings has a decision model section with a Test button
- Splash screen redesigned

## [3.3.3] — 2026-12-21

- Sub-agents can now start sub-agents of their own when their task splits again, two levels deep at most
- A question that needs your OK from a nested sub-agent shows up in every chat above it

## [3.3.2] — 2026-12-19

- A run cut off by a server restart is visible again: the agent that keeps working in the background is claimed in the hub on the next boot, so the chat streams, the sidebar shows it working, the composer stays busy and Stop reaches it
- Its reply goes on writing into the bubble the restart cut off, with the "Interrupted" mark cleared, instead of a second reply appearing beside it
- A run whose authority record never made it to disk still gets a live entry, so its tools are not refused for want of a restart
- A graceful stop no longer deletes the record the next boot needs
- Also: credential detection no longer mistakes code, names and property reads for keys

## [3.3.1] — 2026-12-18

- Saving a routine or hook with code that does not parse is refused again
- The macOS app is built for this release line and its checks pass

## [3.3.0] — 2026-12-17

- Windows uninstall finishes now: the installer stops Zod only by its own process and no longer deletes the folder where its uninstaller lives
- MCP servers with a space in their profile path start again on Windows

## [3.2.18] — 2026-12-17

- The typing cursor is a slim bar now, the same in the composer, the chat and search

## [3.2.17] — 2026-12-17

- A file or picture attached in the composer now shows on both composers: the chat box and the Home screen
- The typing cursor is one plain block in the theme primary colour, the same in the composer, the chat and search

## [3.2.16] — 2026-12-17

- A chat in the sidebar shows when it was last used (its updated time), not when it was made, and the list is ordered by that

## [3.2.15] — 2026-12-17

- A refresh while the agent works keeps the working marks: a page whose first /api/running failed asks again when the stream opens, so the sidebar spinner, the composer mark and the streaming reply come back

## [3.2.14] — 2026-12-17

- A browser screenshot now looks like a desktop screenshot: the whole browser window; the sidebar shows 7 chats per folder and 7 folders, each with a Load more row

## [3.2.13] — 2026-12-17

- The eval harness has a case for a four-item task; the prompt says a task of three or four items goes to a sub-agent per item, started together

## [3.2.12] — 2026-12-17

- A long session's tool list can be folded again: its summary line stays (Hide) after it is opened
- Background tasks in the Context panel list the finished ones of the chat too

## [3.2.11] — 2026-12-17

- A refresh or a reopen comes back to the page and the chat that were open, with its Details panel; while the agent is working the chat's messages show at once and the reply goes on
- Background tasks in the Context panel are only the open chat's, and a running one shows a braille loader
- The pet (Zorphy) is off by default

## [3.2.10] — 2026-12-17

- Queue: a waiting message keeps its images and Send the next one now sends it; the queue is per chat and stays after a refresh
- Streaming replies sit in the middle of the chat and the person can scroll by hand; an approval card scrolls into view
- Tool calls are folded by default, and the calls between a reply's words are one folded line; Expand tool sections in Settings opens them
- One typing cursor per streamed reply instead of one after every paragraph

## [3.2.9] — 2026-12-17

- Working chats appear at the top of the sidebar and stay in their folder
- The chat follows the reply while it is being written
- No message navigator on a phone
- Long working sessions with many tool calls stay fast (calls fold into one line)
- Queue: drop a waiting message or run it now
- In the dev server, Restart to finish updating restarts it

## [3.2.8] — 2026-12-17

- The folder picker lists the folders inside the one you are in first, so a subfolder is one click away

## [3.2.7] — 2026-12-17

- A restart or a reload continues the reply: the agent opens at start, so work cut off resumes by itself

## [3.2.6] — 2026-12-17

- Remove the one-instance systemd guard: dev:browser is the HMR dev server and always starts, as before

## [3.2.5] — 2026-12-17

- One instance: a manual dev:browser leaves the zod-app systemd service alone, so the durable service and the terminal no longer fight

## [3.2.4] — 2026-12-17

- Routines that ship with Zod (check, version) work again; web search returns real results; a restarted chat keeps going in Auto mode; long chats draw faster

## [3.2.3] — 2026-12-17

- Routines that come with Zod, like check and version, can now be called by name from your own routines
- A terminal command that runs out of time now says it timed out and shows what it had printed

## [3.2.2] — 2026-12-17

- Long lines in tool results, including Chinese and emoji text, now wrap inside the box instead of running past it

## [3.2.1] — 2026-12-17

- Zod always ends with a short report of what it did, even after a long job or a sub-agent
- Computer control: Zod can see your screen and use your mouse and keyboard, asking you once
- Toasts say what Zod is doing, and notifications open to their full text
- Screenshots and pictures from tools show in the chat, long results have Show more, and Copy buttons show a tick
- Each routine run is its own chat, and wallpapers keep their own names

## [3.2.0] — 2026-12-17

- Use Zod from the keyboard: Tab, arrow keys, Enter and Escape reach everything, with a ring showing where you are
- Allow or Deny questions are one quiet row in the chat and in the notifications, with what you decided shown after
- Notifications also appear on your desktop (Linux, Mac, Windows)
- Sub-agents and routines you run from a chat get their own chats under it, with their own spinner
- Long chats stay fast: only the latest messages are drawn, with Show earlier messages
- Chats survive a restart and carry on by themselves
- Working marks in the composer, sidebar and tool rows follow what Zod is really doing
- Errors in the chat are one calm sentence
- Zod reloads its window by itself after an update

## [3.1.0] — 2026-12-10

- Uninstall Zod Agent from the tray menu, on Windows, Mac and Linux
- Uninstalling can also remove your saved keys, if you choose to delete your data
- A Mac disk image now includes an uninstaller

## [3.0.1] — 2026-12-10

- Zod now works fully on your computer with no account
- The sidebar lists your connectors, routines and vaults, and you can make a vault right there
- Settings, Wallpapers and Shortcuts open one at a time and come back where you left off
- Quiet sound when work finishes
- Choose your work folder inside the Context panel, with search
- Wallpapers work in every vault
- Fewer pop-up messages

## [3.0.0] — 2026-12-09

- Vaults are separate folders that all keep working in the background: open any vault and see its own settings, chats, projects and connectors
- The Chrome extension is back: install it from Settings > Your browser, and the agent can work in your own Chrome from any vault
- The Chrome side panel is the Zod app, with the page you are looking at
- Chats, settings and notifications are plain readable files
- Fewer, simpler tools for the agent

## [2.6.34] — 2026-11-27

- Your chosen wallpaper now follows you between computers
- On a computer without that picture, your current wallpaper stays as it is

## [2.6.33] — 2026-11-27

- Your look and language (theme, colours, text size, fonts, language) are saved in your account, so a new computer starts the way you left it. Keys, addresses and files are never saved there

## [2.6.32] — 2026-11-27

- On a phone, conversations use the full width with even side margins (the scrollbar strip is gone), your messages are wider, and the first message starts below the top fade

## [2.6.31] — 2026-11-27

- On a phone, closed up the big gap under the greeting on the start page

## [2.6.30] — 2026-11-27

- On a phone, the start page's recent chats are solid cards, one per chat, matching the other cards

## [2.6.29] — 2026-11-27

- On a phone, the start page fades in from a solid colour at the top so the greeting is clear, and recent chats sit on a solid panel

## [2.6.28] — 2026-11-27

- On a phone, the start page now has the message box at the bottom with the greeting on top and cards for Search, Routines, Connectors, Soul and Settings in the middle, all easy to read over any wallpaper

## [2.6.27] — 2026-11-27

- Widening the desktop window again after phone size brings the sidebar back

## [2.6.26] — 2026-11-27

- Shrinking the desktop window to phone size now shows the full chat list instead of the narrow icons-only sidebar

## [2.6.25] — 2026-11-27

- Search people and groups from the main search box: type a name to open a chat, connect with someone on Zod, accept a request, or make a group in one click
- Cleaner spacing on the phone account and vaults screen

Older releases: see the git history.

How a release is made: [[RELEASING]].
