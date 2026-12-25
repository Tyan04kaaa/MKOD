"""Serve the static Pages build for local WebHID development."""
import http.server
import os
import socket
import sys
from pathlib import Path

os.chdir(Path(__file__).resolve().parents[1] / "dist")
server = http.server.ThreadingHTTPServer(
    ("127.0.0.1", 48766),
    http.server.SimpleHTTPRequestHandler,
    bind_and_activate=False,
)
if sys.platform.startswith("linux"):
    server.socket.setsockopt(socket.IPPROTO_TCP, socket.TCP_MAXSEG, 4096)
server.server_bind()
server.server_activate()
print("MKOD  http://127.0.0.1:48766/", flush=True)
with server:
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
