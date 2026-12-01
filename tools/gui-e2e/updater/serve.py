"""Fake update server for the updater checks: serves latest.json and the t2 AppImage from the folder made by make-test-builds.sh.

    python3 serve.py BUILDS_DIR PORT MODE

MODE decides what latest.json promises and what the file download does:
  ok          t2 with its right signature
  bad-sig     t2, but the signature of another file (the t1 AppImage)
  other-key   t2, signed by a key the app does not trust
  truncate    t2 with its right signature, but the connection is cut halfway through the download
  downgrade   a version lower than the installed t1, so nothing may be installed
  real-shape  what tauri-action writes for a Linux release: the appimage key, the deb key and the generic linux-x86_64 key
"""
import http.server
import json
import pathlib
import sys
import urllib.parse

builds = pathlib.Path(sys.argv[1])
port = int(sys.argv[2])
mode = sys.argv[3]

t1 = next(builds.glob("t1/*.AppImage"))
t2 = next(builds.glob("t2/*.AppImage"))
signature = {
    "ok": (t2.parent / (t2.name + ".sig")).read_text().strip(),
    "bad-sig": (t1.parent / (t1.name + ".sig")).read_text().strip(),
    "other-key": (t2.parent / (t2.name + ".other.sig")).read_text().strip(),
}


def manifest():
    sig = signature.get(mode) or signature["ok"]
    entry = {"signature": sig, "url": f"http://127.0.0.1:{port}/files/{urllib.parse.quote(t2.name)}"}
    platforms = {"linux-x86_64-appimage": entry}
    if mode == "real-shape":
        platforms |= {"linux-x86_64-deb": entry, "linux-x86_64": entry}
    version = "0.0.0" if mode == "downgrade" else "0.0.2-t2"
    return {"version": version, "notes": "Bản thử cập nhật Linux", "pub_date": "2026-12-01T00:00:00Z", "platforms": platforms}


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print("serve:", fmt % args, flush=True)

    def do_GET(self):
        if self.path.split("?")[0] == "/latest.json":
            body = json.dumps(manifest()).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if urllib.parse.unquote(self.path).startswith("/files/") and self.path.endswith(".AppImage"):
            data = t2.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if mode == "truncate":
                self.wfile.write(data[: len(data) // 2])
                self.wfile.flush()
                self.close_connection = True
                return
            self.wfile.write(data)
            return
        self.send_error(404)


http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
