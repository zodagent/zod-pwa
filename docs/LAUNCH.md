# Launch kit

Virality cannot be engineered, and buying or faking stars gets a repo flagged (GitHub removes them). These are the honest levers, with drafts to adapt. Post them yourself, in your own words.

## Before posting
- Upload `docs/social-preview.png` in the repository's Settings → Social preview.
- Check the README's first screen: pitch, Try it now, the screenshot.
- Have one 20 to 30 second screen recording of a real run (a step shown as "Decided: …", an approval, a routine). Drag it into the README on GitHub.

## Show HN (title, then a first comment)
**Show HN: Zod, an open source AI agent workspace that runs in your browser (MIT)**

> I built Zod because I wanted an agent that asks before it acts, keeps my data in my browser, and doesn't need a server or an account. The whole UI is one three.js canvas, drawn like a game. A small decision model (Jev, on the Decisions API) picks each step from a closed list and the chat model only writes the words; in an independent test Jev cost 1/138 to 1/498 of a frontier model per decision (but it is weak at hard reasoning, so it only gets closed questions). Works with OpenRouter, OpenAI, Ollama. Optional Go daemon adds files, a terminal, routines and MCP. Try it: https://zodagent.github.io/zod-pwa/ · Code: https://github.com/zodagent/zod-pwa. I would love feedback, especially on what to remove.

## Reddit (r/LocalLLaMA, r/selfhosted, r/opensource): lead with the local angle
"Open source, local-first AI agent workspace that runs in your browser: works with Ollama/LM Studio, no server, no account, MCP through a small Go daemon." Link the repo, not the site, and answer every comment.

## X / social (one screenshot or clip)
"An AI agent in your browser that asks before it acts. Open source, no account, bring any model. A decision model picks each step, the big model only writes. Try it: <link>"

## After
- Reply to every issue and comment within a day; turn good questions into FAQ entries.
- Keep the four `good first issue` tasks open and fresh.
- Cut a release note on each daemon/extension release; link it from Discussions.
