#!/bin/sh
# Zod Agent — Linux installer. Run it from the unpacked folder (the one with bin/ and Resources/ next to this file).
#
# Asks (with a window when zenity or kdialog is installed, else in the terminal):
#   1. On this computer — ~/.local/share/zod-agent, a menu entry, and an uninstaller in the same folder.
#   2. Portable, on a USB drive — you pick a mounted removable drive; Zod goes to <drive>/ZodPortable with a portable.flag
#      file, so its vaults and settings stay on the drive and nothing is left on this computer.
#
# Non-interactive use (also what the tests use): ZOD_INSTALL_MODE=local|portable  ZOD_INSTALL_TARGET=<folder>
#   ZOD_INSTALL_NO_MENU=1 skips the menu entry.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
APP_NAME="Zod Agent"

[ -d "$HERE/bin" ] && [ -d "$HERE/Resources" ] || { echo "Run install.sh from the unpacked Zod folder (bin/ and Resources/ must sit next to it)." >&2; exit 1; }

have() { command -v "$1" >/dev/null 2>&1; }
say() { if have zenity && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then zenity --info --title "$APP_NAME" --text "$1" 2>/dev/null || true; else echo "$1"; fi; }

ask_mode() {
  if [ -n "${ZOD_INSTALL_MODE:-}" ]; then echo "$ZOD_INSTALL_MODE"; return; fi
  if have zenity && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    zenity --list --radiolist --title "Install $APP_NAME" --text "How do you want to install Zod?" \
      --column "" --column "id" --column "Choice" --hide-column=2 \
      TRUE local "On this computer (menu entry, uninstaller included)" \
      FALSE portable "Portable, on a USB drive (runs anywhere, data stays on the drive)" 2>/dev/null || exit 1
  else
    printf '1) On this computer\n2) Portable, on a USB drive\nChoose [1]: ' >&2
    read -r a; [ "${a:-1}" = 2 ] && echo portable || echo local
  fi
}

# Mounted removable volumes, one path per line.
drives() {
  have lsblk || return 0
  lsblk -rno RM,HOTPLUG,TRAN,MOUNTPOINT 2>/dev/null | awk '($1==1||$2==1||$3=="usb") && $4!="" && $4!="/" && $4 !~ /^\/boot/ {print $4}' | sed 's/\\x20/ /g'
}

ask_drive() {
  d="$(drives)"
  [ -n "$d" ] || { say "No USB drive found. Plug one in and run the installer again."; exit 1; }
  if have zenity && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    # shellcheck disable=SC2086
    printf '%s\n' "$d" | zenity --list --title "Choose a USB drive" --column "Drive" 2>/dev/null || exit 1
  else
    echo "Drives:" >&2; printf '%s\n' "$d" | nl >&2; printf 'Number [1]: ' >&2; read -r n
    printf '%s\n' "$d" | sed -n "${n:-1}p"
  fi
}

MODE="$(ask_mode)"
if [ "$MODE" = portable ]; then
  if [ -n "${ZOD_INSTALL_TARGET:-}" ]; then TARGET="$ZOD_INSTALL_TARGET"; else TARGET="$(ask_drive)/ZodPortable"; fi
else
  TARGET="${ZOD_INSTALL_TARGET:-${XDG_DATA_HOME:-$HOME/.local/share}/zod-agent}"
fi

mkdir -p "$TARGET"
# copy the bundle (not this installer's own scripts twice)
( cd "$HERE" && tar cf - . ) | ( cd "$TARGET" && tar xf - )

if [ "$MODE" = portable ]; then
  echo "This folder is a portable Zod: its data is kept in ZodData beside it." > "$TARGET/portable.flag"
  mkdir -p "$TARGET/ZodData"
  printf '#!/bin/sh\ncd "$(dirname "$0")" || exit 1\nexec ./bin/launcher\n' > "$TARGET/Start Zod.sh"
  chmod +x "$TARGET/Start Zod.sh"
  say "Zod is on the drive. Open ${TARGET}/Start Zod.sh to run it.
(A drive formatted FAT or exFAT cannot mark programs as runnable: use ext4, or run: sh \"$TARGET/Start Zod.sh\")"
else
  cp "$HERE/uninstall.sh" "$TARGET/uninstall.sh" 2>/dev/null || true
  chmod +x "$TARGET/uninstall.sh" 2>/dev/null || true
  if [ -z "${ZOD_INSTALL_NO_MENU:-}" ]; then
    APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
    mkdir -p "$APPS"
    ICON="$TARGET/Resources/appIcon.png"; [ -f "$ICON" ] || ICON="$TARGET/Resources/app/icon.png"
    cat > "$APPS/zod-agent.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=$APP_NAME
Exec="$TARGET/bin/launcher"
Icon=$ICON
Terminal=false
Categories=Office;Utility;
DESK
  fi
  say "Zod is installed in $TARGET. Find it in your applications menu."
fi
