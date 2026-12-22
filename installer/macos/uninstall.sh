#!/bin/sh
# Zod Agent — macOS uninstaller. Double-click "Uninstall Zod Agent.command" on the disk image, or use "Uninstall Zod Agent…" in the menu-bar menu.
# Asks once to uninstall, then whether to keep your vaults and settings. Removes the app and its caches; if you say so, also the vaults
# (~/.zodagent) and the credentials and approvals (~/Library/Application Support/Zod).
#   ZOD_APP_PATH=<the .app>      what to remove (default /Applications/Zod Agent.app, then ~/Applications)
#   ZOD_UNINSTALL_DATA=yes|no    answer the keep-your-data question without asking (yes = keep)
#   ZOD_UNINSTALL_PID=<pid>      a running Zod to stop first (the menu-bar item passes its own)
set -eu
DATA="${ZOD_DATA_DIR:-$HOME/.zodagent}"
CONFIG="${ZOD_CONFIG_DIR:-$HOME/Library/Application Support/Zod}"
APP="${ZOD_APP_PATH:-}"
if [ -z "$APP" ]; then
  for c in "/Applications/Zod Agent.app" "$HOME/Applications/Zod Agent.app"; do [ -d "$c" ] && APP="$c" && break; done
fi
ask() { osascript -e "button returned of (display dialog \"$1\" with title \"Uninstall Zod Agent\" buttons {\"$2\", \"$3\"} default button \"$3\")" 2>/dev/null || echo "$2"; }

if [ -z "${ZOD_UNINSTALL_DATA:-}" ]; then
  [ "$(ask "Uninstall Zod Agent from this Mac?" "Cancel" "Uninstall")" = "Uninstall" ] || exit 0
fi

KEEP=yes
if [ -n "${ZOD_UNINSTALL_DATA:-}" ]; then
  KEEP="$ZOD_UNINSTALL_DATA"
elif [ -d "$DATA" ] || [ -d "$CONFIG" ]; then
  [ "$(ask "Keep your vaults and settings?\n\nKeeping them leaves $DATA and the saved keys so a new install picks them up. Deleting removes everything Zod saved." "Delete" "Keep")" = "Keep" ] || KEEP=no
fi

if [ -n "${ZOD_UNINSTALL_PID:-}" ] && kill -0 "$ZOD_UNINSTALL_PID" 2>/dev/null; then
  kill "$ZOD_UNINSTALL_PID" 2>/dev/null || true
  n=0; while kill -0 "$ZOD_UNINSTALL_PID" 2>/dev/null && [ "$n" -lt 25 ]; do sleep 0.2; n=$((n + 1)); done
fi
# a Zod started by hand (no pid given): ask it to quit through its own app name
osascript -e 'tell application "Zod Agent" to quit' >/dev/null 2>&1 || true

[ -n "$APP" ] && [ -d "$APP" ] && rm -rf "$APP"
rm -rf "$HOME/Library/Caches/dev.zodagent.app" "$HOME/Library/Application Support/dev.zodagent.app" "$HOME/Library/Preferences/dev.zodagent.app.plist" "$HOME/Library/Saved Application State/dev.zodagent.app.savedState"
# Only delete a folder that really is a Zod folder, never an arbitrary ZOD_DATA_DIR / ZOD_CONFIG_DIR.
if [ "$KEEP" = no ]; then
  if [ -d "$DATA/workspace" ] || [ -f "$DATA/vaults.json" ] || [ -f "$DATA/zodagent.sqlite" ] || [ -d "$DATA/store" ]; then rm -rf "$DATA"; fi
  if [ -d "$CONFIG/secrets" ] || [ -d "$CONFIG/decisions" ] || [ -d "$CONFIG/agent" ] || [ -f "$CONFIG/.migrated" ]; then rm -rf "$CONFIG"; fi
fi
echo "Zod Agent was removed."
