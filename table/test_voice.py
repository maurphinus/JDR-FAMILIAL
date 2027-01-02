"""Tests HTTPS et dictée avec un moteur factice (pas de poids téléchargés)."""
import json
import shutil
import ssl
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from table.local_tls import private_tls
from table.server import DEMO_ROUND, PLAYERS, Handler, Table


class QuietHandler(Handler):
    def log_message(self, *_):
        pass


class FakeVoice:
    def __init__(self):
        self.started = threading.Event()
        self.resume = threading.Event()
        self.resume.set()

    def transcribe(self, audio):
        self.started.set()
        if not self.resume.wait(10):
            raise TimeoutError
        assert audio == b"audio fictif"
        return "Je regarde derrière la porte."


@unittest.skipUnless(shutil.which("openssl"), "OpenSSL absent")
class TestVoice(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.table = Table(self.root / "test.sqlite3", demo=True)
        self.table.change("mj", "/api/round", DEMO_ROUND)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        self.server.table = self.table
        self.voice = FakeVoice()
        self.server.transcriber = self.voice
        context, self.cert = private_tls("127.0.0.1", self.root / "tls")
        self.server.socket = context.wrap_socket(self.server.socket, server_side=True)
        self.context = ssl.create_default_context(cafile=str(self.root / "tls/ca.pem"))
        self.base = f"https://127.0.0.1:{self.server.server_address[1]}/api/"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.voice.resume.set()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.table.db.close()
        self.tmp.cleanup()

    def req(self, who="lou", route="transcribe", *, turn="1", mime="audio/webm", body=b"audio fictif"):
        token = self.table.data["tokens"].get(who, "intrus")
        headers = {"Authorization": "Bearer " + token,
                   "X-JDR-Session": self.table.data["session"],
                   "X-JDR-Round": turn, "Content-Type": mime}
        request = Request(self.base + route, headers=headers, data=body)
        try:
            with urlopen(request, context=self.context, timeout=15) as result:
                return result.status, json.load(result)
        except HTTPError as exc:
            with exc:
                return exc.code, json.load(exc)

    def test_https_voice_and_tour_unchanged(self):
        code, state = self.req(route="state", body=None)
        self.assertEqual(code, 200)
        self.assertTrue(state["voice"])
        code, data = self.req()
        self.assertEqual(code, 200)
        self.assertEqual(data, {"identity": "lou", "text": "Je regarde derrière la porte."})
        self.assertEqual(self.table.data["actions"], {})
        self.assertNotIn("audio fictif", self.table.db.execute("SELECT data FROM table_state").fetchone()[0])

    def test_access_and_bad_inputs(self):
        self.assertEqual(self.req("intrus")[0], 401)
        self.assertEqual(self.req("mj")[0], 403)
        self.assertEqual(self.req(turn="0")[0], 409)
        self.assertEqual(self.req(mime="text/plain")[0], 415)
        self.assertEqual(self.req(body=b"")[0], 400)
        self.assertFalse(self.voice.started.is_set())

    def test_other_players_can_play_and_old_result_rejected(self):
        self.voice.resume.clear()
        with ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(self.req)
            try:
                self.assertTrue(self.voice.started.wait(5))
                for name in PLAYERS:
                    code, _ = self.req(name, "action", mime="application/json",
                                       body=json.dumps({"round": 1, "text": "J'attends"}).encode())
                    self.assertEqual(code, 200)
                code, _ = self.req("mj", "collect", mime="application/json", body=b'{"round":1}')
                self.assertEqual(code, 200)
            finally:
                self.voice.resume.set()
            self.assertEqual(future.result(timeout=5)[0], 409)

    def test_ca_is_reusable_and_private(self):
        before = self.cert.read_bytes()
        _, new_cert = private_tls("192.168.1.23", self.root / "tls")
        self.assertEqual(before, new_cert.read_bytes())
        self.assertEqual((self.root / "tls/ca.key").stat().st_mode & 0o777, 0o600)
        # Une adresse publique doit être refusée.
        with self.assertRaises(ValueError):
            private_tls("8.8.8.8", self.root / "tls")


if __name__ == "__main__":
    unittest.main()
