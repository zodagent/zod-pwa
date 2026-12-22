# Instructions for AI agents

The rules for working in this repo, including how and why to release, are in [[CLAUDE]] (short rule sheet) and in the
"Working in this repo, and why" section of [[README]]. Release system and where things are built: [[RELEASING]].

The one rule that matters most: ship with `bun run ship patch "what changed"`; never hand-bump versions, tag, or `git push --tags`.
