# src/client

The canvas: a Three.js scene (`three/canvasApp.js` loads the parts in `three/canvas/`), `three/zodLive.js` (the server connection and the run events) and `three/zodFiles.js` (reads chats, routines, settings and notifications as files through /api/files with the shared parsers in `src/shared`).

- Reads: the files API and the event stream. Writes: files through the same API; settings through the server (secrets go to `private/`).
- Contract: [[CONTRACT]]. The server side: [[src/server/README]].

See also: [[README]], [[src/zod/README]].
