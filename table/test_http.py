"""Tests du protocole réel : 5 clients, 1 serveur, aucune API IA."""
import json
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from table.server import DEMO_ROUND, PLAYERS, Handler, Table


class QuietHandler(Handler):
    def log_message(self, *_):
        pass


class TestHttp(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.table = Table(Path(self.temp.name) / "bench.sqlite3", demo=True)
        self.table.change("mj", "/api/round", DEMO_ROUND)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        self.server.table = self.table
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.table.db.close()
        self.temp.cleanup()

    def req(self, role, route="state", body=None, raw=None):
        token = self.table.data["tokens"].get(role, "invalid")
        headers = {"Authorization": f"Bearer {token}"}
        data = None
        if body is not None or raw is not None:
            data = raw if raw is not None else json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        request = Request(self.base + "/api/" + route, data=data, headers=headers)
        try:
            with urlopen(request, timeout=5) as res:
                return res.status, json.load(res)
        except HTTPError as exc:
            with exc:
                return exc.code, json.load(exc)

    def test_auth_and_initial_state(self):
        self.assertEqual(self.req("intrus")[0], 401)
        self.assertEqual(self.req("lou", "round", DEMO_ROUND)[0], 403)
        for p in PLAYERS:
            code, state = self.req(p)
            self.assertEqual(code, 200)
            self.assertEqual(state["identity"], p)
            self.assertEqual(state["proposals"], DEMO_ROUND["proposals"][p])
            self.assertTrue(state["demo"])
            self.assertNotIn("tokens", state)
            self.assertNotIn("actions", state)

    def test_concurrent_collection_and_second_round(self):
        self.assertEqual(self.req("mj", "collect", {"round": 1})[0], 409)
        def submit(p):
            return self.req(p, "action", {"round": 1, "text": "Action " + p,
                                          "equipment": ["Équipement " + p], "position": "couvert"})
        with ThreadPoolExecutor(max_workers=4) as pool:
            responses = list(pool.map(submit, PLAYERS))
        self.assertTrue(all(code == 200 for code, _ in responses))
        before = self.req("mj")[1]
        self.assertEqual(set(before["ready"]), set(PLAYERS))
        self.assertNotIn("actions", before)
        self.assertNotIn("actions", self.req("gabin")[1])
        self.assertEqual(self.req("gabin")[1]["action"]["text"], "Action gabin")
        self.assertEqual(self.req("lou", "collect", {"round": 1})[0], 403)
        correction = {"round": 1, "text": "Action Lou corrigée", "equipment": ["Sarbacane"], "position": "distance"}
        self.assertEqual(self.req("lou", "action", correction)[0], 200)
        code, batch = self.req("mj", "collect", {"round": 1})
        self.assertEqual(code, 200)
        self.assertEqual(batch["phase"], "collected")
        self.assertEqual(len(batch["actions"]), 4)
        self.assertEqual(batch["actions"]["lou"], {"text": correction["text"], "equipment": correction["equipment"], "position": correction["position"]})
        self.assertEqual(self.req("mj", "collect", {"round": 1})[1], batch)
        self.assertEqual(self.req("lou", "action", correction)[0], 409)
        self.assertNotIn("actions", self.req("lou")[1])
        code, second = self.req("mj", "round", {"players": ["ben", "yaya"], "scene": "Deuxième tour"})
        self.assertEqual(code, 200)
        self.assertEqual(second["round"], 2)
        self.assertEqual(second["ready"], [])
        self.assertEqual(self.req("ben", "action", {"round": 1, "text": "en retard"})[0], 409)
        self.assertEqual(self.req("lou", "action", {"round": 2, "text": "non invitée"})[0], 403)
        self.assertEqual(self.req("ben", "action", {"round": 2, "text": "nouvelle action"})[0], 200)

    def test_validation(self):
        for body in [{"round": 1, "text": " "},
                     {"round": 1, "text": "test", "position": "inconnue"},
                     {"round": 1, "text": "test", "equipment": "épée"}]:
            self.assertEqual(self.req("ben", "action", body)[0], 409)
        self.assertEqual(self.req("ben", "action", raw=b"{oops")[0], 400)
        self.assertEqual(self.req("mj")[1]["ready"], [])

    def test_public_files_and_private_paths(self):
        with urlopen(self.base + "/", timeout=5) as page:
            self.assertIn(b"table-actions.js", page.read())
        for path in ["/.git/config", "/table/server.py", "/table/bench.sqlite3", "/images/../table/server.py"]:
            with self.assertRaises(HTTPError) as err:
                urlopen(self.base + path, timeout=5)
            self.assertEqual(err.exception.code, 404)


if __name__ == "__main__":
    unittest.main()
