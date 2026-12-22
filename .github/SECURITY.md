# Security policy

The Zod app is a static website: there is no server and no account. Your chats and settings are files in your browser, and your model key stays in this
browser's `localStorage`; the chat goes straight to the provider you linked. The daemon and the Chrome extension are separate repositories with their own policies.

## Supported versions

Only the latest published version (https://zodagent.github.io/zod-pwa/ always serves it).

## Reporting a vulnerability

Please do **not** open a public issue for something exploitable. Use GitHub's private "Report a vulnerability" on this repository, or write to
**contact@zodagent.com** with a description, the steps to reproduce and the version (`/version.json`). You will get an acknowledgement within a few days;
credit is yours unless you prefer otherwise.

Examples of what is in scope: a key or token leaving the browser for any address but the linked provider, a page or tool result making the app act without
the approval the person's settings ask for, a script injected through a chat or a wallpaper name.
