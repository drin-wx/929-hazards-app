"""Runs 929 Hazard on this computer, including the earthquake relay.

Usage (from the 929-hazard folder):  python tools/serve.py
Then open http://localhost:8080
"""
import json
import os
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

SOURCE = os.environ.get("EARTHQUAKE_SOURCE_URL", "http://88.198.37.107:4187/phivolcs/data/earthquake/")
PORT = int(os.environ.get("PORT", "8080"))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0].rstrip("/") != "/api/earthquake":
            return super().do_GET()
        try:
            request = urllib.request.Request(SOURCE, headers={"Accept": "application/json", "User-Agent": "929-Hazard"})
            with urllib.request.urlopen(request, timeout=10) as response:
                body = response.read()
            json.loads(body.decode("utf-8-sig"))
            status = 200
        except Exception as error:  # report any source problem to the app and the console
            print("earthquake relay:", error)
            body = json.dumps({"message": "The earthquake source could not be read."}).encode()
            status = 502
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    print(f"929 Hazard: http://localhost:{PORT}   (Ctrl+C to stop)")
    ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, directory=ROOT)).serve_forever()
