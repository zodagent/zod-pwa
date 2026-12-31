# canvas

The window Zod draws: one Three.js scene, loaded by `../canvasApp.js` in this order (the order matters: a file registers itself on `G` as it loads).
Every file is named for what it holds. The first ones were once numbered `p01`..`p51`; this is where each went.

| File | What it holds | Was |
|---|---|---|
| `shared.js` | `G` and `V`, what every part shares | |
| `renderCore.js` | the scene, the camera, layers, the theme colours (`DS`), animation | p01 |
| `drawPrimitives.js` | rectangles, text, discs, blobs, measuring text | p02 |
| `hitRegions.js` | clickable regions, icons, the shared `DATA` | p03 |
| `sampleChatData.js` | the sample conversation `DATA.chat` | p04 |
| `appState.js` | `st` (the window's state), `dirty()`, back/forward history | p05 |
| `newChat.js` | starting a fresh chat | p06 |
| `chatActions.js` | chat, toasts, menus, copy, the server's live events | p07 |
| `sendAndReply.js` | sending a message, a reply arriving, the command palette | p08 |
| `wallpaper.js` | the wallpaper: loading, uploads, video wallpapers | p09 |
| `themes.js` | the colour themes and the wallpaper's colours | p10 |
| `markdownParser.js` | markdown to blocks, code segments, images | p11 |
| `composerAndMarkdown.js` | drawing markdown, the message box, slash commands | p12 |
| `agentBlocks.js` | buttons and the blocks of an agent's work | p13 |
| `demoData.js`, `demoControls.js`, `demoConnectors.js` | sample data the pages start from | p14, p15, p16 |
| `appCatalog.js` | apps, modals, keys | p17 |
| `pageWidgets.js` | tiles, tabs, list rows, badges shared by the pages | p18 |
| `profilePage.js`, `profileSettings.js` | the profile page and its settings | p19, p20 |
| `routinesPage.js`, `routinePlan.js`, `routineDetail.js` | Routines: the list, what a run would do, one routine | p22, p23, p24 |
| `operationsPage.js` | the Operations page | p25 |
| `placesAndSplash.js` | page headers, the place switcher, the intro splash | p28 |
| `pages.js` | one full page for every place | p29 |
| `uiControls.js` | layout, switches, pills, sliders | p30 |
| `chatView.js` | the chat column and the sidebar's chat list | p31 |
| `sidebarRows.js`, `sidebar.js` | the sidebar | p32, p33 |
| `composerSwitch.js`, `compactControl.js`, `compactAt.js`, `autoCompact.js` | the switches of the bar under the message box (the folder one is in the sidebar too), and the compact slider on the context message's memory bar, with the progress and result of a compaction (the daemon does it) | new |
| `settingsNetwork.js`, `settingsSections.js`, `settingsSchema.js`, `settingsPage.js` | Settings | p34, p35, p36, p37 |
| `sidePanels.js` | panels that slide in over the app, search results | p38 |
| `modals.js` | pop-ups, the search page, the logo | p39 |
| `homePage.js` | the home page and moving between messages | p40 |
| `mainLayout.js` | the main area and its header | p41 |
| `contextPanel.js` | the Context panel | p43 |
| `rightPanel.js`, `notificationRows.js`, `feedback.js` | the right panel, notifications, toasts for what Zod did | p44 |
| `overlays.js` | the side rail, menus, the toast, resize handles | p45 |
| `zodPlay.js` | Zod Play: cards with physics | p46 |
| `inputAndLoop.js` | mouse and keyboard, the frame's work | p47 |
| `renameChat.js` | renaming a chat | p48 |
| `startup.js` | key handling, `window.zod` (the test hook), boot | p49 |
| `frameLoop.js` | one frame | p50 |
| `objectSync.js` | how the object's changes reach the canvas, and back | p51 |

The chat's quiet style and the components in it (added since):

| File | What it holds |
|---|---|
| `chatMin.js` | the quiet pieces: `headline`, `hintLine` (plain words as actions; `right` puts them justify-between), `listLines`, `lineSlider`, `dayDivider` |
| `inlineField.js` | a line to type on right where it is asked (forms, settings rows, searches); never the message box |
| `chatAsk.js`, `chatRows.js`, `chatSay.js`, `chatSlash.js`, `chatViews.js` | Zod asking and answering in the chat: settings as questions, what Zod reports, slash commands, the places as answers |
| `chatUi.js`, `chatUiData.js`, `chatUiPick.js` | components a decision model composes (`shared/ui-spec.js`): forms, views of the person's data, dashboards, the Jev playground, a calendar and a time grid |
| `chatDemo.js` | `/demo` (every block), `/demo jev`, `/demo splash` |
| `msgNotch.js`, `toolPanel.js`, `toolsGroup.js`, `toolRunLine.js`, `approvalCard.js` | the actions inside a message, the tool calls of a reply (grouped, with a headline), and approvals |
| `splashPill.js` | the notch on the splash's picture: use this wallpaper with a dark or light theme made from it |
| `chatPanels.js`, `chatPanelTexts.js`, `wallTile.js`, `wallWarm.js`, `chatThemes.js`, `themeChat.js` | wallpaper and theme blocks in the chat |
| `relaysPage.js`, `relays.js`, `relayWords.js` | Relays: the page (My relays, one relay, Connected apps), what the daemon has and the actions, the words. An older daemon keeps routines and connectors |
| `chatContext.js`, `chatUsage.js`, `chatSteps.js`, `chatConnectors.js` | context, usage, the step account and connectors, each as a quiet block |

The rest (`morph*.js`, `caret.js`, `depth.js`, `chime.js`, `payloads.js`, …) were already named for what they do.
