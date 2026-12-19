"""Local server for the game window: serves the page, the team car handed
over by Pose Assistant, and keeps the best times."""

import json
import mimetypes
import os
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from . import selfremove, updater, version

WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP_DIR = os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"),
                       "DriverView")
EVENTS = ("autocross", "skidpad", "acceleration")
CAR_FILE = "car_mesh.bin"      # written by Pose Assistant, see CONTRACT.md
MAX_NAME = 24


def workspace_path():
    """The shared folder. Aero Cloud passes it; alone, the usual place."""
    path = os.environ.get("OSPREY_WORKSPACE", "").strip()
    return path or os.path.join(os.path.expanduser("~"), "Documents",
                                "Osprey Aero Workspace")


class Store:
    def __init__(self, folder=None, workspace=None, fetch=updater._http_json):
        self.folder = folder or APP_DIR
        os.makedirs(self.folder, exist_ok=True)
        self.path = os.path.join(self.folder, "times.json")
        self.workspace = workspace or workspace_path()
        self.lock = threading.RLock()
        self.best = {}
        self.options = {}
        try:
            with open(self.path, encoding="utf-8") as fh:
                saved = json.load(fh)
            self.best = {k: v for k, v in (saved.get("best") or {}).items()
                         if k in EVENTS and isinstance(v, dict)}
            if isinstance(saved.get("options"), dict):
                self.options = saved["options"]
        except Exception:
            pass
        self.updater = updater.Updater(folder=os.path.join(self.folder, "updates"),
                                       fetch=fetch)
        self.last_ping = 0.0
        self.seen_ping = False

    def car_path(self):
        return os.path.join(self.workspace, "shared", CAR_FILE)

    def car_info(self):
        try:
            st = os.stat(self.car_path())
            return {"available": st.st_size > 16, "bytes": st.st_size, "time": st.st_mtime}
        except OSError:
            return {"available": False, "bytes": 0, "time": 0}

    def _save(self):
        try:
            tmp = self.path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump({"best": self.best, "options": self.options}, fh)
            os.replace(tmp, self.path)
        except OSError:
            pass

    def record(self, event, seconds, car, cones=0):
        """Keep a time if it beats the best for that event. Returns True then."""
        try:
            seconds = float(seconds)
        except (TypeError, ValueError):
            return False
        if event not in EVENTS or not (1.0 < seconds < 3600.0):
            return False
        with self.lock:
            old = self.best.get(event)
            if old and old.get("time", 1e9) <= seconds:
                return False
            self.best[event] = {"time": round(seconds, 3), "car": str(car or "")[:MAX_NAME],
                                "cones": int(cones or 0), "when": time.time()}
            self._save()
            return True

    def set_options(self, patch):
        if not isinstance(patch, dict):
            return
        with self.lock:
            for key in ("car", "camera", "event", "sound"):
                if key in patch and isinstance(patch[key], (str, bool, int, float)):
                    self.options[key] = patch[key]
            self._save()

    def clear_times(self):
        with self.lock:
            self.best = {}
            self._save()

    def describe(self):
        with self.lock:
            return {"version": version.__version__, "best": dict(self.best),
                    "options": dict(self.options), "car": self.car_info(),
                    "installed": os.path.isfile(os.path.join(ROOT, "unins000.exe"))}


class Handler(BaseHTTPRequestHandler):
    server_version = "DriverView"
    protocol_version = "HTTP/1.1"
    store = None
    token = ""
    allowed_hosts = ()

    def log_message(self, *a):
        pass

    def _host_ok(self):
        return (self.headers.get("Host") or "").lower() in self.allowed_hosts

    def _send(self, code, body, ctype="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _authed(self, query):
        given = self.headers.get("X-Token") or (query.get("t") or [""])[0]
        return secrets.compare_digest(given, self.token)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > 200_000:
            return {}
        try:
            data = json.loads(self.rfile.read(n).decode("utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def do_GET(self):
        if not self._host_ok():
            return self._send(403, {"error": "bad host"})
        url = urlparse(self.path)
        query = parse_qs(url.query)
        if url.path.startswith("/api/") or url.path == "/car/mesh":
            if not self._authed(query):
                return self._send(403, {"error": "bad token"})
            if url.path == "/api/state":
                return self._send(200, self.store.describe())
            if url.path == "/api/ping":
                self.store.last_ping = time.time()
                self.store.seen_ping = True
                return self._send(200, {"ok": True})
            if url.path == "/api/update/status":
                return self._send(200, self.store.updater.status())
            if url.path == "/car/mesh":
                try:
                    with open(self.store.car_path(), "rb") as fh:
                        return self._send(200, fh.read(), "application/octet-stream")
                except OSError:
                    return self._send(404, {"error": "no team car yet"})
            return self._send(404, {"error": "no such call"})
        return self._static(url.path)

    def _static(self, path):
        if path in ("", "/"):
            path = "/index.html"
        rel = os.path.normpath(path.lstrip("/")).replace("\\", "/")
        full = os.path.normpath(os.path.join(WEB_DIR, rel))
        if not full.startswith(os.path.normpath(WEB_DIR) + os.sep) \
                or not os.path.isfile(full):
            return self._send(404, "not found", "text/plain")
        with open(full, "rb") as fh:
            data = fh.read()
        if rel == "index.html":
            data = data.replace(b"__TOKEN__", self.token.encode())
        ctype = "text/javascript" if full.endswith(".js") else \
            (mimetypes.guess_type(full)[0] or "application/octet-stream")
        self._send(200, data, ctype)

    def do_POST(self):
        if not self._host_ok():
            return self._send(403, {"error": "bad host"})
        url = urlparse(self.path)
        if not self._authed(parse_qs(url.query)):
            return self._send(403, {"error": "bad token"})
        origin = self.headers.get("Origin")
        if origin and origin.lower().replace("http://", "") not in self.allowed_hosts:
            return self._send(403, {"error": "bad origin"})
        body, store, path = self._body(), self.store, url.path

        if path == "/api/time":
            new = store.record(body.get("event"), body.get("time"), body.get("car"),
                               body.get("cones"))
            return self._send(200, {"best": new, "all": store.describe()["best"]})
        if path == "/api/options":
            store.set_options(body)
            return self._send(200, {"ok": True})
        if path == "/api/times/clear":
            store.clear_times()
            return self._send(200, {"ok": True})
        if path == "/api/uninstall":
            plan = selfremove.plan(ROOT, [APP_DIR])
            if plan.get("error"):
                return self._send(200, {"ok": False, "error": plan["error"]})
            if not selfremove.start(plan):
                return self._send(200, {"ok": False, "error": "Windows would not start the cleanup. Remove it in Settings, Apps instead."})
            self._send(200, {"ok": True})
            threading.Timer(0.8, os._exit, args=(0,)).start()
            return
        if path == "/api/update/check":
            return self._send(200, store.updater.check(force=bool(body.get("force"))))
        if path == "/api/update/install":
            return self._send(200, {"started": store.updater.install()})
        return self._send(404, {"error": "no such call"})


def make_server(store, port=0, token=None):
    token = token or secrets.token_urlsafe(24)
    handler = type("GameHandler", (Handler,), {})
    server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    server.daemon_threads = True
    port = server.server_address[1]
    handler.store = store
    handler.token = token
    handler.allowed_hosts = ("127.0.0.1:%d" % port, "localhost:%d" % port)
    server.token = token
    return server


def serve_until_closed(server, store, idle_seconds=150.0, first_ping=180.0):
    """Run until the window has been closed for a while."""
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    started = time.time()
    while thread.is_alive():
        time.sleep(1.0)
        now = time.time()
        if store.seen_ping:
            if now - store.last_ping > idle_seconds:
                break
        elif now - started > first_ping:
            break
    server.shutdown()
