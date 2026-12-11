#!/usr/bin/env python3
"""Static file server for the harness plus POST /save?name=<file> -> ./out/<file> (local bake only)."""
import http.server, os, urllib.parse

os.makedirs("out", exist_ok=True)

class H(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        q = urllib.parse.urlparse(self.path)
        name = os.path.basename(urllib.parse.parse_qs(q.query).get("name", ["x.bin"])[0])
        n = int(self.headers.get("Content-Length", 0))
        with open(os.path.join("out", name), "wb") as f:
            f.write(self.rfile.read(n))
        self.send_response(200); self.end_headers(); self.wfile.write(b"ok")

http.server.ThreadingHTTPServer(("127.0.0.1", 8766), H).serve_forever()
