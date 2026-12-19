"""Starts the server and opens the game window (Edge in app mode)."""

import os
import subprocess
import sys
import threading
import time
import traceback
import webbrowser

from . import server, version, winfront

APP_DIR = server.APP_DIR


def _log_crash(text):
    try:
        os.makedirs(APP_DIR, exist_ok=True)
        with open(os.path.join(APP_DIR, "crash.log"), "a", encoding="utf-8") as fh:
            fh.write("%s\n%s\n\n" % (time.ctime(), text))
    except Exception:
        pass


def find_browser():
    roots = [os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles"),
             os.environ.get("LOCALAPPDATA")]
    tails = [("Microsoft", "Edge", "Application", "msedge.exe"),
             ("Google", "Chrome", "Application", "chrome.exe")]
    for tail in tails:
        for root in roots:
            if root:
                path = os.path.join(root, *tail)
                if os.path.isfile(path):
                    return path
    return None


def open_window(url, size=(1280, 820)):
    exe = find_browser()
    if exe:
        profile = os.path.join(APP_DIR, "window")
        try:
            os.makedirs(profile, exist_ok=True)
            subprocess.Popen([
                exe, "--app=%s" % url, "--window-size=%d,%d" % size,
                "--user-data-dir=%s" % profile, "--no-first-run",
                "--no-default-browser-check",
                "--disable-sync", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--disable-features=Translate,msImplicitSignin,msEdgeSignin"])
            winfront.bring_to_front_later("Driver View")
            return "app window"
        except Exception:
            _log_crash(traceback.format_exc())
    webbrowser.open(url)
    return "browser tab"


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    store = server.Store()
    port = 0
    for i, a in enumerate(argv):
        if a == "--port" and i + 1 < len(argv):
            port = int(argv[i + 1])
    srv = server.make_server(store, port=port)
    url = "http://127.0.0.1:%d/" % srv.server_address[1]
    print("Driver View %s is at %s" % (version.__version__, url))
    if "--no-window" not in argv:
        threading.Timer(0.4, lambda: print("Opened as", open_window(url))).start()
    try:
        if "--no-exit" in argv:
            srv.serve_forever()
        else:
            server.serve_until_closed(srv, store)
    except KeyboardInterrupt:
        pass
    except Exception:
        _log_crash(traceback.format_exc())
        raise
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
