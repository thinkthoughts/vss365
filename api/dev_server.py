#!/usr/bin/env python3
"""Local development server: static site from the repository root plus the API
under /api/, on one origin (like nginx on the VPS).

    VSS_GENERATION=mock VSS_STATE_DIR=/tmp/vss-state python3 api/dev_server.py --port 8000
    open http://localhost:8000/app/
"""
import argparse, functools, http.server, io, pathlib, sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from vss_api.app import create_app  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]


def make_handler(api):
    class Handler(http.server.SimpleHTTPRequestHandler):
        extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                          ".webmanifest": "application/manifest+json", ".js": "text/javascript", ".mjs": "text/javascript",
                          ".woff": "font/woff", ".woff2": "font/woff2"}

        def log_message(self, *args):
            pass

        def end_headers(self):
            if not self.path.startswith("/api/"):
                self.send_header("Cache-Control", "no-cache")
            super().end_headers()

        def _api(self):
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length) if length else b""
            environ = {"REQUEST_METHOD": self.command, "PATH_INFO": self.path.split("?")[0], "CONTENT_TYPE": self.headers.get("Content-Type", ""),
                       "CONTENT_LENGTH": str(length), "wsgi.input": io.BytesIO(body), "REMOTE_ADDR": self.client_address[0],
                       "HTTP_AUTHORIZATION": self.headers.get("Authorization", "")}
            captured = {}
            data = b"".join(api(environ, lambda status, headers: captured.update(status=status, headers=headers)))
            self.send_response(int(captured["status"].split()[0]))
            for k, v in captured["headers"]:
                self.send_header(k, v)
            self.end_headers()
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass  # client went away (e.g. cancelled generation)

        def do_GET(self):
            return self._api() if self.path.startswith("/api/") else super().do_GET()

        def do_POST(self):
            return self._api() if self.path.startswith("/api/") else self.send_error(405)

    return Handler


def serve(port=8000, api=None):
    api = api or create_app()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(make_handler(api), directory=str(ROOT)))
    return server


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    a = ap.parse_args()
    s = serve(a.port)
    print(f"Serving http://localhost:{a.port}/app/ (API under /api/)")
    s.serve_forever()
