"""Table familiale V1 : serveur local, état persistant, API de tours."""
import argparse
import hmac
import json
import secrets
import sqlite3
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parents[1]
PLAYERS = ("lou", "gabin", "yaya", "ben")
LOCK = threading.RLock()

class Table:
    def __init__(self, path):
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute("CREATE TABLE IF NOT EXISTS table_state (id INTEGER PRIMARY KEY, data TEXT NOT NULL)")
        row = self.db.execute("SELECT data FROM table_state WHERE id=1").fetchone()
        if row:
            self.data = json.loads(row[0])
        else:
            self.data = {"tokens": {p: secrets.token_urlsafe(24) for p in (*PLAYERS, "mj")},
                         "round": 0, "phase": "idle", "players": [], "scene": "",
                         "proposals": {}, "actions": {}}
            self.save()

    def save(self):
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO table_state VALUES (1,?)", (json.dumps(self.data, ensure_ascii=False),))

    def identity(self, token):
        return next((p for p, t in self.data["tokens"].items() if hmac.compare_digest(t, token)), None)

    def state(self, who):
        d = self.data
        result = {k: d[k] for k in ("round", "phase", "players", "scene")}
        result["ready"] = list(d["actions"])
        result["proposals"] = d["proposals"] if who == "mj" else d["proposals"].get(who, [])
        result["action"] = d["actions"].get(who)
        if who == "mj" and d["phase"] == "collected":
            result["actions"] = d["actions"]
        return result

    def change(self, who, route, body):
        d = self.data
        if not isinstance(body, dict):
            raise ValueError("Objet JSON attendu")
        if route == "/api/round":
            if who != "mj":
                raise PermissionError()
            if d["phase"] == "open":
                raise ValueError("Tour déjà ouvert")
            players = body.get("players", [])
            scene = body.get("scene", "")
            proposals = body.get("proposals", {})
            if not isinstance(players, list) or not players or any(p not in PLAYERS for p in players) or len(set(players)) != len(players):
                raise ValueError("Sélection de joueurs invalide")
            if not isinstance(scene, str) or len(scene) > 12000 or not isinstance(proposals, dict):
                raise ValueError("Scène ou propositions invalides")
            clean = {}
            for p in players:
                items = proposals.get(p, [])
                if not isinstance(items, list) or len(items) > 8 or any(not isinstance(i, str) or len(i) > 500 for i in items):
                    raise ValueError("Propositions invalides")
                clean[p] = [i.strip() for i in items if i.strip()]
            d.update(round=d["round"]+1, phase="open", players=players, scene=scene, proposals=clean, actions={})
        elif route == "/api/action":
            if who not in d["players"]:
                raise PermissionError()
            if d["phase"] != "open" or body.get("round") != d["round"]:
                raise ValueError("Ce tour n'est plus ouvert")
            action = body.get("text", "")
            equipment = body.get("equipment", [])
            if not isinstance(action, str) or not action.strip() or len(action) > 4000:
                raise ValueError("Action vide ou trop longue")
            if not isinstance(equipment, list) or len(equipment) > 40 or any(not isinstance(x, str) or len(x) > 200 for x in equipment):
                raise ValueError("Équipement invalide")
            d["actions"][who] = {"text": action.strip(), "equipment": equipment}
        elif route == "/api/collect":
            if who != "mj":
                raise PermissionError()
            if body.get("round") != d["round"]:
                raise ValueError("Numéro de tour incorrect")
            if d["phase"] == "collected":
                return self.state(who)
            if d["phase"] != "open" or set(d["actions"]) != set(d["players"]):
                raise ValueError("Toutes les actions ne sont pas validées")
            d["phase"] = "collected"
        else:
            raise ValueError("Route inconnue")
        self.save()
        return self.state(who)

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def reply(self, status, data):
        raw = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def api(self, route, post=False):
        if post and self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            return self.reply(415, {"error": "JSON requis"})
        with LOCK:
            who = self.server.table.identity(self.headers.get("Authorization", "").removeprefix("Bearer "))
            if not who:
                return self.reply(401, {"error": "Code d'accès invalide"})
            try:
                if post:
                    size = int(self.headers.get("Content-Length", "0"))
                    if not 0 < size <= 65536:
                        raise ValueError("Taille de requête invalide")
                    body = json.loads(self.rfile.read(size))
                    result = self.server.table.change(who, route, body)
                elif route == "/api/state":
                    result = self.server.table.state(who)
                else:
                    return self.reply(404, {"error": "Route inconnue"})
                self.reply(200, {"identity": who, **result})
            except PermissionError:
                self.reply(403, {"error": "Accès interdit"})
            except (ValueError, TypeError):
                self.reply(409, {"error": "Requête invalide ou tour indisponible"})

    def static_allowed(self):
        path = unquote(urlsplit(self.path).path)
        parts = path.split("/")
        if any(p.startswith(".") for p in parts if p):
            return False
        return path == "/" or (len(parts) == 2 and Path(path).suffix.lower() in {".html", ".js", ".css", ".json", ".jpg", ".png", ".webp", ".svg"}) or path.startswith("/images/")

    def do_GET(self):
        route = urlsplit(self.path).path
        if route.startswith("/api/"):
            return self.api(route)
        if not self.static_allowed():
            return self.send_error(404)
        return super().do_GET()

    def do_HEAD(self):
        if not self.static_allowed():
            return self.send_error(404)
        return super().do_HEAD()

    def list_directory(self, path):
        self.send_error(403)

    def do_POST(self):
        return self.api(urlsplit(self.path).path, True)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", default=str(Path.home()/".jdr-table.sqlite3"))
    args = parser.parse_args()
    db = Path(args.db).expanduser().resolve()
    if db == ROOT or ROOT in db.parents:
        parser.error("La base privée doit rester hors du dépôt")
    db.touch(mode=0o600, exist_ok=True)
    db.chmod(0o600)
    table = Table(db)
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    server.table = table
    print("Codes privés (ne pas publier) :", flush=True)
    for p, token in table.data["tokens"].items():
        print(f"{p}: {token}", flush=True)
    print(f"Table sur http://{args.host}:{args.port}", flush=True)
    server.serve_forever()
