"""Table familiale V1 : serveur local, état persistant, API de tours."""
import argparse
import hmac
import json
import secrets
import socket
import sqlite3
import ssl
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parents[1]
PLAYERS = ("lou", "gabin", "yaya", "ben")
POSITIONS = ("", "avant", "arriere", "couvert", "contact", "distance")
LOCK = threading.RLock()
MAX_AUDIO = 3 * 1024 * 1024
AUDIO_TYPES = {"audio/webm", "video/webm", "audio/ogg", "audio/mp4",
               "audio/wav", "audio/x-wav", "application/octet-stream"}

DEMO_ROUND = {
    "players": list(PLAYERS),
    "scene": "BANC D’ESSAI — Devant un vieux pont de pierre, une porte de fer bloque le passage. Un bruit de chaînes vient de l'autre côté. Un marchand effrayé attend près de vous.",
    "proposals": {
        "lou": ["Observer les traces près de la porte", "Envoyer le renardeau explorer"],
        "gabin": ["Examiner le mécanisme de la porte", "Soulever le verrou par télékinésie"],
        "yaya": ["Rassurer le marchand", "Inspecter les alentours à la recherche de blessés"],
        "ben": ["Protéger le groupe avec mon bouclier", "Tenter de pousser la porte"],
    },
}

class Table:
    def __init__(self, path, demo=False):
        self.demo = demo
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute("CREATE TABLE IF NOT EXISTS table_state (id INTEGER PRIMARY KEY, data TEXT NOT NULL)")
        row = self.db.execute("SELECT data FROM table_state WHERE id=1").fetchone()
        if row:
            self.data = json.loads(row[0])
        else:
            self.data = {"tokens": {p: secrets.token_urlsafe(24) for p in (*PLAYERS, "mj")},
                         "session": secrets.token_hex(12),
                         "round": 0, "phase": "idle", "players": [], "scene": "",
                         "proposals": {}, "actions": {}}
            self.save()
        if "session" not in self.data:
            self.data["session"] = secrets.token_hex(12)
            self.save()

    def save(self):
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO table_state VALUES (1,?)", (json.dumps(self.data, ensure_ascii=False),))

    def identity(self, token):
        if not isinstance(token, str) or not token.isascii():
            return None
        return next((p for p, t in self.data["tokens"].items() if hmac.compare_digest(t, token)), None)

    def state(self, who):
        d = self.data
        result = {k: d[k] for k in ("session", "round", "phase", "players", "scene")}
        result["demo"] = self.demo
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
            position = body.get("position", "")
            if not isinstance(action, str) or not action.strip() or len(action) > 4000:
                raise ValueError("Action vide ou trop longue")
            if not isinstance(equipment, list) or len(equipment) > 40 or any(not isinstance(x, str) or len(x) > 200 for x in equipment):
                raise ValueError("Équipement invalide")
            if position not in POSITIONS:
                raise ValueError("Position souhaitée invalide")
            d["actions"][who] = {"text": action.strip(), "equipment": equipment, "position": position}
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
        # Lire la requête avant le verrou global : un téléphone lent ne doit
        # pas bloquer les autres joueurs pendant l'envoi du corps HTTP.
        body = None
        if post:
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 65536:
                    raise ValueError()
                body = json.loads(self.rfile.read(size))
            except (ValueError, TypeError):
                return self.reply(400, {"error": "Requête JSON invalide"})
        with LOCK:
            who = self.server.table.identity(self.headers.get("Authorization", "").removeprefix("Bearer "))
            if not who:
                return self.reply(401, {"error": "Code d'accès invalide"})
            try:
                if post:
                    result = self.server.table.change(who, route, body)
                elif route == "/api/state":
                    result = self.server.table.state(who)
                else:
                    return self.reply(404, {"error": "Route inconnue"})
                self.reply(200, {"identity": who, **result,
                                 "voice": getattr(self.server, "transcriber", None) is not None})
            except PermissionError:
                self.reply(403, {"error": "Accès interdit"})
            except ValueError as exc:
                self.reply(409, {"error": str(exc)})
            except TypeError:
                self.reply(409, {"error": "Requête invalide"})

    def transcribe(self):
        transcriber = getattr(self.server, "transcriber", None)
        if transcriber is None:
            return self.reply(503, {"error": "Dictée locale non activée."})
        if not isinstance(self.connection, ssl.SSLSocket):
            return self.reply(403, {"error": "La dictée requiert une connexion HTTPS."})
        with LOCK:
            table = self.server.table
            who = table.identity(self.headers.get("Authorization", "").removeprefix("Bearer "))
            if who not in PLAYERS:
                return self.reply(403 if who else 401, {"error": "Accès joueur requis."})
            session = self.headers.get("X-JDR-Session")
            turn = self.headers.get("X-JDR-Round")
            def active():
                d = table.data
                return (d["session"] == session and str(d["round"]) == turn
                        and d["phase"] == "open" and who in d["players"])
            if not active():
                return self.reply(409, {"error": "Ce tour n'est plus ouvert."})
        if self.headers.get("Content-Type", "").split(";")[0] not in AUDIO_TYPES:
            return self.reply(415, {"error": "Format audio non pris en charge."})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_AUDIO:
                raise ValueError()
            self.connection.settimeout(30)
            audio = self.rfile.read(size)
            if len(audio) != size:
                raise ValueError()
        except (ValueError, OSError):
            return self.reply(400, {"error": "Enregistrement vide, incomplet ou trop volumineux."})
        with LOCK:
            if not active():
                return self.reply(409, {"error": "Ce tour n'est plus ouvert."})
        # Aucune écriture audio ou modification de la table. Le décodage et
        # l'inférence se font hors du verrou de jeu.
        try:
            result = transcriber.transcribe(audio)
        except ValueError as exc:
            return self.reply(400, {"error": str(exc)})
        except Exception as exc:
            print("Erreur dictée locale :", type(exc).__name__, flush=True)
            return self.reply(500, {"error": "Transcription impossible sur le PC."})
        finally:
            del audio
        with LOCK:
            if not active():
                return self.reply(409, {"error": "Tour terminé pendant la transcription."})
            return self.reply(200, {"identity": who, "text": result})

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
        route = urlsplit(self.path).path
        if route == "/api/transcribe":
            return self.transcribe()
        return self.api(route, True)

def local_address():
    # Une connexion UDP sans envoi de paquet indique l'adresse de l'interface
    # utilisée par défaut. Aucun service externe n'est interrogé.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("192.0.2.1", 9))
            return sock.getsockname()[0]
    except OSError:
        return "127.0.0.1"

def run(args, db):
    db.touch(mode=0o600, exist_ok=True)
    db.chmod(0o600)
    table = Table(db, demo=args.demo)
    if args.demo:
        table.change("mj", "/api/round", DEMO_ROUND)
    try:
        with ThreadingHTTPServer((args.host, args.port), Handler) as server:
            server.table = table
            port = server.server_address[1]
            address = args.lan_ip or (local_address() if args.host == "0.0.0.0" else args.host)
            scheme = "http"
            if args.voice:
                if __package__:
                    from .local_tls import private_tls
                    from .voice import LocalTranscriber
                else:
                    from local_tls import private_tls
                    from voice import LocalTranscriber
                context, certificate = private_tls(address)
                print("Chargement de Whisper local (premier lancement : téléchargement du modèle)…", flush=True)
                server.transcriber = LocalTranscriber(args.voice_model, args.voice_device)
                server.socket = context.wrap_socket(server.socket, server_side=True)
                scheme = "https"
                print("Certificat public à importer une seule fois :", certificate, flush=True)
                print("Ne jamais partager ca.key. Dictée locale activée.", flush=True)
            print("\n" + ("BANC D’ESSAI — partie fictive, aucun appel IA." if args.demo else "Table de jeu locale."), flush=True)
            print("Liens privés : transmettre uniquement celui de chaque joueur.", flush=True)
            mj_address = "127.0.0.1" if args.host in ("0.0.0.0", "127.0.0.1") else address
            print(f"MJ : {scheme}://{mj_address}:{port}/?mj=1#code={table.data['tokens']['mj']}", flush=True)
            for name in PLAYERS:
                print(f"{name.capitalize()} : {scheme}://{address}:{port}/?perso={name}#code={table.data['tokens'][name]}", flush=True)
            print("Ctrl+C pour arrêter. Ne partage pas les liens sur Internet.", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                print("\nTable arrêtée.", flush=True)
    finally:
        table.db.close()

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--voice", action="store_true", help="Dictée locale et HTTPS privé")
    parser.add_argument("--voice-model", default="small")
    parser.add_argument("--voice-device", choices=("cpu", "cuda"), default="cpu")
    parser.add_argument("--lan-ip", help="IPv4 locale à afficher et certifier si la détection est incorrecte")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--db", default=None)
    group.add_argument("--demo", action="store_true", help="Partie fictive temporaire, préremplie, sans API IA")
    args = parser.parse_args()
    if args.demo:
        with tempfile.TemporaryDirectory(prefix="jdr-banc-") as directory:
            run(args, Path(directory) / "table.sqlite3")
    else:
        db = Path(args.db or Path.home()/".jdr-table.sqlite3").expanduser().resolve()
        if db == ROOT or ROOT in db.parents:
            parser.error("La base privée doit rester hors du dépôt")
        run(args, db)

