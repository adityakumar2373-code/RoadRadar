"""Start the prebuilt, local-only site on Windows, macOS or Linux."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

folder = Path(__file__).resolve().parent.parent / "dist"
if not (folder / "index.html").exists():
    raise SystemExit("Missing dist. Run npm ci and npm run build first.")
handler = partial(SimpleHTTPRequestHandler, directory=str(folder))
try:
    server = ThreadingHTTPServer(("127.0.0.1", 4173), handler)
except OSError:
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
with server:
    url = "http://127.0.0.1:" + str(server.server_port) + "/"
    print("RoadRadar is running at " + url + "   Press Ctrl+C to stop.")
    webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
