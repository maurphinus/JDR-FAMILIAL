"""Banc navigateur facultatif : python -m table.browser_bench.
Dépendances de test seulement : playwright et Chromium (CHROMIUM_PATH si besoin).
"""
import json
import os
import shutil
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from table.server import DEMO_ROUND, PLAYERS, Handler, Table


class QuietHandler(Handler):
    def log_message(self, *_):
        pass


def main():
    with tempfile.TemporaryDirectory() as directory:
        table = Table(Path(directory) / "browser.sqlite3", demo=True)
        table.change("mj", "/api/round", DEMO_ROUND)
        server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        server.table = table
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        base = f"http://127.0.0.1:{server.server_address[1]}/"
        try:
            with sync_playwright() as pw:
                executable = os.environ.get("CHROMIUM_PATH") or shutil.which("chromium")
                kwargs = {"executable_path": executable} if executable else {}
                browser = pw.chromium.launch(**kwargs)
                pages = {}
                errors = []
                remote = []
                for p in (*PLAYERS, "mj"):
                    ctx = browser.new_context(viewport={"width": 1200, "height": 900} if p == "mj" else {"width": 390, "height": 844},
                                              is_mobile=p != "mj", has_touch=p != "mj")
                    page = ctx.new_page()
                    page.on("pageerror", lambda exc: errors.append(str(exc)))
                    page.on("request", lambda req: remote.append(req.url) if not req.url.startswith(base) else None)
                    query = "?mj=1" if p == "mj" else f"?perso={p}"
                    page.goto(base + query + "#code=" + table.data["tokens"][p])
                    expect(page.locator("[data-count]")).to_contain_text("0/4")
                    assert "#code=" not in page.url
                    pages[p] = page
                mj = pages["mj"]
                expect(mj.locator("[data-collect]")).to_be_disabled()
                expect(mj.locator("[data-result]")).to_be_hidden()
                for p in PLAYERS:
                    page = pages[p]
                    expect(page.locator("[data-proposals] button")).to_have_count(2)
                    assert page.locator("[data-proposals] button").first.inner_text() == DEMO_ROUND["proposals"][p][0]
                    expect(page.locator("[data-mic]")).to_be_disabled()
                    page.locator("[data-proposals] button").first.click()
                    page.locator("[data-position]").select_option("couvert")
                    # L'équipement est tiré de la fiche réelle, pas d'un faux inventaire.
                    boxes = page.locator("[data-equip-name]")
                    assert boxes.count() > 0
                    if not boxes.first.is_checked():
                        page.locator("[data-equip-panel] label.equip-icon").first.click()
                        expect(boxes.first).to_be_checked()
                    chosen = page.locator("[data-equip-name]:checked").evaluate_all("(els) => els.map(el => el.dataset.equipName)")
                    page.locator("[data-submit]").click()
                    expect(page.locator("[data-status]")).to_contain_text("Action validée")
                    assert chosen == table.data["actions"][p]["equipment"]
                expect(mj.locator("[data-count]")).to_contain_text("4/4")
                expect(mj.locator("[data-collect]")).to_be_enabled()
                expect(mj.locator("[data-result]")).to_be_hidden()
                lou = pages["lou"]
                lou.locator("#table-action-text").fill("Je cherche une autre entrée.")
                lou.locator("[data-position]").select_option("distance")
                lou.locator("[data-submit]").click()
                expect(lou.locator("[data-status]")).to_contain_text("Action validée")
                lou.reload()
                expect(lou.locator("#table-action-text")).to_have_value("Je cherche une autre entrée.")
                expect(lou.locator("[data-position]")).to_have_value("distance")
                mj.locator("[data-collect]").click()
                expect(mj.locator("[data-result]")).to_be_visible()
                batch = json.loads(mj.locator("[data-result]").inner_text())
                assert set(batch["actions"]) == set(PLAYERS)
                assert batch["actions"]["lou"]["text"] == "Je cherche une autre entrée."
                for p in PLAYERS:
                    expect(pages[p].locator("[data-submit]")).to_be_disabled()
                mj.locator("[data-new-scene]").fill("Deuxième scène")
                mj.locator("[data-open]").click()
                expect(lou.locator("[data-count]")).to_contain_text("0/4")
                expect(lou.locator("#table-action-text")).to_have_value("")
                expect(lou.locator("[data-submit]")).to_be_enabled()
                expect(mj.locator("[data-collect]")).to_be_disabled()
                assert not errors, errors
                assert not remote, remote
                browser.close()
                print("OK : 5 contextes navigateur, 4 mobiles simulés, 2 tours, 0 requête externe.")
        finally:
            server.shutdown()
            server.server_close()
            worker.join()
            table.db.close()


if __name__ == "__main__":
    main()
