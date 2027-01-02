import tempfile
import unittest
from pathlib import Path
from table.server import Table

class TestTable(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "test.sqlite"
        self.t = Table(self.path)
        self.t.change("mj", "/api/round", {"players": ["lou", "ben"], "scene": "Le moulin", "proposals": {"lou": ["Observer"]}})
    def tearDown(self):
        self.t.db.close()
        self.temp.cleanup()
    def action(self, who, text="Observer"):
        return self.t.change(who, "/api/action", {"round": 1, "text": text, "equipment": []})
    def test_collection(self):
        self.action("lou")
        with self.assertRaises(ValueError):
            self.t.change("mj", "/api/collect", {"round": 1})
        self.action("ben", "Ouvrir la porte")
        self.action("lou", "Écouter")
        self.assertNotIn("actions", self.t.state("mj"))
        result = self.t.change("mj", "/api/collect", {"round": 1})
        self.assertEqual(result["actions"]["lou"]["text"], "Écouter")
        self.assertEqual(result["phase"], "collected")
        self.assertNotIn("actions", self.t.state("ben"))
        with self.assertRaises(ValueError):
            self.action("ben")
    def test_access(self):
        with self.assertRaises(PermissionError):
            self.action("gabin")
        with self.assertRaises(PermissionError):
            self.t.change("lou", "/api/collect", {"round": 1})
        self.assertEqual(self.t.state("lou")["proposals"], ["Observer"])
        self.assertEqual(self.t.state("ben")["proposals"], [])
    def test_persistence(self):
        self.action("lou")
        other = Table(self.path)
        try:
            self.assertEqual(other.state("mj")["ready"], ["lou"])
            self.assertEqual(other.identity(self.t.data["tokens"]["ben"]), "ben")
        finally:
            other.db.close()
    def test_round_guard(self):
        with self.assertRaises(ValueError):
            self.t.change("mj", "/api/round", {"players": ["lou"]})
        with self.assertRaises(ValueError):
            self.t.change("lou", "/api/action", {"round": 0, "text": "Test"})
if __name__ == "__main__":
    unittest.main()

