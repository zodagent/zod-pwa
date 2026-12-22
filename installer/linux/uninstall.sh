#!/bin/sh
# Zod Agent — Linux uninstaller (copied next to the app by install.sh; also what the tray's "Uninstall Zod Agent…" runs).
# Asks once to uninstall, then whether to keep your vaults and settings. Removes the app, its menu entry and its caches; if you say so, also the
# vaults (~/.zodagent) and the credentials and approvals (~/.config/zod).
#   ZOD_UNINSTALL_DATA=yes|no   answer the keep-your-data question without asking (yes = keep)
#   ZOD_UNINSTALL_PID=<pid>     a running Zod to stop first (the tray passes its own)
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
DATA="${ZOD_DATA_DIR:-$HOME/.zodagent}"
CONFIG="${ZOD_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/zod}"
have() { command -v "$1" >/dev/null 2>&1; }
gui() { have zenity && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; }
tty_ok() { [ -t 0 ]; }

# 1. Are you sure? (skipped when the answers were given up front)
if [ -z "${ZOD_UNINSTALL_DATA:-}" ]; then
  if gui; then
    zenity --question --title "Uninstall Zod Agent" --text "Uninstall Zod Agent from this computer?" 2>/dev/null || exit 0
  elif tty_ok; then
    printf 'Uninstall Zod Agent from this computer? [y/N] '; read -r a; case "${a:-n}" in y*|Y*) ;; *) exit 0 ;; esac
  else
    exit 0 # nobody to ask: do nothing rather than remove it silently
  fi
fi

# 2. Keep your vaults and settings? (anything unclear keeps them)
KEEP=yes
if [ -n "${ZOD_UNINSTALL_DATA:-}" ]; then
  KEEP="$ZOD_UNINSTALL_DATA" # yes = keep, no = delete (non-interactive)
elif [ -d "$DATA" ] || [ -d "$CONFIG" ]; then
  if gui; then
    zenity --question --title "Uninstall Zod Agent" --text "Keep your vaults and settings?\n\nYes keeps them ($DATA and $CONFIG) so a new install picks them up.\nNo deletes everything Zod saved, including saved keys." 2>/dev/null && KEEP=yes || KEEP=no
  elif tty_ok; then
    printf 'Keep your vaults and settings in %s and %s? [Y/n] ' "$DATA" "$CONFIG"; read -r a; case "${a:-y}" in n*|N*) KEEP=no ;; esac
  fi
fi

# 3. Stop a running Zod (and the launcher that started it), so no file is held
if [ -n "${ZOD_UNINSTALL_PID:-}" ] && kill -0 "$ZOD_UNINSTALL_PID" 2>/dev/null; then
  PARENT="$(ps -o ppid= -p "$ZOD_UNINSTALL_PID" 2>/dev/null | tr -d ' ' || true)"
  kill "$ZOD_UNINSTALL_PID" 2>/dev/null || true
  case "$(ps -o comm= -p "${PARENT:-0}" 2>/dev/null || true)" in *launcher*) kill "$PARENT" 2>/dev/null || true ;; esac
  n=0; while kill -0 "$ZOD_UNINSTALL_PID" 2>/dev/null && [ "$n" -lt 25 ]; do sleep 0.2; n=$((n + 1)); done
fi

APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
rm -f "$APPS/zod-agent.desktop"
rm -f "${XDG_CONFIG_HOME:-$HOME/.config}/autostart/zod-agent.desktop"
# Only delete a folder that really is a Zod folder (current layouts, or the older sqlite/store ones), never an arbitrary ZOD_DATA_DIR / ZOD_CONFIG_DIR.
if [ "$KEEP" = no ]; then
  if [ -d "$DATA/workspace" ] || [ -f "$DATA/vaults.json" ] || [ -f "$DATA/zodagent.sqlite" ] || [ -d "$DATA/store" ]; then rm -rf "$DATA"; fi
  if [ -d "$CONFIG/secrets" ] || [ -d "$CONFIG/decisions" ] || [ -d "$CONFIG/agent" ] || [ -f "$CONFIG/.migrated" ]; then rm -rf "$CONFIG"; fi
fi
# the install folder last: this script lives in it
cd / && rm -rf "$HERE"
echo "Zod Agent was removed."
