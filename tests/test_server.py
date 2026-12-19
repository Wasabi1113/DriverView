"""The game's local server: times, the team car file, and the guards."""
import json, os, sys, tempfile, threading, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from driver_view import server

tmp = tempfile.mkdtemp(); ws = os.path.join(tmp, "ws")
store = server.Store(folder=os.path.join(tmp, "data"), workspace=ws, fetch=lambda u: {})
srv = server.make_server(store, token="tok")
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

def call(method, path, body=None, token="tok", host=None, raw=False):
    req = urllib.request.Request("http://127.0.0.1:%d%s" % (port, path), method=method,
                                 data=json.dumps(body).encode() if body is not None else None)
    if token: req.add_header("X-Token", token)
    if host: req.add_header("Host", host)
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            data = r.read(); return r.status, data if raw else json.loads(data)
    except urllib.error.HTTPError as e:
        return e.code, None

st, s = call("GET", "/api/state")
assert st == 200 and s["best"] == {} and s["car"]["available"] is False
assert call("GET", "/api/state", token=None)[0] == 403
assert call("GET", "/api/state", host="evil.example")[0] == 403
assert call("GET", "/car/mesh")[0] == 404
assert call("GET", "/../server.py", raw=True)[0] == 404
st, page = call("GET", "/", raw=True)
assert st == 200 and b"__TOKEN__" not in page and b"tok" in page

assert call("POST", "/api/time", {"event": "autocross", "time": 41.25, "car": "Team car", "cones": 1})[1]["best"] is True
assert call("POST", "/api/time", {"event": "autocross", "time": 44.0, "car": "x"})[1]["best"] is False
assert call("POST", "/api/time", {"event": "autocross", "time": 39.5, "car": "x"})[1]["best"] is True
assert call("POST", "/api/time", {"event": "nonsense", "time": 5})[1]["best"] is False
assert call("POST", "/api/time", {"event": "skidpad", "time": "abc"})[1]["best"] is False
assert call("POST", "/api/time", {"event": "autocross", "time": 3}, token=None)[0] == 403
again = server.Store(folder=os.path.join(tmp, "data"), workspace=ws, fetch=lambda u: {})
assert again.best["autocross"]["time"] == 39.5, "best times survive a restart"

os.makedirs(os.path.join(ws, "shared"))
open(os.path.join(ws, "shared", "car_mesh.bin"), "wb").write(b"OCAR" + b"\0" * 40)
assert call("GET", "/api/state")[1]["car"]["available"] is True
st, data = call("GET", "/car/mesh", raw=True)
assert st == 200 and data[:4] == b"OCAR"

st, r = call("POST", "/api/uninstall", {})
assert st == 200 and r["ok"] is False, "not an installed copy here"
call("POST", "/api/times/clear", {})
assert call("GET", "/api/state")[1]["best"] == {}
srv.shutdown()
print("server ok")
