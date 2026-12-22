#!/usr/bin/env python3
# A screenshot through the desktop portal (org.freedesktop.portal.Screenshot): the one silent capture a Wayland session allows.
# usage: portal-screenshot.py <out.png> [timeout-seconds]      prints one JSON line: {"ok": true} or {"ok": false, "error": "..."}
# It tells the portal which app is asking (org.freedesktop.host.portal.Registry.Register, on the same connection as the request) so the
# desktop can ask the person ONCE, name the app in its question, and remember the answer. Without that the desktop sees an anonymous process
# and asks every time, or not at all. The registration and the request must share one connection, which is why this is not a gdbus call.
import json
import shutil
import sys
import urllib.parse

APP_ID = "dev.zodagent.app"


def say(**kw):
    print(json.dumps(kw))
    sys.exit(0 if kw.get("ok") else 1)


try:
    import gi

    gi.require_version("Gio", "2.0")
    from gi.repository import Gio, GLib
except Exception as e:  # no GLib bindings: the caller falls back
    say(ok=False, error=f"python3 GLib bindings are missing ({e})")

out = sys.argv[1] if len(sys.argv) > 1 else ""
limit = int(sys.argv[2]) if len(sys.argv) > 2 else 90
if not out:
    say(ok=False, error="no output path")

bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
DEST, PATH = "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop"

try:  # an older desktop has no registry: ask anyway
    bus.call_sync(DEST, PATH, "org.freedesktop.host.portal.Registry", "Register",
                  GLib.Variant("(sa{sv})", (APP_ID, {})), None, Gio.DBusCallFlags.NONE, 5000, None)
except Exception:
    pass

token = "zod%d" % (GLib.get_monotonic_time() // 1000)
sender = bus.get_unique_name().lstrip(":").replace(".", "_")
request = f"/org/freedesktop/portal/desktop/request/{sender}/{token}"
loop = GLib.MainLoop()
result = {}


def on_response(_c, _s, _p, _i, _n, params, *_a):
    code, details = params.unpack()
    result["code"], result["uri"] = code, details.get("uri")
    loop.quit()


bus.signal_subscribe(DEST, "org.freedesktop.portal.Request", "Response", request, None,
                     Gio.DBusSignalFlags.NONE, on_response)
try:
    bus.call_sync(DEST, PATH, "org.freedesktop.portal.Screenshot", "Screenshot",
                  GLib.Variant("(sa{sv})", ("", {"interactive": GLib.Variant("b", False),
                                                 "handle_token": GLib.Variant("s", token)})),
                  None, Gio.DBusCallFlags.NONE, 10000, None)
except Exception as e:
    say(ok=False, error=f"the desktop portal refused the request ({e})")


def timeout():
    loop.quit()
    return False


GLib.timeout_add_seconds(limit, timeout)
loop.run()
if "code" not in result:
    say(ok=False, error="no answer from the desktop: a permission question may be waiting on your screen")
if result["code"] != 0 or not result.get("uri"):
    say(ok=False, error="the screenshot was not allowed (you can allow it in Settings, Privacy)")
path = urllib.parse.unquote(urllib.parse.urlparse(result["uri"]).path)
shutil.copyfile(path, out)
say(ok=True)
